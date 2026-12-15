import NetInfo from '@react-native-community/netinfo';
import * as Location from 'expo-location';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { errorMessage, apiAccountUid, getApiSession, isApiSessionActive, registrarGpsAtualizacao } from '../config/api';
import { useAuth } from '../contexts/AuthContext';
import { criarMotorNavegacao } from '../services/motorNavegacao';
import { publicarGps, consultarGps } from '../services/rastreamento';
import { createPositionSender } from '../services/telemetria';
import { iniciarPublicacaoNativa, publicacaoNativaVigente } from '../services/navigationLocation';

export function useCompartilhamentoGps(tipo: string, id: string, ativo: boolean, informar: (mensagem: string) => void, onTerminal?:()=>void) {
    const {user,sessionGeneration}=useAuth();
    const conta = user?.id;
    const contaAtual = useRef(conta);
    contaAtual.current = conta;
    const callbackTerminal=useRef(onTerminal);callbackTerminal.current=onTerminal;

    useEffect(() => {
        if (!ativo || !conta) return;
        const authSession=getApiSession();
        if(!authSession)return;
        const liberarGps=registrarGpsAtualizacao?.();
        const autenticado=()=>isApiSessionActive(authSession);
        let montado = true;
        let terminal = false;
        let verificacao:AbortController|undefined;
        let online = false;
        let emPrimeiroPlano = AppState.currentState === 'active' || AppState.currentState == null;
        let sessao = 0;
        let falhas = 0;
        let tentouNativo = false;
        let avisoNativo = '';
        let retry: ReturnType<typeof setTimeout> | undefined;
        let vigia: ReturnType<typeof setInterval> | undefined;
        let ultimoFix = 0;
        let assinatura: Location.LocationSubscription | null = null;
        const motor = criarMotorNavegacao();
        const sender = createPositionSender(conta, () => ({
            userId: contaAtual.current, viagemId: Number(id), online, active: emPrimeiroPlano && !terminal && autenticado(), mounted: montado,
        }), async (execucao, latitude, longitude, signal, amostra) => {
            if (!amostra) return;
            await publicarGps(tipo, String(execucao), {
                latitude, longitude, ...amostra, amostraId: `gps-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            }, signal);
        });

        function pausar() {
            ++sessao;
            clearTimeout(retry);
            clearInterval(vigia);
            assinatura?.remove();
            assinatura = null;
            motor.perderSinal();
            sender.cancel();
        }

        function recuperar() {
            pausar();
            if (!montado || terminal || !autenticado() || contaAtual.current !== conta || !emPrimeiroPlano || !online) return;
            const espera = Math.min(30000, 2000 * 2 ** Math.min(falhas++, 4));
            retry = setTimeout(() => { void iniciar(); }, espera);
        }

        async function iniciar() {
            const atual = ++sessao;
            const vigente = () => montado && !terminal && autenticado() && contaAtual.current === conta && emPrimeiroPlano && online && atual === sessao;
            if(!vigente()) return;
            try {
                const permissao = await Location.getForegroundPermissionsAsync();
                if (!vigente()) return;
                if (!permissao.granted) throw new Error('Permissão de localização revogada.');
                if (permissao.android?.accuracy === 'coarse' || permissao.ios?.accuracy === 'reduced') {
                    throw new Error('Ative a localização precisa para compartilhar a posição.');
                }
                if (!await Location.hasServicesEnabledAsync()) throw new Error('GPS desligado.');
                if (!vigente()) return;
                if (publicacaoNativaVigente(tipo, id)) { informar(''); return; }
                if (!tentouNativo) {
                    tentouNativo = true;
                    try {
                        const iniciou = await iniciarPublicacaoNativa(tipo, id);
                        if (iniciou) { sender.cancel(); if (vigente()) informar(''); return; }
                        tentouNativo = false;
                    } catch (e) { avisoNativo = errorMessage(e); if (vigente()) informar(avisoNativo); }
                    if (!vigente()) return;
                }
                const observacao = await Location.watchPositionAsync({
                    accuracy: Location.Accuracy.High,
                    timeInterval: 2500,
                    distanceInterval: 0,
                }, loc => {
                    if (!vigente() || publicacaoNativaVigente(tipo, id)) return;
                    const fix = motor.processar(loc, Date.now(), null);
                    if (typeof fix === 'string' || fix.amostra.precisao > 35) return;
                    falhas = 0;
                    ultimoFix = Date.now();
                    const { ponto, precisao, instante, velocidade } = fix.amostra;
                    void sender.send({ ...ponto, precisao, observadoEm: new Date(instante).toISOString(),
                        velocidade: velocidade ?? undefined }).then(enviado => {
                        if (vigente() && enviado) informar(avisoNativo);
                    }).catch(async e => {
                        if (!vigente()) return;
                        if(tipo==='VIAGEM' && (e as {status?:number})?.status===404) {
                            terminal=true; pausar();
                            const uid=apiAccountUid?.();void import('../services/navigationLocation').then(m=>m.pararPublicacaoNativa(tipo,id,uid)).catch(()=>{});
                            const controller=new AbortController();verificacao=controller;
                            try{await consultarGps(tipo,id,controller.signal);}catch(probe){
                                if(montado && autenticado() && contaAtual.current===conta && !controller.signal.aborted && (probe as {status?:number})?.status===404) callbackTerminal.current?.();
                            }
                            if(!montado || !autenticado() || contaAtual.current!==conta || controller.signal.aborted)return;
                        }
                        informar(errorMessage(e));
                    });
                }, () => { if (vigente()) { informar('GPS indisponível. Verifique a localização do aparelho.'); recuperar(); } });
                if (vigente()) {
                    assinatura = observacao;
                    ultimoFix = Date.now();
                    vigia = setInterval(() => {
                        if (vigente() && Date.now() - ultimoFix >= 20000) {
                            informar('Sem amostra GPS recente. Tentando recuperar a localização.');
                            recuperar();
                        }
                    }, 5000);
                } else observacao.remove();
            } catch (e) {
                if (vigente()) { informar(errorMessage(e)); recuperar(); }
            }
        }

        const encerrar=()=>{terminal=true;verificacao?.abort();pausar();};
        authSession.signal.addEventListener('abort',encerrar,{once:true});
        if(authSession.signal.aborted)encerrar();
        const rede = NetInfo.addEventListener(estado => {
            const conectada = estado.isConnected !== false && estado.isInternetReachable !== false;
            if (conectada === online) return;
            online = conectada;
            if (online && emPrimeiroPlano) void iniciar();
            else pausar();
        });
        const app = AppState.addEventListener('change', estado => {
            if (estado === 'inactive') return;
            const visivel = estado === 'active';
            if (visivel === emPrimeiroPlano) return;
            emPrimeiroPlano = visivel;
            if (emPrimeiroPlano && online) void iniciar();
            else pausar();
        });
        return () => {
            montado = false;
            liberarGps?.();
            authSession.signal.removeEventListener('abort',encerrar);
            verificacao?.abort();
            pausar();
            rede();
            app.remove();
        };
    }, [ativo, conta, sessionGeneration, id, informar, tipo]);
}
