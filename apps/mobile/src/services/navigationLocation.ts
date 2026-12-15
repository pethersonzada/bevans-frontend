import * as Location from 'expo-location';
import { AppState, Platform } from 'react-native';
import { GPS_EXPIRA_MS, GPS_VISUAL_EXPIRA_MS, INTERVALO_GPS_MS } from './motorNavegacao';

export class NavigationLocationError extends Error {
    constructor(public readonly reason: 'denied' | 'blocked' | 'services') {
        super(reason === 'blocked'
            ? 'O acesso à localização está bloqueado. Permita a localização nas configurações do aplicativo.'
            : reason === 'denied'
                ? 'Permita o acesso à localização para mostrar a van.'
                : 'A localização do aparelho está desligada. Ative o GPS para continuar.');
    }
}

export type PermissaoGps = 'precisa' | 'aproximada';
export type FonteGps = 'assinatura' | 'leitura-atual' | 'cache' | 'segundo-plano';
export type AquisicaoGps = 'autorizando' | 'buscando' | 'recuperando' | 'recebendo' |
    'denied' | 'blocked' | 'services';

let pedidoPermissao: Promise<Location.LocationPermissionResponse> | null = null;

async function consultarPermissao(solicitar: boolean) {
    if (pedidoPermissao) return pedidoPermissao;
    const permissao = await Location.getForegroundPermissionsAsync();
    if (permissao.granted || !solicitar || !permissao.canAskAgain) return permissao;
    if (!pedidoPermissao) {
        pedidoPermissao = Location.requestForegroundPermissionsAsync().finally(() => { pedidoPermissao = null; });
    }
    return pedidoPermissao;
}

export async function ensureNavigationLocation(isActive: () => boolean, solicitar = false): Promise<PermissaoGps | null> {
    if (!isActive()) return null;
    const permissao = await consultarPermissao(solicitar);
    if (!isActive()) return null;
    if (!permissao.granted) throw new NavigationLocationError(permissao.canAskAgain ? 'denied' : 'blocked');
    if (!await Location.hasServicesEnabledAsync()) {
        if (isActive()) throw new NavigationLocationError('services');
        return null;
    }
    if (!isActive()) return null;
    return (Platform.OS === 'android' && permissao.android?.accuracy === 'coarse') ||
        (Platform.OS === 'ios' && permissao.ios?.accuracy === 'reduced') ? 'aproximada' : 'precisa';
}

const PRIMEIRA_LEITURA_MS = 1000;
const RECUPERACAO_MS = 6500;
const ERRO_PROVEDOR_MS = 3000;
const SONDA_COM_SINAL_LIMITADO_MS = 15000;
const PRAZO_OPERACAO_NATIVA_MS = 13000;
const OPERACOES_NATIVAS_PENDENTES = 2;

type EventosGps = {
    visivelExtra?: () => boolean;
    aoMudarVisibilidade: (visivel: boolean) => void;
    aoMudarAquisicao: (estado: AquisicaoGps) => void;
    aoMudarPermissao: (estado: PermissaoGps | null) => void;
    aoReceber: (loc: Location.LocationObject, fonte: FonteGps, permissao: PermissaoGps) => 'navegacao' | 'visual' | 'rejeitada';
    aoFalharProvedor: (fonte: FonteGps) => void;
};

/** A autorização sobrevive ao prompt do sistema. Cada período em primeiro plano tem sua própria assinatura. */
export function iniciarLocalizacaoNavegacao(eventos: EventosGps) {
    let ativo = true;
    let visivel = AppState.currentState == null || AppState.currentState === 'active' || eventos.visivelExtra?.() === true;
    let geracao = 0;
    let tokenAssinatura = 0;
    let permissao: PermissaoGps | null = null;
    let checagem = false;
    let verificouAcesso = false;
    let assinatura: Location.LocationSubscription | null = null;
    let tokenEmAbertura: number | null = null;
    let aberturasPendentes = 0;
    let leiturasPendentes = 0;
    let tokenLeitura = 0;
    let ultimaLeituraAssinatura = -Infinity;
    let ultimoFixUtil = -Infinity;
    let ultimaSonda = -Infinity;
    let inicioAssinatura = -Infinity;
    let errosAbertura = 0;
    let proximaAbertura = -Infinity;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function agendar(ms: number) {
        clearTimeout(timer);
        if (!ativo || !visivel) return;
        timer = setTimeout(recuperar, ms);
    }

    function entregar(loc: Location.LocationObject, fonte: FonteGps) {
        if (!permissao) return;
        const qualidade = eventos.aoReceber(loc, fonte, permissao);
        if (fonte === 'cache' || qualidade === 'rejeitada' || Date.now() - loc.timestamp >= GPS_EXPIRA_MS) return;
        if (fonte === 'assinatura') ultimaLeituraAssinatura = performance.now();
        if (qualidade === 'navegacao') ultimoFixUtil = performance.now();
        eventos.aoMudarAquisicao('recebendo');
    }

    function abrirAssinatura() {
        if (!permissao || assinatura || tokenEmAbertura !== null ||
            aberturasPendentes >= OPERACOES_NATIVAS_PENDENTES || performance.now() < proximaAbertura) return;
        const token = ++tokenAssinatura;
        inicioAssinatura = performance.now();
        tokenEmAbertura = token;
        aberturasPendentes++;
        const vigente = () => ativo && visivel && token === tokenAssinatura;
        void Location.watchPositionAsync({
            accuracy: permissao === 'precisa' ? Location.Accuracy.BestForNavigation : Location.Accuracy.Balanced,
            timeInterval: INTERVALO_GPS_MS,
            distanceInterval: 0,
            mayShowUserSettingsDialog: false,
        }, loc => { if (vigente()) entregar(loc, 'assinatura'); }, () => {
            if (!vigente()) return;
            eventos.aoFalharProvedor('assinatura');
            agendar(ERRO_PROVEDOR_MS);
        }).then(nova => {
            if (vigente()) {
                assinatura = nova;
                errosAbertura = 0;
                proximaAbertura = -Infinity;
            } else nova.remove();
        }).catch(() => {
            if (!vigente()) return;
            eventos.aoFalharProvedor('assinatura');
            eventos.aoMudarAquisicao('recuperando');
            const espera = Math.min(30000, ERRO_PROVEDOR_MS * 2 ** errosAbertura++);
            proximaAbertura = performance.now() + espera;
            agendar(Math.min(PRIMEIRA_LEITURA_MS, espera));
        }).finally(() => {
            aberturasPendentes--;
            if (tokenEmAbertura === token) tokenEmAbertura = null;
            if (!vigente() && ativo && visivel) abrirAssinatura();
        });
    }

    function lerPosicaoAtual() {
        const agora = performance.now();
        if (!permissao || leiturasPendentes >= OPERACOES_NATIVAS_PENDENTES ||
            (leiturasPendentes > 0 && agora - ultimaSonda < PRAZO_OPERACAO_NATIVA_MS)) return;
        const sessao = geracao;
        const token = ++tokenLeitura;
        const vigente = () => ativo && visivel && sessao === geracao && token === tokenLeitura;
        leiturasPendentes++;
        ultimaSonda = agora;
        void Location.getCurrentPositionAsync({
            accuracy: permissao === 'precisa' ? Location.Accuracy.High : Location.Accuracy.Balanced,
            timeInterval: INTERVALO_GPS_MS,
            mayShowUserSettingsDialog: false,
        }).then(loc => {
            if (vigente()) entregar(loc, 'leitura-atual');
        }).catch(() => {
            if (vigente()) eventos.aoFalharProvedor('leitura-atual');
        }).finally(() => { leiturasPendentes--; });
    }

    function lerCache() {
        const sessao = geracao;
        void Location.getLastKnownPositionAsync({ maxAge: GPS_VISUAL_EXPIRA_MS }).then(loc => {
            if (loc && ativo && visivel && sessao === geracao) entregar(loc, 'cache');
        }).catch(() => {
            if (ativo && visivel && sessao === geracao) eventos.aoFalharProvedor('cache');
        });
    }

    async function verificarAcesso(solicitar: boolean) {
        if (!ativo || !visivel || checagem) return;
        checagem = true;
        if (!verificouAcesso || solicitar) eventos.aoMudarAquisicao('autorizando');
        try {
            const acesso = await ensureNavigationLocation(() => ativo, solicitar);
            // A resposta pode chegar antes ou depois de AppState voltar para active.
            if (!ativo) return;
            verificouAcesso = true;
            permissao = acesso;
            eventos.aoMudarPermissao(acesso);
            if (!visivel || !acesso) return;
            eventos.aoMudarAquisicao('buscando');
            abrirAssinatura();
            lerCache();
            agendar(PRIMEIRA_LEITURA_MS);
        } catch (erro) {
            if (!ativo) return;
            verificouAcesso = true;
            permissao = null;
            eventos.aoMudarPermissao(null);
            if (!visivel) return;
            if (erro instanceof NavigationLocationError) {
                eventos.aoMudarAquisicao(erro.reason);
                if (erro.reason === 'services') agendar(RECUPERACAO_MS);
            } else {
                eventos.aoFalharProvedor('assinatura');
                eventos.aoMudarAquisicao('recuperando');
                agendar(RECUPERACAO_MS);
            }
        } finally {
            checagem = false;
        }
    }

    async function recuperar() {
        if (!visivel || !ativo) return;
        if (!permissao) {
            void verificarAcesso(false);
            return;
        }
        const agora = performance.now();
        const assinaturaSilenciosa = agora - Math.max(inicioAssinatura, ultimaLeituraAssinatura) >= RECUPERACAO_MS;
        if (assinaturaSilenciosa) {
            const sessao = geracao;
            // Revalida sem pedir permissão ou abrir outro diálogo do Android.
            try {
                const acesso = await ensureNavigationLocation(() => ativo && visivel && sessao === geracao);
                if (acesso && acesso !== permissao) {
                    permissao = acesso;
                    eventos.aoMudarPermissao(acesso);
                }
            } catch (erro) {
                if (!ativo || !visivel || sessao !== geracao) return;
                if (erro instanceof NavigationLocationError) {
                    pausar();
                    eventos.aoMudarPermissao(null);
                    eventos.aoMudarAquisicao(erro.reason);
                    if (erro.reason === 'services') agendar(RECUPERACAO_MS);
                    return;
                }
                eventos.aoFalharProvedor('assinatura');
            }
            if (!ativo || !visivel || sessao !== geracao) return;
            if (performance.now() - ultimaLeituraAssinatura < RECUPERACAO_MS) {
                agendar(RECUPERACAO_MS);
                return;
            }
            eventos.aoMudarAquisicao('recuperando');
            eventos.aoFalharProvedor('assinatura');
            if (assinatura || (tokenEmAbertura !== null && agora - inicioAssinatura >= PRAZO_OPERACAO_NATIVA_MS)) {
                fecharAssinatura();
            }
        }
        abrirAssinatura();
        if (agora - ultimoFixUtil >= GPS_EXPIRA_MS &&
            (assinaturaSilenciosa || agora - ultimaSonda >= SONDA_COM_SINAL_LIMITADO_MS)) lerPosicaoAtual();
        const restante = RECUPERACAO_MS - (agora - Math.max(inicioAssinatura, ultimaLeituraAssinatura));
        const ateAbrir = proximaAbertura - performance.now();
        const espera = restante > 0 ? restante : RECUPERACAO_MS;
        agendar(ateAbrir > 0 ? Math.min(espera, ateAbrir) : espera);
    }

    function fecharAssinatura() {
        ++tokenAssinatura;
        tokenEmAbertura = null;
        assinatura?.remove();
        assinatura = null;
    }

    function pausar() {
        ++geracao;
        clearTimeout(timer);
        fecharAssinatura();
        permissao = null;
        ultimoFixUtil = -Infinity;
        ultimaLeituraAssinatura = -Infinity;
        ultimaSonda = -Infinity;
        inicioAssinatura = -Infinity;
        errosAbertura = 0;
        proximaAbertura = -Infinity;
    }

    function atualizarVisibilidade(estado=AppState.currentState) {
        if (estado === 'inactive') return;
        const emPrimeiroPlano = estado === 'active' || eventos.visivelExtra?.() === true;
        if (visivel === emPrimeiroPlano) return;
        visivel = emPrimeiroPlano;
        if (!visivel) pausar();
        eventos.aoMudarVisibilidade(visivel);
        if (visivel) void verificarAcesso(!verificouAcesso);
    }
    const ciclo=AppState.addEventListener('change',atualizarVisibilidade);
    eventos.aoMudarVisibilidade(visivel);
    if (visivel) void verificarAcesso(true);

    return {
        atualizarVisibilidade:()=>atualizarVisibilidade(),
        tentarNovamente() {
            if (!ativo || !visivel || checagem) return;
            pausar();
            void verificarAcesso(true);
        },
        remover() {
            ativo = false;
            ciclo.remove();
            pausar();
        },
    };
}

// A navegação visual continua em primeiro plano; a publicação tem ciclo independente.
let gpsNativo: typeof import('./gpsSegundoPlano') | null = null;
async function moduloGpsNativo() {
    if (Platform.OS !== 'android') return null;
    if (!gpsNativo) gpsNativo = await import('./gpsSegundoPlano');
    return gpsNativo;
}
export async function iniciarPublicacaoNativa(tipo: string, id: string) {
    const nativo = await moduloGpsNativo();
    return nativo ? nativo.iniciarGpsSegundoPlano(tipo, id) : false;
}
export function publicacaoNativaVigente(tipo: string, id: string) {
    return gpsNativo?.gpsSegundoPlanoVigente(tipo, id) === true;
}
export async function consultarPublicacaoNativa(tipo: string, id: string) {
    return (await moduloGpsNativo())?.gpsSegundoPlanoAtivo(tipo, id) ?? false;
}
export async function pararPublicacaoNativa(tipo?: string, id?: string, uid?:string) {
    await (await moduloGpsNativo())?.pararGpsSegundoPlano(tipo, id,uid);
}
export async function limparPublicacaoDeOutraConta(uid: string | null) {
    await (await moduloGpsNativo())?.limparGpsDeOutraConta(uid);
}
