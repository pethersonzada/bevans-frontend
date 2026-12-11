import { OnboardingPermissoes } from '../components/OnboardingPermissoes';
import { LembretesHome } from '../components/LembretesHome';
import { cancelarLembretesHoje } from '../services/lembretesLocais';
import { sentidosConfirmados } from '../services/planejamentoLembretes';
import * as Location from 'expo-location';
import { acompanharRadar } from '../config/radarStream';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { atualizarFixRadar, type RadarFix } from '../services/radarVisual';
import { themedStyles } from '../styles/themedStyles';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { HeaderHome } from '../components/HeaderHome';
import { useAppAlert } from '../contexts/AppAlertContext';
import { CardsTurmasPassageiro } from '../components/cards/CardsTurmasPassageiro';
import { Ionicons } from '@expo/vector-icons';
import { getCurrentCoordinates } from '../services/location';
import { useFocusEffect,useRouter } from 'expo-router';
import { useHomeRefresh } from '../hooks/useHomeRefresh';
import { useFocusedPolling } from '../hooks/useFocusedPolling';
import { fetchMinhaConfirmacao, fetchMinhaPosicao, consultarViagemRadar, mensagemMinhaOperacao, type PosicaoPassageiro } from '../services/passageiroHome';
import { conferirPresencaPassageiro, PresencaIndeterminadaError, salvarPresencaPassageiro } from '../services/presencaPassageiro';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AppState,
    
    ScrollView,
    RefreshControl,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';

import { apiFetch, errorMessage, readApiError, readApiJson } from '../config/api';
import { AsyncState } from '../components/AsyncState';
import { HistoricoTurma } from '../components/HistoricoTurma';
import { globalStyles } from '../styles/globalStyles';
import { theme } from '../styles/theme';

import { MapaRadarPassageiro } from '../components/passageiro/MapaRadarPassageiro';
import { PresencaTurma } from '../components/passageiro/PresencaTurma';
import { AlteracaoViagemAtiva } from '../components/passageiro/AlteracaoViagemAtiva';
import type { ConfirmacaoPresenca } from '../types/presenca';
import { useAuth } from '../contexts/AuthContext';


interface Coordenadas {
    latitude: number;
    longitude: number;
}

export default function HomePassageiro() {
    const darkMode = useThemeRevision() === 'dark';
    const insets = useSafeAreaInsets();
    const Alert = useAppAlert();
    const { user, sessionGeneration } = useAuth();
    const router = useRouter();
    const [permissionRevision,setPermissionRevision]=useState(0);
    const [confirmacaoTurmaId,setConfirmacaoTurmaId]=useState<number|null>(null);
    const primeiraCarga = useRef(true);
    const dadosRequestRef = useRef(0);
    const gpsSolicitadoRef = useRef(false);
    const gpsController = useRef<AbortController | null>(null);
    useEffect(() => () => gpsController.current?.abort(), []);

    const [loading, setLoading] = useState(true);
    const [erroCarga, setErroCarga] = useState<string | null>(null);
    const [temEndereco, setTemEndereco] = useState(true);
    const [confirmacao, setConfirmacao] =
        useState<ConfirmacaoPresenca | null>(null);

    const [salvandoPresenca, setSalvandoPresenca] =
        useState(false);
    const presencaPendente = useRef(false);

    const [turmasPassageiro, setTurmasPassageiro] =
        useState<any[]>([]);

    const [turmaSelecionadaId, setTurmaSelecionadaId] =
        useState<number | null>(null);

    const turmaSelecionadaRef = useRef<number | null>(null);
    const conta=useRef({id:user.id,sessionGeneration,terminais:new Set<number>(),presencasIncertas:new Set<number>()});
    if(conta.current.id!==user.id || conta.current.sessionGeneration!==sessionGeneration)
        conta.current={id:user.id,sessionGeneration,terminais:new Set<number>(),presencasIncertas:new Set<number>()};
    const selecaoGeracao=useRef(0);
    type ConsultaPresenca = { owner:typeof conta.current; turmaId:number; geracao:number; em:number|null; falhou:boolean };
    const consultaPresencaRef = useRef<ConsultaPresenca|null>(null);
    const [consultaPresenca,setConsultaPresenca] = useState<ConsultaPresenca|null>(null);
    const marcarConsultaPresenca = useCallback((owner:typeof conta.current, turmaId:number, sucesso:boolean) => {
        if (owner!==conta.current || turmaSelecionadaRef.current!==turmaId) return;
        const anterior=consultaPresencaRef.current;
        const geracao=selecaoGeracao.current;
        const em=sucesso ? Date.now() : anterior?.owner===owner && anterior.turmaId===turmaId && anterior.geracao===geracao ? anterior.em : null;
        const proxima={owner,turmaId,geracao,em,falhou:!sucesso};
        consultaPresencaRef.current=proxima;
        setConsultaPresenca(proxima);
    },[]);

    const [minhaLocalizacao, setMinhaLocalizacao] = useState<Coordenadas | null>(null);
    const [posicaoVan, setPosicaoVan] = useState<RadarFix | null>(null);
    const alturaRadar = Math.max(224, Math.min(320, useWindowDimensions().height * .36));
    const scrollRadarRef = useRef<ScrollView>(null);
    const centroRadarRef = useRef<{chave:string; centro:Coordenadas} | null>(null);
    const [radarExpandidoChave, setRadarExpandidoChave] = useState<string | null>(null);
    const gpsExpiryTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
    const [statusViagem, setStatusViagem] = useState('CARREGANDO');
    const statusViagemRef = useRef('CARREGANDO');
    statusViagemRef.current = statusViagem;
    const [statusGps, setStatusGps] = useState('AGUARDANDO');
    const [erroRadar, setErroRadar] = useState('');
    const [minhaOperacao, setMinhaOperacao] = useState<PosicaoPassageiro | null>(null);
    const [erroOperacao, setErroOperacao] = useState('');
    const viagemAtivaRef = useRef<number | null>(null);
    const [viagemRadarId, setViagemRadarId] = useState<number|null>(null);
    useFocusEffect(useCallback(() => {
        const clear = () => {
            if (gpsExpiryTimer.current) clearTimeout(gpsExpiryTimer.current);
            gpsExpiryTimer.current = null;
            setPosicaoVan(null);
            setStatusGps('AGUARDANDO');
            setMinhaOperacao(null);
            setErroOperacao('Aguardando atualização do embarque.');
        };
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') clear();
        });
        return () => {
            subscription.remove();
            clear();
        };
    }, []));

    const [turma, setTurma] = useState<any>(null);
    const [enderecos, setEnderecos] = useState<any[]>([]);
    useEffect(() => {
        primeiraCarga.current = true;
        gpsSolicitadoRef.current = false;
        ++selecaoGeracao.current;
        turmaSelecionadaRef.current = null;
        setTurmaSelecionadaId(null); setTurma(null); setTurmasPassageiro([]);
        setConfirmacao(null);setConfirmacaoTurmaId(null); setEnderecos([]); setMinhaLocalizacao(null);
        setPosicaoVan(null); statusViagemRef.current = 'CARREGANDO'; setStatusViagem('CARREGANDO'); setStatusGps('AGUARDANDO');
        setErroRadar(''); setLoading(true);
        setMinhaOperacao(null); setErroOperacao(''); viagemAtivaRef.current = null; setViagemRadarId(null);
        return () => { dadosRequestRef.current++; ++selecaoGeracao.current; gpsController.current?.abort(); if(gpsExpiryTimer.current)clearTimeout(gpsExpiryTimer.current); };
    }, [user?.id, sessionGeneration]);

    const buscarLocalizacaoPassageiro = useCallback(async () => {
        gpsController.current?.abort();
        const controller = new AbortController();
        gpsController.current = controller;
        try {
            const coordinates = await getCurrentCoordinates({ signal: controller.signal });
            if (!controller.signal.aborted) setMinhaLocalizacao(coordinates);
        } catch { /* The home remains usable without device location. */ }
    }, []);

    const carregarDadosSilencioso = useCallback(
        async (turmaPreferidaId?: number) => {
            if (!user?.id) return null;
            const requestId = ++dadosRequestRef.current,owner=conta.current;
            const atual = () => owner===conta.current && owner.id===user.id && requestId === dadosRequestRef.current;
            setErroCarga(null);

            try {
                const [resTurmas, resEnderecos] =
                    await Promise.all([
                        apiFetch(
                            `/turmas/usuario/${user.id}/todas`,
                            {
                                headers: {
                                    'Bypass-Tunnel-Reminder': 'true',
                                },
                            }
                        ),
                        apiFetch(
                            `/enderecos/usuario/${user.id}`,
                            {
                                headers: {
                                    'Bypass-Tunnel-Reminder': 'true',
                                },
                            }
                        ),
                    ]);

                if (resEnderecos.ok) {
                    const lista = await readApiJson<any>(resEnderecos);
                    if (!atual()) return null;
                    if (!Array.isArray(lista)) throw new Error('Resposta de endereços inválida.');
                    setEnderecos(lista);
                    setTemEndereco(lista.length > 0);
                } else {
                    throw await readApiError(resEnderecos);
                }

                if (!resTurmas.ok) {
                    throw await readApiError(resTurmas);
                }

                const respostaTurmas: any[] = await readApiJson<any>(resTurmas);
                if (!atual()) return null;
                if (!Array.isArray(respostaTurmas)) throw new Error('Resposta de turmas inválida.');
                const turmasRecebidas=respostaTurmas.filter(t=>!owner.terminais.has(t.id));

                setTurmasPassageiro(turmasRecebidas);

                const preferida =
                    turmaPreferidaId ??
                    turmaSelecionadaRef.current;

                const turmaAtual =
                    turmasRecebidas.find(
                        t => t.id === preferida
                    ) ?? turmasRecebidas[0] ?? null;

                const turmaAtualId =
                    turmaAtual?.id ?? null;

                if(turmaSelecionadaRef.current!==turmaAtualId){++selecaoGeracao.current;setConfirmacao(null);setConfirmacaoTurmaId(null);setPosicaoVan(null);setStatusGps('AGUARDANDO');viagemAtivaRef.current=null;setViagemRadarId(null);}
                turmaSelecionadaRef.current = turmaAtualId;
                setTurmaSelecionadaId(turmaAtualId);
                setTurma(turmaAtual);

                if (!turmaAtualId) {
                    setConfirmacao(null);setConfirmacaoTurmaId(null);
                    setPosicaoVan(null);
                    setStatusViagem('INATIVA');
                    setStatusGps('GARAGEM');
                    return null;
                }

                let saved: ConfirmacaoPresenca | null;
                try { saved = await fetchMinhaConfirmacao(user.id, turmaAtualId); }
                catch (error) {
                    if (atual() && turmaSelecionadaRef.current===turmaAtualId) marcarConsultaPresenca(owner,turmaAtualId,false);
                    throw error;
                }

                // Não aplicar resultados de turma anterior.
                if (
                    !atual() ||
                    turmaSelecionadaRef.current !==
                    turmaAtualId
                ) {
                    return null;
                }

                setConfirmacao(saved);setConfirmacaoTurmaId(turmaAtualId);
                marcarConsultaPresenca(owner,turmaAtualId,true);

                return turmaAtualId;
            } catch (error) {
                if (atual()) setErroCarga(errorMessage(error));
                console.log(
                    'Erro ao atualizar dados do passageiro.',
                    error
                );
                return false;
            }
        },
        [user?.id]
    );

    const { refreshing, refresh } = useHomeRefresh(user?.id ?? null, async () => {
        if (primeiraCarga.current) setLoading(true);
        if (!gpsSolicitadoRef.current) {
            gpsSolicitadoRef.current = true;
            void Location.getForegroundPermissionsAsync().then(permission=>{if(permission.status==='granted')return buscarLocalizacaoPassageiro();}).catch(()=>{});
        }
        const result = await carregarDadosSilencioso();
        setLoading(false);
        primeiraCarga.current = false;
        return result !== false;
    });

    function invalidarTurma(id:number,owner:typeof conta.current,geracao:number){
        if(conta.current!==owner || selecaoGeracao.current!==geracao || turmaSelecionadaRef.current!==id || owner.terminais.has(id)) return;
        owner.terminais.add(id); ++selecaoGeracao.current; ++dadosRequestRef.current;
        turmaSelecionadaRef.current=null; viagemAtivaRef.current=null;
        setTurmasPassageiro(lista=>lista.filter(t=>t.id!==id));
        setTurmaSelecionadaId(null);setTurma(null);setViagemRadarId(null);
        setConfirmacao(null);setConfirmacaoTurmaId(null);setMinhaOperacao(null);setPosicaoVan(null);
        setStatusGps('AGUARDANDO');statusViagemRef.current='INDETERMINADO';setStatusViagem('INDETERMINADO');
        setErroRadar('');setErroOperacao('');
        void carregarDadosSilencioso();
    }

    const pollingKey = user?.id && turmaSelecionadaId ? user.id + ':' + turmaSelecionadaId + ':' + selecaoGeracao.current : false;
    useFocusedPolling(async signal => {
        const turmaId = turmaSelecionadaRef.current,owner=conta.current,geracao=selecaoGeracao.current;
        const atual=()=>!signal.aborted&&owner===conta.current&&geracao===selecaoGeracao.current&&turmaSelecionadaRef.current===turmaId;
        if (!turmaId || owner.terminais.has(turmaId)) return;
        try {
            const radar = await consultarViagemRadar(turmaId, signal);
            if (!atual()) return;
            statusViagemRef.current = radar.status; setStatusViagem(radar.status);
            setErroRadar('');
            if (radar.status !== 'ATIVA' || viagemAtivaRef.current !== radar.viagemId) { setPosicaoVan(null); setStatusGps(radar.gps); }
            if (viagemAtivaRef.current !== radar.viagemId) {
                viagemAtivaRef.current = radar.viagemId; setViagemRadarId(radar.viagemId);
                setMinhaOperacao(null);
                setErroOperacao('');
            }
            if (radar.viagemId) {
                try {
                    const operacao = await fetchMinhaPosicao(radar.viagemId, signal);
                    if (atual() && viagemAtivaRef.current === radar.viagemId) {
                        setMinhaOperacao(operacao);
                        setErroOperacao('');
                    }
                } catch (error) {
                    if (atual() && viagemAtivaRef.current === radar.viagemId) {
                        setMinhaOperacao(null);
                        setErroOperacao(errorMessage(error));
                    }
                }
            } else {
                setMinhaOperacao(null);
            }
        } catch (error) {
            if (atual() && (error as {status?:number})?.status===404) {invalidarTurma(turmaId,owner,geracao);return;}
            if (atual()) {statusViagemRef.current = 'INDETERMINADO';setStatusViagem('INDETERMINADO');setStatusGps('AGUARDANDO');setPosicaoVan(null);setErroRadar(errorMessage(error));setMinhaOperacao(null);viagemAtivaRef.current=null;setViagemRadarId(null);}
        }
    }, 10000, pollingKey, true, () => {
        setPosicaoVan(null); setStatusGps('AGUARDANDO');
        setMinhaOperacao(null);
        setErroOperacao('Sem conexão. A posição na fila está indisponível.');
    });

    useFocusedPolling(async signal => {
        const id = viagemRadarId, turmaId = turmaSelecionadaId;
        if (!id || !turmaId) return;
        const owner=conta.current,geracao=selecaoGeracao.current;
        const atual=()=>!signal.aborted && conta.current===owner && selecaoGeracao.current===geracao && turmaSelecionadaRef.current===turmaId && viagemAtivaRef.current===id;
        try { await acompanharRadar(id,signal,snapshot=>{
            if(!atual()) return;
            setPosicaoVan(previous=>atualizarFixRadar(previous,snapshot.position));
            setStatusGps(snapshot.position?'ONLINE':'AGUARDANDO');
            if(snapshot.estado==='FINALIZADA'||snapshot.estado==='SEM_AUTORIZACAO'){
                const status=snapshot.estado==='FINALIZADA'?'INATIVA':'INDETERMINADO';
                statusViagemRef.current=status;setStatusViagem(status);
                viagemAtivaRef.current=null;setViagemRadarId(null);setMinhaOperacao(null);
            }
        }); } catch(error) {
            if(!atual()) return;
            if((error as {status?:number})?.status!==404) throw error;
            // O endpoint SSE pode não estar disponível mesmo com a turma ativa.
            try {
                const estado=await consultarViagemRadar(turmaId,signal);
                if(atual() && estado.viagemId!==id) {
                    viagemAtivaRef.current=null;setViagemRadarId(null);setPosicaoVan(null);setMinhaOperacao(null);
                }
            } catch(probe) {
                if(atual() && (probe as {status?:number})?.status===404) invalidarTurma(turmaId,owner,geracao);
            }
        }
    }, 10000, pollingKey && viagemRadarId && statusViagem==='ATIVA' ? pollingKey+':'+viagemRadarId : false, true,
        ()=>{setPosicaoVan(null);setStatusGps('AGUARDANDO');});

    useFocusedPolling(async signal => {
        const turmaId = turmaSelecionadaRef.current;
        if (!user?.id || !turmaId || salvandoPresenca) return;
        const revision = dadosRequestRef.current,owner=conta.current,geracao=selecaoGeracao.current;
        const vigente=()=>!signal.aborted && owner===conta.current && geracao===selecaoGeracao.current &&
            turmaSelecionadaRef.current===turmaId && revision===dadosRequestRef.current && !presencaPendente.current;
        try {
            const saved = await fetchMinhaConfirmacao(user.id, turmaId, signal);
            if (vigente()) {
                setConfirmacao(saved);setConfirmacaoTurmaId(turmaId);
                marcarConsultaPresenca(owner,turmaId,true);
            }
        } catch(error) {
            if(vigente()) marcarConsultaPresenca(owner,turmaId,false);
            throw error;
        }
    }, 30000, pollingKey, false, () => {
        const turmaId=turmaSelecionadaRef.current;
        if(turmaId) marcarConsultaPresenca(conta.current,turmaId,false);
    });

    const registrarPresenca = useCallback(
        async (
            status: string,
            enderecoIda?: number,
            enderecoVolta?: number
        ): Promise<boolean> => {
            const turmaId = turmaSelecionadaRef.current,owner=conta.current,geracao=selecaoGeracao.current;
            const vigente=()=>owner===conta.current && geracao===selecaoGeracao.current && turmaSelecionadaRef.current===turmaId;

            if (!user?.id || !turmaId || presencaPendente.current || owner.terminais.has(turmaId) || owner.presencasIncertas.has(turmaId)) {
                return false;
            }

            const consulta=consultaPresencaRef.current;
            if (!consulta || consulta.owner!==owner || consulta.turmaId!==turmaId || consulta.geracao!==geracao ||
                consulta.falhou || consulta.em===null) {
                Alert.alert('Presença desatualizada', 'Atualize sua confirmação antes de alterar a presença.');
                return false;
            }

            if (statusViagemRef.current !== 'INATIVA') {
                Alert.alert('Presença bloqueada', 'Aguarde o fim da viagem ou a confirmação de que não há viagem ativa.');
                return false;
            }
            presencaPendente.current = true;
            dadosRequestRef.current++;
            setSalvandoPresenca(true);

            try {
                const dataAcao=new Date();
                const salva = await salvarPresencaPassageiro(String(user.id), turmaId, status, enderecoIda, enderecoVolta);
                void cancelarLembretesHoje(String(user.id),turmaId,'passageiro',sentidosConfirmados(salva?.status),dataAcao).catch(()=>{});
                if (!vigente()) return false;
                dadosRequestRef.current++;
                setConfirmacao(salva);
                setConfirmacaoTurmaId(turmaId);
                marcarConsultaPresenca(owner,turmaId,true);
                await carregarDadosSilencioso(turmaId);
                return true;
            } catch (error) {
                if (error instanceof PresencaIndeterminadaError) {
                    if (owner === conta.current && !owner.terminais.has(turmaId)) {
                        owner.presencasIncertas.add(turmaId);
                        // Invalida leituras iniciadas antes da resposta inconclusiva.
                        dadosRequestRef.current++;
                    }
                    return false;
                }
                if(!vigente()) return false;
                console.log(
                    'Erro ao registrar presença:',
                    error
                );

                Alert.alert(
                    'Erro',
                    errorMessage(error)
                );

                return false;
            } finally {
                presencaPendente.current = false;
                setSalvandoPresenca(false);
            }
        },
        [
            user?.id,
            carregarDadosSilencioso,
        ]
    );

    // Reconciliação explícita é somente leitura: jamais repete a confirmação.
    const conferirPresenca = async () => {
        const turmaId = turmaSelecionadaRef.current, owner = conta.current, geracao = selecaoGeracao.current;
        if (!user.id || !turmaId || presencaPendente.current || !owner.presencasIncertas.has(turmaId)) return;
        const vigente = () => owner === conta.current && geracao === selecaoGeracao.current && turmaSelecionadaRef.current === turmaId;
        presencaPendente.current = true;
        setSalvandoPresenca(true);
        dadosRequestRef.current++;
        try {
            const salva = await conferirPresencaPassageiro(String(user.id), turmaId);
            if (!vigente()) return;
            dadosRequestRef.current++;
            setConfirmacao(salva);
            setConfirmacaoTurmaId(turmaId);
            marcarConsultaPresenca(owner,turmaId,true);
            owner.presencasIncertas.delete(turmaId);
        } catch {
            if (vigente()) Alert.alert('Conferência indisponível', 'Ainda não foi possível consultar sua presença. Tente conferir novamente quando a conexão voltar.');
        } finally {
            presencaPendente.current = false;
            setSalvandoPresenca(false);
        }
    };
    const presencaIncerta = turmaSelecionadaId !== null && conta.current.presencasIncertas.has(turmaSelecionadaId);
    const consultaAtual=consultaPresenca?.owner===conta.current && consultaPresenca.turmaId===turmaSelecionadaId &&
        consultaPresenca.geracao===selecaoGeracao.current ? consultaPresenca : null;
    const presencaAtualizada=!!consultaAtual && !consultaAtual.falhou && consultaAtual.em!==null;
    const exibirPresenca=presencaAtualizada || statusViagem==='ATIVA';

    useEffect(() => {
        if (gpsExpiryTimer.current) clearTimeout(gpsExpiryTimer.current);
        if (posicaoVan) gpsExpiryTimer.current = setTimeout(() => {setPosicaoVan(current=>current&&current.expiresAt<=Date.now()?null:current);}, Math.max(0,posicaoVan.expiresAt-Date.now()));
        return () => { if (gpsExpiryTimer.current) clearTimeout(gpsExpiryTimer.current); };
    }, [posicaoVan]);
    const radarAoVivo = statusViagem === 'ATIVA' && statusGps === 'ONLINE' && !!posicaoVan && posicaoVan.expiresAt > Date.now();
    const centroMapa = useMemo(() => posicaoVan || minhaLocalizacao, [minhaLocalizacao, posicaoVan]);
    const radarChave = JSON.stringify([user?.id, turmaSelecionadaId, viagemAtivaRef.current]);
    // Ao perder foco o fix é apagado por segurança. Conserva somente o centro
    // da instância da mesma viagem; não exibe marcador antigo como posição atual.
    if (statusViagem !== 'ATIVA' || centroRadarRef.current?.chave !== radarChave) centroRadarRef.current = null;
    if (statusViagem === 'ATIVA' && posicaoVan && centroMapa) centroRadarRef.current = {chave:radarChave, centro:centroMapa};
    const centroRadar = centroRadarRef.current?.centro;
    const radarExpandido = !!centroRadar && radarExpandidoChave === radarChave;
    useEffect(() => {
        if (radarExpandidoChave && !centroRadar) setRadarExpandidoChave(null);
    }, [radarExpandidoChave, centroRadar]);
    const expandirRadar = useCallback((expandido: boolean) => {
        setRadarExpandidoChave(expandido ? radarChave : null);
        if (expandido) scrollRadarRef.current?.scrollTo({y:0,animated:false});
    }, [radarChave]);

    if (!loading && erroCarga && turmasPassageiro.length === 0) {
        return <View style={[globalStyles.container, styles.center]}><AsyncState message={erroCarga} onRetry={refresh} /></View>;
    }

    if (loading) {
        return (
            <View style={[globalStyles.container, styles.center]}>
                <AsyncState loading title="Carregando suas turmas..." />
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <StatusBar barStyle={darkMode ? "light-content" : "dark-content"} backgroundColor="transparent" translucent />

            {!radarExpandido && <HeaderHome nome={user.nome} />}

            <ScrollView ref={scrollRadarRef} scrollEnabled={!radarExpandido} removeClippedSubviews={false} keyboardShouldPersistTaps="handled"
                contentContainerStyle={[styles.scrollContent, { paddingHorizontal: Math.max(insets.left, insets.right, 20) },
                    radarExpandido && {flexGrow:1,maxWidth:'100%',padding:0,paddingHorizontal:0,paddingBottom:insets.bottom,gap:0}]}
                showsVerticalScrollIndicator={false}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.colors.primary} colors={[theme.colors.primary]} />}>
                {!radarExpandido && user.id && <OnboardingPermissoes key={user.id} owner={user.id} motorista={false} onLocation={setMinhaLocalizacao} onPermissionChange={()=>setPermissionRevision(r=>r+1)}/>}
                {!radarExpandido && erroCarga && <AsyncState message={erroCarga} onRetry={refresh} />}
                {!radarExpandido && turmasPassageiro.length > 0 && (
                    <CardsTurmasPassageiro
                        turmas={turmasPassageiro}
                        turmaSelecionadaId={turmaSelecionadaId}
                        refreshing={refreshing}
                        onRefresh={refresh}
                        onSelecionarTurma={item => {
                            if (item.id === turmaSelecionadaRef.current || conta.current.terminais.has(item.id)) return;
                            dadosRequestRef.current++; ++selecaoGeracao.current;
                            turmaSelecionadaRef.current = item.id;
                            setTurmaSelecionadaId(item.id);
                            setTurma(item);
                            setConfirmacao(null);setConfirmacaoTurmaId(null);
                            if (gpsExpiryTimer.current) clearTimeout(gpsExpiryTimer.current);
                            gpsExpiryTimer.current = null;
                            setPosicaoVan(null);
                            statusViagemRef.current = 'CARREGANDO'; setStatusViagem('CARREGANDO');
                            setStatusGps('AGUARDANDO');
                            setErroRadar('');
                            setMinhaOperacao(null); setErroOperacao(''); viagemAtivaRef.current = null; setViagemRadarId(null);
                            void carregarDadosSilencioso(item.id);
                        }}
                        onEntrarTurma={() => router.push('/entrar-turma')}
                    />
                )}

                {!radarExpandido && !temEndereco && (
                    <TouchableOpacity
                        style={styles.bannerAlerta}
                        onPress={() => router.push('/cadastro-endereco')}
                        activeOpacity={0.8}
                    >
                        <View style={styles.alertaIconCircle}>
                            <Ionicons name="location" size={22} color={theme.colors.danger} />
                        </View>
                        <View style={styles.flexOne}>
                            <Text style={styles.alertaTitulo}>Endereço Pendente</Text>
                            <Text style={styles.alertaTexto}>Toque aqui para definir o seu local de embarque.</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={theme.colors.textLight} />
                    </TouchableOpacity>
                )}


                {turma ? (
                    <>
                        <View style={[styles.radarHeader,radarExpandido && {display:'none'}]}>
                            <Text style={styles.sectionTitle}>Radar da Van</Text>
                            <View style={[
                                styles.statusBadge,
                                radarAoVivo ? styles.badgeOnline : styles.badgeOffline
                            ]}>
                                <View style={[
                                    styles.statusDot,
                                    radarAoVivo ? styles.dotOnline : styles.dotOffline
                                ]} />
                                <Text style={[
                                    styles.statusBadgeText,
                                    radarAoVivo ? styles.textOnline : styles.textOffline
                                ]}>
                                    {statusViagem === 'CARREGANDO' ? 'Consultando' : statusViagem === 'INDETERMINADO' ? 'Indisponível' : statusViagem === 'INATIVA' ? 'Sem viagem' : radarAoVivo ? 'Ao vivo' : 'Sem sinal'}
                                </Text>
                            </View>
                        </View>

                        <View style={[styles.radarCard,{height:statusViagem === 'ATIVA' && centroRadar ? alturaRadar : 180},
                            radarExpandido && {height:undefined,flex:1,borderRadius:0}]}>
                            {statusViagem === 'CARREGANDO' ? (
                                <AsyncState loading title="Consultando a viagem" message="Verificando o estado atual da van." />
                            ) : statusViagem === 'INDETERMINADO' ? (
                                <AsyncState title="Estado da viagem indisponível" message={erroRadar || 'Aguardando uma resposta válida do servidor.'} />
                            ) : statusViagem === 'INATIVA' ? (
                                <View style={styles.cadeadoBox}>
                                    <View style={styles.busIconContainer}>
                                        <Ionicons name="bus-outline" size={36} color={theme.colors.textLight} />
                                    </View>
                                    <Text style={styles.cadeadoTitulo}>Nenhuma viagem ativa</Text>
                                    <Text style={styles.cadeadoSubtitulo}>O radar será ativado quando a viagem começar.</Text>
                                </View>
                            ) : centroRadar ? (
                                <MapaRadarPassageiro key={radarChave} centroMapa={centroRadar} minhaLocalizacao={minhaLocalizacao} posicaoVan={posicaoVan} atual={radarAoVivo} onExpandir={expandirRadar} />
                            ) : (
                                <View style={styles.center}>
                                    <AsyncState status="empty" title="Viagem em andamento; localização indisponível" message="Aguardando uma localização recente da van. O radar tenta atualizar automaticamente." />
                                </View>
                            )}
                        </View>

                        {!radarExpandido && radarAoVivo && posicaoVan?.eta && (
                            <View style={styles.statusViagemCard}>
                                <View style={styles.statusViagemHeader}>
                                    <Text style={styles.statusViagemTitle}>Previsão individual</Text>
                                    <View style={styles.emCursoBadge}><Text style={styles.emCursoText}>Confiança {posicaoVan.eta.confianca==='MEDIA'?'média':'baixa'}</Text></View>
                                </View>
                                <View style={styles.filaBox}>
                                    <Text accessibilityLiveRegion="polite" style={styles.filaValue}>{Math.ceil(posicaoVan.eta.etaMinSegundos/60)}–{Math.ceil(posicaoVan.eta.etaMaxSegundos/60)} min</Text>
                                    <Text style={styles.filaLabel}>{posicaoVan.eta.paradasAntes} parada(s) antes · {(posicaoVan.eta.distanciaRestanteMetros/1000).toFixed(1)} km restantes</Text>
                                    <Text style={styles.filaLabel}>Estimativa até {posicaoVan.eta.alvo==='EMBARQUE'?'seu embarque':posicaoVan.eta.alvo==='DESTINO'?'o destino':'seu desembarque'}</Text>
                                </View>
                            </View>
                        )}
                        {!radarExpandido && statusViagem === 'ATIVA' && (
                            <View style={styles.statusViagemCard}>
                                <View style={styles.statusViagemHeader}>
                                    <View style={styles.statusViagemTitleBox}>
                                        <Ionicons name="navigate-outline" size={18} color={theme.colors.primary}/>
                                        <Text style={styles.statusViagemTitle}>Sua viagem</Text>
                                    </View>
                                    <View style={styles.emCursoBadge}>
                                        <Text style={styles.emCursoText}>EM CURSO</Text>
                                    </View>
                                </View>
                                <View style={styles.filaBox}>
                                    <Text accessibilityLiveRegion="polite" style={styles.filaValue}>
                                        {erroOperacao || mensagemMinhaOperacao(minhaOperacao)}
                                    </Text>
                                    {minhaOperacao?.estado === 'AGUARDANDO' && !erroOperacao &&
                                        <Text style={styles.filaLabel}>Acompanhe a posição da van no radar.</Text>}
                                </View>
                            </View>
                        )}

                        {!radarExpandido && user.id && turmaSelecionadaId && <LembretesHome key={user.id+':'+turmaSelecionadaId} owner={user.id} turma={turmaSelecionadaId} turno={turma.turno||''} perfil="passageiro" concluidos={sentidosConfirmados(confirmacao?.status)} ready={!presencaIncerta && presencaAtualizada && confirmacaoTurmaId===turmaSelecionadaId} permissionRevision={permissionRevision}/>}
                        {!radarExpandido && presencaIncerta && <AsyncState
                            loading={salvandoPresenca}
                            title="Confirmação ainda não verificada"
                            message="A alteração pode ter sido salva. Confira sua presença atual no servidor antes de registrar outra resposta."
                            actionLabel="Conferir confirmação"
                            onRetry={conferirPresenca}
                        />}
                        {!radarExpandido && !presencaIncerta && consultaAtual?.em!=null && (
                            <Text style={styles.filaLabel} accessibilityLiveRegion="polite">
                                {presencaAtualizada ? 'Presença consultada' : 'Última consulta de presença (dados anteriores)'}: {new Date(consultaAtual.em).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}
                            </Text>
                        )}
                        {!radarExpandido && !presencaIncerta && !exibirPresenca && (
                            <AsyncState
                                title={consultaAtual?.falhou || erroCarga ? 'Presença indisponível' : 'Consultando sua presença'}
                                loading={!consultaAtual?.falhou && !erroCarga}
                                message="Confira o estado oficial antes de confirmar sua viagem."
                                actionLabel="Atualizar presença"
                                onRetry={refresh}
                            />
                        )}
                        {!radarExpandido && !presencaIncerta && exibirPresenca && <PresencaTurma
                            turmaId={turmaSelecionadaId}
                            key={turmaSelecionadaId ?? 'sem-turma'}
                            confirmacao={confirmacaoTurmaId===turmaSelecionadaId ? confirmacao : null}
                            enderecos={enderecos}
                            salvando={salvandoPresenca}
                            acaoViagemAtiva={statusViagem === 'ATIVA' && viagemAtivaRef.current !== null ? (
                                <AlteracaoViagemAtiva key={`alteracao:${turmaSelecionadaId}:${viagemAtivaRef.current}`}
                                    viagemId={viagemAtivaRef.current} enderecos={enderecos} />
                            ) : undefined}
                            bloqueio={statusViagem === 'INATIVA' ? undefined : statusViagem === 'ATIVA'
                                ? 'Viagem em andamento.'
                                : 'Aguardando confirmação de que não há viagem ativa.'}
                            onRegistrar={registrarPresenca}
                        />}
                        {!radarExpandido && statusViagem==='INATIVA' && turmaSelecionadaId && <HistoricoTurma key={user.id+':'+turmaSelecionadaId} turmaId={turmaSelecionadaId}/> }
                    </>
                ) : (
                    <View style={styles.emptyStateCard}>
                        <AsyncState status="empty" title="Aguardando vínculo com uma turma"
                            message="Você ainda não participa de uma turma ou seu pedido aguarda aprovação."
                            actionLabel="Inserir código de convite" onAction={() => router.push('/entrar-turma')} />
                    </View>
                )}
            </ScrollView>
        </View>
    );
}

const styles = themedStyles(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.colors.background },
    center: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    flexOne: {
        flex: 1,
    },
    scrollContent: {
        width: '100%', maxWidth: (theme.layout?.contentMaxWidth ?? 600), alignSelf: 'center',
        padding: 20,
        paddingBottom: 24,
        gap: 14,
    },
    bannerAlerta: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: theme.colors.surface,
        borderWidth: 1,
        borderColor: `${theme.colors.danger}40`,
        borderRadius: theme.borderRadius.lg,
        padding: theme.spacing.md,
        shadowColor: theme.colors.danger,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 4,
        elevation: 1,
    },
    alertaIconCircle: {
        backgroundColor: `${theme.colors.danger}15`,
        padding: theme.spacing.sm,
        borderRadius: 20,
        marginRight: theme.spacing.sm,
    },
    alertaTitulo: {
        fontSize: theme.typography.size.regular,
        fontWeight: theme.typography.weight.bold,
        color: theme.colors.danger,
        marginBottom: 2,
    },
    alertaTexto: {
        fontSize: theme.typography.size.small,
        color: theme.colors.text,
    },
    radarHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: theme.spacing.sm,
    },
    sectionTitle: {
        fontSize: theme.typography.size.large,
        fontWeight: theme.typography.weight.bold,
        color: theme.colors.text,
        letterSpacing: -0.3,
    },
    statusBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: theme.spacing.sm,
        paddingVertical: 4,
        borderRadius: theme.borderRadius.sm,
        borderWidth: 1,
    },
    badgeOnline: {
        backgroundColor: `${theme.colors.success}10`,
        borderColor: `${theme.colors.success}30`,
    },
    badgeOffline: {
        backgroundColor: `${theme.colors.textLight}10`,
        borderColor: `${theme.colors.textLight}30`,
    },
    statusDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
        marginRight: 6,
    },
    dotOnline: {
        backgroundColor: theme.colors.success,
    },
    dotOffline: {
        backgroundColor: theme.colors.textLight,
    },
    statusBadgeText: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    textOnline: {
        color: theme.colors.success,
    },
    textOffline: {
        color: theme.colors.textLight,
    },
    radarCard: {
        backgroundColor: theme.colors.surface,
        borderRadius: theme.borderRadius.lg,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: theme.colors.border,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.05,
        shadowRadius: 10,
        elevation: 2,
    },
    cadeadoBox: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: theme.spacing.lg,
        backgroundColor: theme.colors.background,
    },
    busIconContainer: {
        backgroundColor: theme.colors.surface,
        padding: theme.spacing.md,
        borderRadius: 30,
        marginBottom: theme.spacing.sm,
        borderWidth: 1,
        borderColor: theme.colors.border,
    },
    cadeadoTitulo: {
        fontSize: theme.typography.size.regular,
        fontWeight: theme.typography.weight.bold,
        color: theme.colors.text,
    },
    cadeadoSubtitulo: {
        fontSize: theme.typography.size.small,
        color: theme.colors.textLight,
        marginTop: 4,
        textAlign: 'center',
    },



    statusViagemCard: {
        backgroundColor: theme.colors.surface,
        padding: 14,
        borderRadius: theme.borderRadius.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        gap: 8,
    },
    statusViagemHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    statusViagemTitleBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.xs,
    },
    analyticsIconBox: {
        backgroundColor: `${theme.colors.primary}15`,
        padding: 6,
        borderRadius: theme.borderRadius.sm,
    },
    statusViagemTitle: {
        fontSize: theme.typography.size.regular,
        fontWeight: theme.typography.weight.bold,
        color: theme.colors.text,
    },
    emCursoBadge: {
        backgroundColor: `${theme.colors.success}15`,
        paddingHorizontal: theme.spacing.sm,
        paddingVertical: 4,
        borderRadius: theme.borderRadius.pill,
    },
    emCursoText: {
        fontSize: 11,
        fontWeight: '800',
        color: theme.colors.success,
        letterSpacing: 0.5,
    },
    filaBox: { gap: 4, paddingVertical: 4 },
    filaLabel: {
        fontSize: theme.typography.size.small,
        color: theme.colors.textLight,
        lineHeight: 18,
    },
    filaValue: {
        fontSize: 17,
        fontWeight: theme.typography.weight.bold,
        color: theme.colors.primary,
        letterSpacing: -0.5,
    },
    avisoBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: `${theme.colors.primary}10`,
        padding: theme.spacing.md,
        borderRadius: theme.borderRadius.md,
        borderWidth: 1,
        borderColor: `${theme.colors.primary}20`,
    },
    avisoIcon: {
        marginRight: theme.spacing.sm,
    },
    avisoText: {
        fontSize: theme.typography.size.small,
        color: theme.colors.text,
        flex: 1,
        lineHeight: 18,
    },
    colegasCard: {
        backgroundColor: theme.colors.surface,
        padding: theme.spacing.lg,
        borderRadius: theme.borderRadius.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 4,
        elevation: 2,
    },
    colegasTitle: {
        fontSize: theme.typography.size.regular,
        fontWeight: theme.typography.weight.bold,
        color: theme.colors.text,
        marginBottom: theme.spacing.md,
    },
    emptyStateCard: {
        marginTop: theme.spacing.xl,
        backgroundColor: theme.colors.surface,
        padding: theme.spacing.xl,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: theme.colors.border,
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.05,
        shadowRadius: 20,
        elevation: 3,
    },
    emptyIconCircle: {
        backgroundColor: `${theme.colors.primary}15`,
        padding: theme.spacing.lg,
        borderRadius: 40,
        marginBottom: theme.spacing.lg,
    },
    emptyTitle: {
        fontSize: 22,
        fontWeight: '800',
        color: theme.colors.text,
        textAlign: 'center',
        marginBottom: 8,
        letterSpacing: -0.5,
    },
    emptyText: {
        fontSize: theme.typography.size.regular,
        color: theme.colors.textLight,
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: theme.spacing.xl,
    },
    emptyButton: {
        height: 54,
        backgroundColor: theme.colors.primary,
        borderRadius: theme.borderRadius.md,
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        shadowColor: theme.colors.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.2,
        shadowRadius: 8,
        elevation: 4,
    },
    emptyButtonIcon: {
        marginRight: theme.spacing.xs,
    },
    emptyButtonText: {
        color: theme.colors.surface,
        fontWeight: '700',
        fontSize: 16,
        letterSpacing: 0.5,
    },
}));
