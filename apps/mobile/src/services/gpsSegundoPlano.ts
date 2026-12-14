import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { auth } from '../config/firebase';
import { ApiError, ResourceUnavailableError, notifyResourceUnavailable, getApiSession, isApiSessionActive } from '../config/api';
import { entregarAmostraSegundoPlano, existeMotorSegundoPlano } from './amostrasSegundoPlano';
import { criarMotorNavegacao, PRECISAO_PUBLICACAO_METROS, GPS_EXPIRA_MS } from './motorNavegacao';
import { consultarGps, publicarGps } from './rastreamento';

export const TAREFA_GPS = 'bevans-gps-viagem-v1';
const CHAVE = '@bevans:gps-ativo:v1';
type Tipo = 'VIAGEM' | 'EXCURSAO';
type Sessao = { uid: string; tipo: Tipo; id: string; inicio: number; nonce: string };
let sessao: Sessao | null | undefined;
let fila: Promise<unknown> = Promise.resolve();
let geracao = 0;
let suspenso = false;
let nativoAtivo = false;
let pedido: { tipo: Tipo; id: string; uid: string; promise: Promise<boolean> } | null = null;
let envio: AbortController | null = null;
let executando = false;
let ultimoEnvio = -Infinity;
let ultimoFix = -Infinity;
let motor = criarMotorNavegacao();
export function gpsSegundoPlanoAtualizacaoOcupado(){return nativoAtivo||!!pedido||executando||!!sessao||!!envio;}

function serial<T>(fn: () => Promise<T>): Promise<T> {
    const proximo = fila.catch(() => {}).then(fn);
    fila = proximo;
    return proximo;
}
function tipoValido(tipo: string): tipo is Tipo { return tipo === 'VIAGEM' || tipo === 'EXCURSAO'; }
function idValido(id: string) { return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)); }
async function lerSessao(): Promise<Sessao | null> {
    if (sessao !== undefined) return sessao;
    const geracaoLeitura = geracao;
    const raw = await AsyncStorage.getItem(CHAVE);
    let lida: Sessao | null = null;
    if (raw) try {
        const p = JSON.parse(raw) as Sessao;
        if (p && typeof p.uid === 'string' && p.uid && tipoValido(p.tipo) && typeof p.id === 'string' && idValido(p.id) &&
            Number.isFinite(p.inicio) && typeof p.nonce === 'string' && p.nonce) lida = p;
    } catch { /* Registro inválido nunca autoriza rastreamento. */ }
    if (geracaoLeitura === geracao && sessao === undefined) sessao = lida;
    return sessao ?? null;
}
function cancelarEnvio() { envio?.abort(); envio = null; ultimoEnvio = -Infinity; ultimoFix = -Infinity; motor = criarMotorNavegacao(); }
async function limparInterno() {
    suspenso = true; nativoAtivo = false;
    sessao = null;
    cancelarEnvio();
    // Invalidar o contexto antes de desligar o produtor nativo, inclusive se houver falha no stop.
    try { await AsyncStorage.removeItem(CHAVE); }
    finally {
        if (await Location.hasStartedLocationUpdatesAsync(TAREFA_GPS))
            await Location.stopLocationUpdatesAsync(TAREFA_GPS);
    }
}
export function pararGpsSegundoPlano(tipo?: string, id?: string, uid?:string): Promise<void> {
    if (Platform.OS !== 'android') return Promise.resolve();
    const correspondente = (s: { tipo: string; id: string;uid:string } | null | undefined) =>
        !tipo || (!!s && s.tipo === tipo && s.id === id && (uid===undefined || s.uid===uid));
    if (!tipo || correspondente(sessao) || correspondente(pedido)) ++geracao;
    if (!tipo || correspondente(sessao)) {
        suspenso = true; nativoAtivo = false;
        cancelarEnvio();
    }
    return serial(async () => {
        const atual = await lerSessao();
        if (!tipo || correspondente(atual)) {
            ++geracao;
            await limparInterno();
        }
    });
}
export async function limparGpsDeOutraConta(uid: string | null) {
    if (Platform.OS !== 'android') return;
    if ((auth.currentUser?.uid ?? null) !== uid) return;
    const atual = await lerSessao();
    if ((auth.currentUser?.uid ?? null) !== uid) return;
    if (!uid || (atual && atual.uid !== uid) || (pedido && pedido.uid !== uid))
        await pararGpsSegundoPlano();
}
export function gpsSegundoPlanoVigente(tipo: string, id: string) {
    return !!getApiSession() && !suspenso && nativoAtivo && !!sessao && sessao.uid === auth.currentUser?.uid && sessao.tipo === tipo && sessao.id === id;
}
export async function gpsSegundoPlanoAtivo(tipo: string, id: string) {
    if (Platform.OS !== 'android') return false;
    const atual = await lerSessao();
    const ativo = !!getApiSession() && !suspenso && !!atual && atual.uid === auth.currentUser?.uid && atual.tipo === tipo && atual.id === id &&
        await Location.hasStartedLocationUpdatesAsync(TAREFA_GPS);
    if (ativo) nativoAtivo = true;
    return ativo;
}
export function iniciarGpsSegundoPlano(tipo: string, id: string): Promise<boolean> {
    if (Platform.OS !== 'android') return Promise.resolve(false);
    if (!tipoValido(tipo) || !idValido(id)) return Promise.reject(new Error('Execução inválida.'));
    const authSession=getApiSession();
    const uid = authSession?.owner.uid;
    if (!uid || !authSession) return Promise.reject(new Error('Sessão indisponível.'));
    if (pedido?.uid === uid && pedido.tipo === tipo && pedido.id === id) return pedido.promise;
    const versao = ++geracao;
    const vigente = () => versao === geracao && isApiSessionActive(authSession);
    const promise = (async () => {
        if (!await TaskManager.isAvailableAsync()) throw new Error('GPS em segundo plano exige uma compilação nativa do BeVans.');
        if (await gpsSegundoPlanoAtivo(tipo, id)) return vigente();
        if (!vigente() || AppState.currentState !== 'active') return false;
        const fg = await Location.getForegroundPermissionsAsync();
        if (!vigente()) return false;
        if (!fg.granted || fg.android?.accuracy === 'coarse')
            throw new Error('Permita localização precisa para compartilhar durante a viagem.');
        let bg = await Location.getBackgroundPermissionsAsync();
        if (!bg.granted && bg.canAskAgain && vigente() && AppState.currentState === 'active')
            bg = await Location.requestBackgroundPermissionsAsync();
        if (!vigente()) return false;
        if (!bg.granted) throw new Error('Permita localização o tempo todo nas configurações para manter o GPS com a tela bloqueada.');
        if (AppState.currentState !== 'active') return false;
        if (!await Location.hasServicesEnabledAsync()) throw new Error('Ative o GPS do aparelho.');
        const estado = await consultarGps(tipo, id);
        if (!vigente()) return false;
        if (estado.estado === 'FINALIZADA') throw new Error('Viagem encerrada.');
        return serial(async () => {
            if (!vigente() || AppState.currentState !== 'active') return false;
            if (await gpsSegundoPlanoAtivo(tipo, id)) return true;
            await limparInterno();
            if (!vigente()) return false;
            const atual: Sessao = { uid, tipo, id, inicio: Date.now(), nonce: Math.random().toString(36).slice(2) };
            await AsyncStorage.setItem(CHAVE, JSON.stringify(atual));
            sessao = atual;
            suspenso = false;
            try {
                if (!vigente()) { await limparInterno(); return false; }
                await Location.startLocationUpdatesAsync(TAREFA_GPS, {
                    accuracy: Location.Accuracy.High,
                    // A frequência do GPS não altera o limite HTTP de 5 s.
                    timeInterval: tipo === 'VIAGEM' ? 2000 : 6000,
                    distanceInterval: 0,
                    deferredUpdatesInterval: 0,
                    foregroundService: {
                        notificationTitle: 'BeVans: viagem em andamento',
                        notificationBody: 'Sua localização é compartilhada durante esta viagem, inclusive com a tela bloqueada.',
                        killServiceOnDestroy: true,
                    },
                });
                if (!vigente()) { await limparInterno(); return false; }
                nativoAtivo = true;
                return true;
            } catch (e) { await limparInterno(); throw e; }
        });
    })();
    pedido = { uid, tipo, id, promise };
    void promise.finally(() => { if (pedido?.promise === promise) pedido = null; }).catch(() => {});
    return promise;
}

if (Platform.OS === 'android') TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TAREFA_GPS, async ({ data, error }) => {
    if (suspenso || error || !data?.locations?.length) return;
    let controller: AbortController | undefined;
    let donoEnvio=false;
    try {
        const versao = geracao;
        const atual = await lerSessao();
        if (!atual) { if (!pedido) await pararGpsSegundoPlano(); return; }
        await auth.authStateReady();
        const authSession=getApiSession();
        const owner=authSession?.owner;
        const vigente = () => !suspenso && versao === geracao && sessao === atual && isApiSessionActive(authSession) && owner?.uid === atual.uid;
        if (!vigente()) {
            if (versao === geracao && (!authSession || owner?.uid !== atual.uid)) await pararGpsSegundoPlano(atual.tipo, atual.id,atual.uid);
            return;
        }
        const agora = Date.now();
        if (AppState.currentState !== 'active' && existeMotorSegundoPlano()) {
            const fg=await Location.getForegroundPermissionsAsync();
            const bg=await Location.getBackgroundPermissionsAsync();
            if(!vigente())return;
            if(!fg.granted||fg.android?.accuracy==='coarse'||!bg.granted){await pararGpsSegundoPlano(atual.tipo,atual.id,atual.uid);return;}
            const loc=[...data.locations].sort((a,b)=>b.timestamp-a.timestamp).find(l=>l.timestamp>=atual.inicio &&
                Date.now()-l.timestamp>=0&&Date.now()-l.timestamp<GPS_EXPIRA_MS);
            if(loc)entregarAmostraSegundoPlano({uid:atual.uid,tipo:atual.tipo,id:atual.id,loc});
        }
        if (executando || (agora >= ultimoEnvio && agora - ultimoEnvio < 5000)) return;
        executando=true;donoEnvio=true;
        // Nunca reproduzir fila antiga: apenas a amostra recente de maior timestamp.
        const loc = [...data.locations].sort((a, b) => b.timestamp - a.timestamp).find(l =>
            l.timestamp >= atual.inicio && l.timestamp > ultimoFix && agora - l.timestamp >= -5000 && agora - l.timestamp < 30000);
        if (!loc) return;
        const fix = motor.processar(loc, agora, null);
        if (typeof fix === 'string' || fix.amostra.precisao > PRECISAO_PUBLICACAO_METROS || !vigente()) return;
        controller = new AbortController(); envio = controller;
        ultimoEnvio = agora; ultimoFix = loc.timestamp;
        const { ponto, precisao, instante, velocidade } = fix.amostra;
        try {
            await publicarGps(atual.tipo, atual.id, { ...ponto, precisao, observadoEm: new Date(instante).toISOString(),
                velocidade: velocidade ?? undefined, amostraId: `bg-${instante}-${atual.nonce}` }, controller.signal);
        } catch (e) {
            // Headless tasks also stop on definitive session invalidation, even
            // when no AuthProvider is mounted. Never stop another execution.
            if(e instanceof ApiError && e.kind==='session' && versao===geracao && sessao===atual){
                await pararGpsSegundoPlano(atual.tipo,atual.id,atual.uid);return;
            }
            if (!vigente() || controller.signal.aborted) return;
            if (e instanceof ApiError && (e.kind === 'session' || e.status === 403 || e.status === 404)) {
                if(e.status===404 && atual.tipo==='VIAGEM' && notifyResourceUnavailable && ResourceUnavailableError){
                    try { await consultarGps(atual.tipo,atual.id,controller.signal); }
                    catch(probe) {
                        if(vigente() && (probe as {status?:number})?.status===404)
                            notifyResourceUnavailable(owner??null,new ResourceUnavailableError('viagem',atual.id,e),authSession??undefined);
                    }
                }
                if(vigente()) await pararGpsSegundoPlano(atual.tipo, atual.id,atual.uid);
            } else if (e instanceof ApiError && e.status === 409) {
                // 409 também representa amostras fora de ordem; verificar estado antes de parar.
                const estado = await consultarGps(atual.tipo, atual.id, controller.signal);
                if (vigente() && estado.estado === 'FINALIZADA') await pararGpsSegundoPlano(atual.tipo, atual.id,atual.uid);
            }
        }
    } catch { /* Sem rede, sem fila de coordenadas e sem log de dados pessoais. */ }
    finally {
        if (controller && envio === controller) { envio = null; ultimoEnvio = Date.now(); }
        if(donoEnvio)executando = false;
    }
});
