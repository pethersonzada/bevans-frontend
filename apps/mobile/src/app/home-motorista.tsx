import { OnboardingPermissoes } from '../components/OnboardingPermissoes';
import { LembretesHome } from '../components/LembretesHome';
import { registrarPartidaLembrete } from '../services/lembretesLocais';
import { getThemeMode } from '../styles/theme';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
    ActivityIndicator,
    AppState,
    Pressable,
    RefreshControl,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppModal as Modal } from '../components/AppModal';
import { AsyncState } from '../components/AsyncState';
import { HeaderMotorista } from '../components/motorista/HeaderMotorista';
import { PainelTurmaSelecionada } from '../components/motorista/PainelTurmaSelecionada';
import { errorMessage, apiAccountUid } from '../config/api';
import { useAppAlert } from '../contexts/AppAlertContext';
import { useAuth } from '../contexts/AuthContext';
import { useHomeRefresh } from '../hooks/useHomeRefresh';
import { useThemeRevision } from '../hooks/useThemeRevision';

import {
    fetchPassageirosTurma,
    fetchSolicitacoesTurma,
    fetchTurmasMotorista,
    removerPassageiroTurma,
    resumoPresencas,
    assinaturaPresencas,
    compararPresencas,
    acumularMudancasPresenca,
    diaOperacionalPresenca,
    type MudancaPresenca,
} from '../services/motoristaHome';

import {
    cancelarViagemConferida,
    encerrarViagemConferida,
    consultarEstadoViagem,
    iniciarViagem,
    type EstadoViagem,
} from '../services/viagens';

import { filterTurmas } from '../services/turmaSearch';
import { theme } from '../styles/theme';
import { themedStyles } from '../styles/themedStyles';

import type {
    PassageiroTurma as Aluno,
    Turma,
    SolicitacaoTurma as VinculoPendente,
} from '../types/turma';

type Filtro =
    | 'TODOS'
    | 'IDA'
    | 'VOLTA'
    | 'NAO_VOU'
    | 'PENDENTES';

type Sentido = 'IDA' | 'VOLTA';

const participa = (p: Aluno, sentido: Sentido) =>
    p.status === sentido || p.status === 'AMBOS';

const rotuloStatus = (s?: string) => {
    switch (s) {
        case 'AMBOS':
            return 'Ida e volta';
        case 'IDA':
            return 'Somente ida';
        case 'VOLTA':
            return 'Somente volta';
        case 'NAO_VOU':
            return 'Não vai';
        default:
            return 'Aguardando resposta';
    }
};

const nomeTurma = (t: Turma) =>
    t.nome?.trim() || t.destinoNome || 'Turma sem nome';

export default function HomeMotorista() {
    const darkMode = useThemeRevision() === 'dark';
    const Alert = useAppAlert();
    const insets = useSafeAreaInsets();
    const { user } = useAuth();
    const router = useRouter();

    const [loading, setLoading] = useState(true);
    const [erroCarga, setErroCarga] = useState<string | null>(null);

    const [permissionRevision,setPermissionRevision]=useState(0);
    const primeiraCarga = useRef(true);
    const turmaSelecionadaRef = useRef<Turma | null>(null);
    const conta = useRef({id:user.id,geracao:0,terminais:new Set<number>()});
    if(conta.current.id!==user.id) conta.current={id:user.id,geracao:conta.current.geracao+1,terminais:new Set<number>()};
    const listaRequest=useRef(0);

    const [turmas, setTurmas] = useState<Turma[]>([]);
    const [turmaSelecionada, setTurmaSelecionada] =
        useState<Turma | null>(null);

    const [passageiros, setPassageiros] = useState<Aluno[]>([]);
    const [consultaPresencas, setConsultaPresencas] = useState<{owner: typeof conta.current; turmaId: number; em: number;
        lista:Aluno[];mudancas:MudancaPresenca[]} | null>(null);
    const [mudancasAbertas,setMudancasAbertas]=useState(false);

    const [alunosPendentes, setAlunosPendentes] =
        useState<VinculoPendente[]>([]);

    const [carregandoPassageiros, setCarregandoPassageiros] =
        useState(false);

    const [erroPassageiros, setErroPassageiros] =
        useState<string | null>(null);

    const [carregandoPendentes, setCarregandoPendentes] =
        useState(false);

    const [erroPendentes, setErroPendentes] =
        useState<string | null>(null);

    const [estadoViagem, setEstadoViagem] =
        useState<EstadoViagem | null>(null);

    const viagemConfirmadaRef=useRef<{turmaId:number;viagemId:number}|null>(null);
    const [erroViagem, setErroViagem] =
        useState<string | null>(null);

    const passageirosRequest = useRef(0);
    const pendentesRequest = useRef(0);
    const viagemRequest = useRef(0);

    const [modalTurmas, setModalTurmas] = useState(false);
    const [pesquisa, setPesquisa] = useState('');

    const [modalPassageiros, setModalPassageiros] =
        useState(false);

    const [filtro, setFiltro] = useState<Filtro>('TODOS');
    const [buscaPassageiro, setBuscaPassageiro] = useState('');

    const [gerenciarPassageiros, setGerenciarPassageiros] =
        useState(false);

    const [gestaoAberta, setGestaoAberta] = useState(false);

    const inicioPendente = useRef(false);
    const inicioExecutando = useRef(false);

    const [iniciando, setIniciando] = useState(false);

    const emFoco = useRef(false);

    useFocusEffect(
        useCallback(() => {
            emFoco.current = true;

            const dismiss = () => {
                if (!inicioExecutando.current) {
                    inicioPendente.current = false;
                }
            };

            const subscription = AppState.addEventListener(
                'change',
                state => {
                    if (state !== 'active') dismiss();
                }
            );

            return () => {
                emFoco.current = false;
                dismiss();
                subscription.remove();
            };
        }, [])
    );

    const { refreshing, refresh } = useHomeRefresh(
        user?.id ?? null,
        carregarDadosSilencioso
    );

    async function carregarDadosSilencioso() {
        if (primeiraCarga.current) {
            setLoading(true);
        }

        const success = user?.id
            ? await buscarTurmas(String(user.id))
            : false;

        setLoading(false);
        primeiraCarga.current = false;

        return success;
    }

    function limparSelecao() {
        passageirosRequest.current++;
        pendentesRequest.current++;
        viagemRequest.current++;

        setPassageiros([]);
        setConsultaPresencas(null);
        setMudancasAbertas(false);
        setAlunosPendentes([]);
        viagemConfirmadaRef.current=null;
        setEstadoViagem(null);
        setErroViagem(null);
        setErroPassageiros(null);
        setErroPendentes(null);
        setCarregandoPassageiros(false);
        setCarregandoPendentes(false);
        setModalPassageiros(false);
        setGestaoAberta(false);
    }

    function invalidarTurma(id:number,owner:typeof conta.current) {
        if(conta.current!==owner || owner.terminais.has(id)) return;
        owner.terminais.add(id); ++listaRequest.current;
        setTurmas(lista=>lista.filter(t=>t.id!==id));
        if(turmaSelecionadaRef.current?.id===id){
            const execucao=viagemConfirmadaRef.current;
            if(execucao?.turmaId===id){const uid=apiAccountUid?.();void import('../services/navigationLocation').then(m=>m.pararPublicacaoNativa('VIAGEM',String(execucao.viagemId),uid)).catch(()=>{});}
            turmaSelecionadaRef.current=null;setTurmaSelecionada(null);limparSelecao();
            void AsyncStorage.removeItem(`@bevans:turma_selecionada:${owner.id}`).catch(()=>{});
            if(owner.id) void buscarTurmas(owner.id);
        }
    }

    async function buscarTurmas(
        motoristaId: string | number
    ) {
        const owner=conta.current,request=++listaRequest.current;
        const vigente=()=>conta.current===owner && String(owner.id)===String(motoristaId) && request===listaRequest.current;
        if(!vigente()) return false;
        setErroCarga(null);

        try {
            const resposta = await fetchTurmasMotorista(motoristaId);
            if(!vigente()) return false;
            const anterior=turmaSelecionadaRef.current?.id;
            if(anterior && !resposta.some(t=>t.id===anterior)) {invalidarTurma(anterior,owner);return false;}
            const data=resposta.filter(t=>!owner.terminais.has(t.id));

            setTurmas(data);

            if (!data.length) {
                turmaSelecionadaRef.current = null;
                setTurmaSelecionada(null);
                limparSelecao();

                return true;
            }

            const chave =
                `@bevans:turma_selecionada:${motoristaId}`;

            const salvo = await AsyncStorage.getItem(chave)
                .catch(() => null);
            if(!vigente()) return false;

            const preferido =
                turmaSelecionadaRef.current?.id ??
                (salvo ? Number(salvo) : null);

            const atual =
                data.find(t => Number(t.id) === preferido) ??
                data[0];

            if (turmaSelecionadaRef.current?.id !== atual.id) {
                limparSelecao();
            }

            turmaSelecionadaRef.current = atual;
            setTurmaSelecionada(atual);

            void AsyncStorage.setItem(
                chave,
                String(atual.id)
            ).catch(() => {});

            const resultados = await Promise.all([
                buscarDadosDaTurma(atual.id),
                checarAmnesia(atual.id),
            ]);

            return resultados.every(Boolean);
        } catch (error) {
            if(vigente()) setErroCarga(errorMessage(error));
            return false;
        }
    }

    async function buscarDadosDaTurma(turmaId: number) {
        const resultados = await Promise.all([
            buscarPassageirosPorTurma(turmaId),
            buscarAlunosPendentes(turmaId),
        ]);

        return resultados.every(Boolean);
    }

    async function buscarPassageirosPorTurma(turmaId: number) {
        const request = ++passageirosRequest.current;
        const owner=conta.current;

        const atual = () =>
            conta.current===owner && !owner.terminais.has(turmaId) && turmaSelecionadaRef.current?.id === turmaId &&
            request === passageirosRequest.current;

        setCarregandoPassageiros(true);
        setErroPassageiros(null);

        try {
            const dados = await fetchPassageirosTurma(turmaId);

            if (!atual()) return false;

            setPassageiros(dados);
            const em=Date.now();
            setConsultaPresencas(anterior=>{
                const comparavel=anterior?.owner===owner&&anterior.turmaId===turmaId&&
                    diaOperacionalPresenca(anterior.em)===diaOperacionalPresenca(em);
                const mudancas=comparavel?acumularMudancasPresenca(anterior.mudancas,compararPresencas(anterior.lista,dados)):[];
                return {owner,turmaId,em,lista:dados,mudancas};
            });

            return dados;
        } catch (e) {
            if (atual()) {
                if((e as {status?:number})?.status===404) invalidarTurma(turmaId,owner);
                else setErroPassageiros(errorMessage(e));
            }

            return false;
        } finally {
            if (atual()) {
                setCarregandoPassageiros(false);
            }
        }
    }

    async function buscarAlunosPendentes(turmaId: number) {
        const request = ++pendentesRequest.current;
        const owner=conta.current;

        const atual = () =>
            conta.current===owner && !owner.terminais.has(turmaId) && turmaSelecionadaRef.current?.id === turmaId &&
            request === pendentesRequest.current;

        setCarregandoPendentes(true);
        setErroPendentes(null);

        try {
            const dados = await fetchSolicitacoesTurma(turmaId);

            if (!atual()) return false;

            setAlunosPendentes(dados);

            return true;
        } catch (e) {
            if (atual()) {
                if((e as {status?:number})?.status===404) invalidarTurma(turmaId,owner);
                else setErroPendentes(errorMessage(e));
            }

            return false;
        } finally {
            if (atual()) {
                setCarregandoPendentes(false);
            }
        }
    }

    async function checarAmnesia(turmaId: number) {
        if (!user?.id || !turmaId) return false;

        const request = ++viagemRequest.current;
        const owner=conta.current;

        const atual = () =>
            conta.current===owner && !owner.terminais.has(turmaId) && turmaSelecionadaRef.current?.id === turmaId &&
            request === viagemRequest.current;

        try {
            const data = await consultarEstadoViagem(turmaId);

            if (!atual()) return false;

            viagemConfirmadaRef.current=data.status==='ATIVA'&&data.viagemId?{turmaId,viagemId:data.viagemId}:null;
            setEstadoViagem(data);
            setErroViagem(null);

            const chave = `@bevans:viagem_ativa_${user.id}`;

            void (
                data.status === 'ATIVA'
                    ? AsyncStorage.setItem(chave, 'true')
                    : AsyncStorage.removeItem(chave)
            ).catch(() => {});

            return true;
        } catch (e) {
            if (atual()) {
                if((e as {status?:number})?.status===404) invalidarTurma(turmaId,owner);
                else {setEstadoViagem(null);setErroViagem(errorMessage(e));}
            }

            return false;
        }
    }

    async function selecionarTurma(t: Turma) {
        if (inicioPendente.current || conta.current.terminais.has(t.id)) return;

        setModalTurmas(false);
        setPesquisa('');

        if (turmaSelecionadaRef.current?.id === t.id) return;

        limparSelecao();

        turmaSelecionadaRef.current = t;
        setTurmaSelecionada(t);

        if (user?.id) {
            void AsyncStorage.setItem(
                `@bevans:turma_selecionada:${user.id}`,
                String(t.id)
            ).catch(() => {});
        }

        await Promise.all([
            buscarDadosDaTurma(t.id),
            checarAmnesia(t.id),
        ]);
    }

    function removerAluno(
        alunoId: number,
        nomeAluno: string
    ) {
        if (!turmaSelecionada) return;

        const id = turmaSelecionada.id;

        Alert.alert(
            'Remover passageiro',
            `Deseja remover ${nomeAluno} desta turma?`,
            [
                {
                    text: 'Cancelar',
                    style: 'cancel',
                },
                {
                    text: 'Remover',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            if (
                                turmaSelecionadaRef.current?.id !== id
                            ) return;

                            await removerPassageiroTurma(
                                id,
                                alunoId
                            );

                            if (
                                turmaSelecionadaRef.current?.id === id
                            ) {
                                await buscarDadosDaTurma(id);
                            }
                        } catch (e) {
                            Alert.alert('Erro', errorMessage(e));
                        }
                    },
                },
            ]
        );
    }

    const viagemAtiva = estadoViagem?.status === 'ATIVA';

    const {total, ida, volta, ausentes, pendentes} = resumoPresencas(passageiros);
    const ultimaConsultaPresencas = consultaPresencas?.owner === conta.current &&
        consultaPresencas.turmaId === turmaSelecionada?.id ? consultaPresencas.em : null;

    const presencasDisponiveis =
        ultimaConsultaPresencas !== null &&
        !carregandoPassageiros &&
        !erroPassageiros &&
        !erroCarga;

    const mudancasPresencas = presencasDisponiveis ? consultaPresencas?.mudancas ?? [] : [];

    const todosResponderam =
        presencasDisponiveis && pendentes === 0;

    const inicioBloqueado =
        iniciando ||
        !estadoViagem ||
        viagemAtiva ||
        !todosResponderam;

    async function retomarViagem() {
        if (!turmaSelecionada || inicioPendente.current) {
            return;
        }

        const id = turmaSelecionada.id;

        inicioPendente.current = true;
        setIniciando(true);

        try {
            const atual = await consultarEstadoViagem(id);

            if (
                !emFoco.current ||
                turmaSelecionadaRef.current?.id !== id
            ) return;

            setEstadoViagem(atual);
            setErroViagem(null);

            if (atual.status === 'ATIVA') {
                router.push({
                    pathname: '/mapa',
                    params: {
                        turmaId: String(id),
                        sentido: atual.sentido?.toLowerCase(),
                    },
                });
            } else {
                Alert.alert(
                    'Viagem encerrada',
                    'Não existe mais uma viagem ativa nesta turma.'
                );
            }
        } catch (e) {
            Alert.alert(
                'Estado indisponível',
                errorMessage(e)
            );
        } finally {
            inicioPendente.current = false;
            setIniciando(false);
        }
    }

    function solicitarEncerramentoViagem() {
        const turma = turmaSelecionada;
        const viagemId = estadoViagem?.status === 'ATIVA' ? estadoViagem.viagemId : undefined;
        const owner = conta.current;
        if (!turma || !viagemId || !user?.id || inicioPendente.current ||
            viagemConfirmadaRef.current?.turmaId !== turma.id || viagemConfirmadaRef.current.viagemId !== viagemId) return;
        const vigente = () => emFoco.current && conta.current === owner &&
            turmaSelecionadaRef.current?.id === turma.id && !owner.terminais.has(turma.id);
        Alert.alert('Encerrar viagem ativa?',
            'O acompanhamento e o envio de localização serão interrompidos. O servidor pode bloquear o encerramento se houver passageiros embarcados.', [
                { text: 'Voltar', style: 'cancel' },
                { text: 'Encerrar viagem', style: 'destructive', onPress: async () => {
                    if (!vigente() || inicioPendente.current ||
                        viagemConfirmadaRef.current?.viagemId !== viagemId) return;
                    inicioPendente.current = true;
                    inicioExecutando.current = true;
                    setIniciando(true);
                    ++viagemRequest.current;
                    try {
                        await encerrarViagemConferida(turma.id, viagemId);
                        if (!vigente()) return;
                        const confirmado = await checarAmnesia(turma.id);
                        if (vigente() && confirmado && viagemConfirmadaRef.current?.viagemId !== viagemId)
                            Alert.alert('Viagem encerrada', 'O acompanhamento foi finalizado.');
                        else if (vigente()) Alert.alert('Estado indisponível', 'Atualize a viagem para confirmar o encerramento.');
                    } catch (error) {
                        if (vigente()) {
                            await checarAmnesia(turma.id);
                            if (vigente()) Alert.alert('Encerramento não confirmado', errorMessage(error));
                        }
                    } finally {
                        inicioExecutando.current = false;
                        inicioPendente.current = false;
                        setIniciando(false);
                    }
                } },
            ]);
    }

    function solicitarCancelamentoViagem() {
        const turma = turmaSelecionada;
        const viagemId = estadoViagem?.status === 'ATIVA' ? estadoViagem.viagemId : undefined;
        if (!turma || !viagemId || !user?.id || inicioPendente.current) return;
        const usuarioId = user.id;
        const vigente = () => emFoco.current && turmaSelecionadaRef.current?.id === turma.id;
        Alert.alert(
            'Cancelar viagem?',
            'O rastreamento será encerrado e a viagem ficará registrada como cancelada. Se houver passageiros embarcados, registre os desembarques reais antes de cancelar.',
            [
                { text: 'Voltar', style: 'cancel' },
                {
                    text: 'Cancelar viagem',
                    style: 'destructive',
                    onPress: async () => {
                        if (!vigente() || inicioPendente.current) return;
                        inicioPendente.current = true;
                        inicioExecutando.current = true;
                        setIniciando(true);
                        ++viagemRequest.current;
                        try {
                            const oficial = await cancelarViagemConferida(turma.id, viagemId);
                            if (turmaSelecionadaRef.current?.id === turma.id) {
                                ++viagemRequest.current;
                                setEstadoViagem(oficial);
                                setErroViagem(null);
                                await AsyncStorage.multiRemove([
                                    '@bevans:viagem_ativa',
                                    `@bevans:viagem_ativa_${usuarioId}`,
                                ]).catch(() => {});
                            }
                            if (vigente()) Alert.alert('Viagem cancelada', 'O rastreamento foi encerrado.');
                        } catch (e) {
                            if (vigente()) {
                                await checarAmnesia(turma.id);
                                const mensagem = errorMessage(e);
                                if (/passageiros na van|confirme desembarques/i.test(mensagem)) {
                                    Alert.alert('Ainda há passageiros na van',
                                        'Registre os desembarques reais dos passageiros embarcados. Depois volte aqui para cancelar a viagem.',
                                        [
                                            { text: 'Voltar', style: 'cancel' },
                                            { text: 'Ver desembarques', onPress: () => {
                                                if (vigente()) router.push({ pathname: '/controle-viagem', params: { tipo: 'VIAGEM', id: String(viagemId), turmaId: String(turma.id), finalidade: 'cancelar' } });
                                            } },
                                        ]);
                                } else Alert.alert('Cancelamento não confirmado', mensagem);
                            }
                        } finally {
                            inicioExecutando.current = false;
                            inicioPendente.current = false;
                            setIniciando(false);
                        }
                    },
                },
            ]
        );
    }

    async function iniciarRota(sentido: Sentido) {
        if (
            !user?.id ||
            !turmaSelecionada ||
            inicioPendente.current ||
            inicioBloqueado
        ) return;

        const id = turmaSelecionada.id, owner = conta.current;

        const vigente = () =>
            owner === conta.current &&
            emFoco.current &&
            (!AppState.currentState || AppState.currentState === 'active') &&
            turmaSelecionadaRef.current?.id === id;

        inicioPendente.current = true;

        const liberar = () => {
            inicioPendente.current = false;
            setIniciando(false);
        };

        try {
            const atual = await consultarEstadoViagem(id);

            if (!vigente()) {
                liberar();
                return;
            }

            setEstadoViagem(atual);

            if (atual.status === 'ATIVA') {
                liberar();

                Alert.alert(
                    'Viagem em andamento',
                    'Use Continuar viagem para voltar ao mapa.'
                );

                return;
            }

            const recentes = await buscarPassageirosPorTurma(id);
            if (!vigente() || !inicioPendente.current) { liberar(); return; }
            if (recentes === false) {
                liberar();
                Alert.alert('Presenças indisponíveis', 'Atualize as confirmações antes de iniciar a viagem.');
                return;
            }
            const resumoAtual = resumoPresencas(recentes);
            if (resumoAtual.pendentes > 0) {
                liberar();
                Alert.alert('Presenças alteradas', 'Existem passageiros sem resposta. Confira as confirmações atualizadas.');
                return;
            }
            const assinatura = assinaturaPresencas(recentes);

            Alert.alert(
                sentido === 'IDA'
                    ? 'Iniciar ida?'
                    : 'Iniciar volta?',
                `${nomeTurma(turmaSelecionada)}\n${
                    sentido === 'IDA' ? resumoAtual.ida : resumoAtual.volta
                } passageiro(s) confirmado(s).`,
                [
                    {
                        text: 'Cancelar',
                        style: 'cancel',
                        onPress: liberar,
                    },
                    {
                        text: 'Iniciar viagem',
                        onPress: async () => {
                            if (
                                !inicioPendente.current ||
                                inicioExecutando.current ||
                                !vigente()
                            ) {
                                if (!inicioExecutando.current) {
                                    liberar();
                                }

                                return;
                            }

                            inicioExecutando.current = true;
                            setIniciando(true);

                            try {
                                // O diálogo pode ficar aberto enquanto passageiros alteram a presença.
                                const conferidas = await buscarPassageirosPorTurma(id);
                                if (!vigente()) return;
                                if (conferidas === false) {
                                    Alert.alert('Presenças indisponíveis', 'Não foi possível conferir as confirmações. Nenhuma partida foi solicitada.');
                                    return;
                                }
                                if (assinaturaPresencas(conferidas) !== assinatura) {
                                    Alert.alert('Presenças alteradas', 'Confira a lista atualizada antes de iniciar novamente.');
                                    return;
                                }
                                const dataPartida=new Date();
                                await iniciarViagem(id, sentido);

                                const oficial =
                                    await consultarEstadoViagem(id);

                                if (oficial.status==='ATIVA'&&oficial.sentido===sentido) void registrarPartidaLembrete(String(user.id),id,sentido,dataPartida).catch(()=>{});
                                if (!vigente()) return;

                                setEstadoViagem(oficial);
                                setErroViagem(null);

                                if (oficial.status !== 'ATIVA') {
                                    throw new Error(
                                        'O servidor ainda não confirmou a partida.'
                                    );
                                }

                                void AsyncStorage.setItem(
                                    `@bevans:viagem_ativa_${user.id}`,
                                    'true'
                                ).catch(() => {});

                                router.push({
                                    pathname: '/mapa',
                                    params: {
                                        turmaId: String(id),
                                        sentido:
                                            oficial.sentido?.toLowerCase(),
                                    },
                                });
                            } catch (e) {
                                if (vigente()) {
                                    await checarAmnesia(id);

                                    Alert.alert(
                                        'Partida não confirmada',
                                        errorMessage(e)
                                    );
                                }
                            } finally {
                                inicioExecutando.current = false;
                                liberar();
                            }
                        },
                    },
                ],
                {
                    onDismiss: liberar,
                }
            );
        } catch (e) {
            liberar();

            if (vigente()) {
                Alert.alert(
                    'Estado indisponível',
                    errorMessage(e)
                );
            }
        }
    }

    function abrirPassageiros(
        f: Filtro,
        gerenciar = false
    ) {
        setGerenciarPassageiros(gerenciar);
        setBuscaPassageiro('');
        setFiltro(f);
        setModalPassageiros(true);
    }

    const normalizar = (valor: string) =>
        valor
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim()
            .toLowerCase();

    const listaFiltrada = passageiros
        .filter(
            p =>
                (
                    filtro === 'TODOS' ||
                    (
                        filtro === 'PENDENTES'
                            ? ![
                                  'IDA',
                                  'VOLTA',
                                  'AMBOS',
                                  'NAO_VOU',
                              ].includes(p.status || '')
                            : filtro === 'NAO_VOU'
                              ? p.status === 'NAO_VOU'
                              : participa(p, filtro)
                    )
                ) &&
                normalizar(p.nome || '').includes(
                    normalizar(buscaPassageiro)
                )
        )
        .sort((a, b) =>
            (a.nome || '').localeCompare(
                b.nome || '',
                'pt-BR'
            )
        );

    const grupos =
        filtro === 'TODOS'
            ? [
                  {
                      titulo: 'Vão viajar',
                      itens: listaFiltrada.filter(
                          p =>
                              participa(p, 'IDA') ||
                              participa(p, 'VOLTA')
                      ),
                  },
                  {
                      titulo: 'Sem resposta',
                      itens: listaFiltrada.filter(
                          p =>
                              ![
                                  'IDA',
                                  'VOLTA',
                                  'AMBOS',
                                  'NAO_VOU',
                              ].includes(p.status || '')
                      ),
                  },
                  {
                      titulo: 'Não vão',
                      itens: listaFiltrada.filter(
                          p => p.status === 'NAO_VOU'
                      ),
                  },
              ]
            : [
                  {
                      titulo: '',
                      itens: listaFiltrada,
                  },
              ];

    if (loading) {
        return (
            <View style={styles.center}>
                <AsyncState
                    loading
                    title="Carregando suas turmas..."
                />
            </View>
        );
    }

    if (erroCarga && !turmas.length) {
        return (
            <View style={styles.center}>
                <AsyncState
                    message={erroCarga}
                    onRetry={refresh}
                />
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <StatusBar
                barStyle={
                    darkMode
                        ? 'light-content'
                        : 'dark-content'
                }
                backgroundColor="transparent"
                translucent
            />

            <HeaderMotorista nomeMotorista={user.nome} />

            <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={[styles.content, { paddingHorizontal: Math.max(insets.left, insets.right, 20) }]}
                showsVerticalScrollIndicator={false}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={refresh}
                        tintColor={theme.colors.primary}
                        colors={[theme.colors.primary]}
                    />
                }
            >
                {user.id && <OnboardingPermissoes key={user.id} owner={user.id} motorista onPermissionChange={()=>setPermissionRevision(r=>r+1)}/>}
                {erroCarga && (
                    <AsyncState
                        message={erroCarga}
                        onRetry={refresh}
                    />
                )}

                {!turmaSelecionada ? (
                    <View style={styles.card}>
                        <AsyncState
                            status="empty"
                            title="Nenhuma turma cadastrada"
                            message="Crie sua primeira turma para organizar as viagens."
                            actionLabel="Criar turma"
                            onAction={() =>
                                router.push('/cadastro-turma')
                            }
                        />
                    </View>
                ) : (
                    <>
                        <View style={styles.turmaBar}>
                            <Pressable accessibilityRole="button" accessibilityLabel={`Trocar turma, atual ${nomeTurma(turmaSelecionada)}`} disabled={iniciando} onPress={() => {setPesquisa('');setModalTurmas(true);}} style={styles.turmaCompacta}>
                                <View style={styles.flex}>
                                    <Text style={styles.turmaNomeAtual} numberOfLines={1}>{nomeTurma(turmaSelecionada)}</Text>
                                    <Text style={styles.turmaTurno}>{turmaSelecionada.turno || 'Turno geral'} · Trocar turma</Text>
                                </View>
                                <Ionicons name="chevron-down" size={19} color={theme.colors.primary}/>
                            </Pressable>
                            <Pressable accessibilityRole="button" accessibilityLabel="Configurações da turma" disabled={iniciando}
                                onPress={() => router.push({ pathname: '/configuracoes-turma', params: { turmaId: String(turmaSelecionada.id) } })}
                                style={styles.iconButton}>
                                <Ionicons name="settings-outline" size={22} color={theme.colors.primary}/>
                            </Pressable>
                            <Pressable accessibilityRole="button" accessibilityLabel="Criar turma" disabled={iniciando} onPress={() => router.push('/cadastro-turma')} style={styles.iconButton}>
                                <Ionicons name="add" size={23} color={theme.colors.primary}/>
                            </Pressable>
                        </View>

                        <View style={styles.dayHeading}>
                            <Text
                                accessibilityRole="header"
                                style={styles.dayTitle}
                            >
                                Viagens de hoje
                            </Text>

                            {presencasDisponiveis &&
                                pendentes === 0 && (
                                    <View style={styles.readyMark}>
                                        <Ionicons
                                            name="checkmark-circle"
                                            size={16}
                                            color={theme.colors.success}
                                        />

                                        <Text style={styles.readyText}>
                                            Todos responderam
                                        </Text>
                                    </View>
                                )}
                        </View>

                        {viagemAtiva && (
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Continuar viagem"
                                disabled={iniciando}
                                onPress={retomarViagem}
                                style={[
                                    styles.continuar,
                                    iniciando && styles.disabled,
                                ]}
                            >
                                <Ionicons
                                    name="navigate-outline"
                                    size={28}
                                    color={theme.colors.surface}
                                />

                                <View style={styles.flex}>
                                    <Text style={styles.primaryTitle}>
                                        Continuar viagem
                                    </Text>

                                    <Text style={styles.primaryDetail}>
                                        {estadoViagem?.sentido ===
                                        'VOLTA'
                                            ? 'Volta'
                                            : estadoViagem?.sentido ===
                                                'IDA'
                                              ? 'Ida'
                                              : 'Rota'}{' '}
                                        em andamento
                                    </Text>
                                </View>

                                <Ionicons
                                    name="arrow-forward"
                                    size={22}
                                    color={theme.colors.surface}
                                />
                            </Pressable>
                        )}

                        {erroViagem && (
                            <AsyncState
                                message={erroViagem}
                                onRetry={() =>
                                    checarAmnesia(
                                        turmaSelecionada.id
                                    )
                                }
                            />
                        )}

                        {!estadoViagem && !erroViagem && (
                            <Text style={styles.muted}>
                                Consultando estado da viagem...
                            </Text>
                        )}

                        {ultimaConsultaPresencas !== null && (
                            <Text style={styles.muted} accessibilityLiveRegion="polite">
                                {presencasDisponiveis ? 'Presenças consultadas' : 'Última consulta de presenças'}: {new Date(ultimaConsultaPresencas).toLocaleString('pt-BR', {day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'})}
                                {!presencasDisponiveis ? ' · Atualização necessária' : ''}
                            </Text>
                        )}

                        {mudancasPresencas.length>0 && <View style={{gap:8}}>
                            <Pressable accessibilityRole="button" accessibilityState={{expanded:mudancasAbertas}}
                                onPress={()=>setMudancasAbertas(v=>!v)} style={styles.menuRow}>
                                <Ionicons name="refresh-circle-outline" size={23} color={theme.colors.primary}/>
                                <Text style={[styles.menuTitle,styles.flex]}>{mudancasPresencas.length} {mudancasPresencas.length===1?'passageiro com alteração':'passageiros com alterações'}</Text>
                                <Ionicons name={mudancasAbertas?'chevron-up':'chevron-down'} size={19} color={theme.colors.textLight}/>
                            </Pressable>
                            {mudancasAbertas && <>
                                <Text style={styles.muted}>Alterações detectadas entre consultas desta sessão.</Text>
                                {mudancasPresencas.map(m=><View key={m.id} style={{paddingVertical:8,gap:3}}>
                                    <Text style={styles.menuTitle}>{m.nome}</Text>
                                    <Text style={styles.muted}>{m.tipo==='entrou'?'Novo passageiro aprovado':m.tipo==='saiu'?'Não consta mais na lista':
                                        (m.antes!==m.depois?rotuloStatus(m.antes??undefined)+' → '+rotuloStatus(m.depois??undefined):'Endereço alterado')+
                                        (m.idaAlterada?' · Ponto de ida alterado':'')+(m.voltaAlterada?' · Ponto de volta alterado':'')}</Text>
                                </View>)}
                                <Pressable accessibilityRole="button" onPress={()=>{
                                    setConsultaPresencas(atual=>atual?.owner===conta.current&&atual.turmaId===turmaSelecionada.id?{...atual,mudancas:[]}:atual);
                                    setMudancasAbertas(false);
                                }} style={styles.menuRow}>
                                    <Ionicons name="checkmark-done" size={23} color={theme.colors.primary}/>
                                    <Text style={styles.menuTitle}>Marcar alterações como conferidas</Text>
                                </Pressable>
                            </>}
                        </View>}

                        <View style={styles.tripList}>
                            {(['IDA', 'VOLTA'] as const).map(
                                sentido => {
                                    const ehIda = sentido === 'IDA';
                                    const count = ehIda ? ida : volta;
                                    const nome = ehIda ? 'Ida' : 'Volta';

                                    return (
                                        <View
                                            key={sentido}
                                            style={styles.tripTile}
                                        >
                                            <View style={styles.tripTop}>
                                                <View style={styles.tripIcon}>
                                                    <Ionicons
                                                        name={
                                                            ehIda
                                                                ? 'school-outline'
                                                                : 'home-outline'
                                                        }
                                                        size={22}
                                                        color={
                                                            theme.colors.primary
                                                        }
                                                    />
                                                </View>

                                                <Text
                                                    style={styles.tripTitle}
                                                >
                                                    {nome}
                                                </Text>
                                            </View>

                                            <Text
                                                style={
                                                    styles.tripDestination
                                                }
                                            >
                                                {ehIda
                                                    ? 'Para a faculdade'
                                                    : 'Para casa'}
                                            </Text>

                                            <Pressable
                                                accessibilityRole="button"
                                                accessibilityLabel={`Ver passageiros da ${nome.toLowerCase()}, ${
                                                    presencasDisponiveis
                                                        ? count
                                                        : 'quantidade indisponível'
                                                }`}
                                                onPress={() =>
                                                    abrirPassageiros(sentido)
                                                }
                                                style={styles.tripInfo}
                                            >
                                                <Text
                                                    style={styles.tripNumber}
                                                    adjustsFontSizeToFit
                                                    numberOfLines={1}
                                                >
                                                    {presencasDisponiveis
                                                        ? count
                                                        : '—'}
                                                </Text>

                                                <View style={styles.tripCount}>
                                                    <Text
                                                        style={
                                                            styles.countText
                                                        }
                                                    >
                                                        {presencasDisponiveis &&
                                                        count === 1
                                                            ? 'Passageiro'
                                                            : 'Passageiros'}
                                                    </Text>

                                                    <Ionicons
                                                        name="chevron-forward"
                                                        size={14}
                                                        color={
                                                            theme.colors.primary
                                                        }
                                                    />
                                                </View>
                                            </Pressable>

                                            {!viagemAtiva && (
                                                <Pressable
                                                    accessibilityRole="button"
                                                    accessibilityLabel={`Iniciar ${nome.toLowerCase()}`}
                                                    accessibilityState={{
                                                        disabled:
                                                            inicioBloqueado,
                                                    }}
                                                    disabled={inicioBloqueado}
                                                    onPress={() =>
                                                        iniciarRota(sentido)
                                                    }
                                                    style={[
                                                        styles.startButton,
                                                        inicioBloqueado &&
                                                            styles.disabled,
                                                    ]}
                                                >
                                                    <Text
                                                        style={styles.startText}
                                                    >
                                                        Iniciar{' '}
                                                        {nome.toLowerCase()}
                                                    </Text>

                                                    <Ionicons
                                                        name="arrow-forward"
                                                        size={16}
                                                        color={
                                                            getThemeMode() === 'dark' ? theme.colors.text : theme.colors.surface
                                                        }
                                                    />
                                                </Pressable>
                                            )}
                                        </View>
                                    );
                                }
                            )}
                        </View>

                        {iniciando && (
                            <ActivityIndicator
                                accessibilityLabel="Confirmando viagem"
                                color={theme.colors.primary}
                            />
                        )}

                        {erroPassageiros && (
                            <AsyncState
                                message={erroPassageiros}
                                onRetry={() =>
                                    buscarPassageirosPorTurma(
                                        turmaSelecionada.id
                                    )
                                }
                            />
                        )}

                        {presencasDisponiveis ? (
                            <View style={styles.responseRow}>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`Ver ${ausentes} passageiros que não vão`}
                                    onPress={() =>
                                        abrirPassageiros('NAO_VOU')
                                    }
                                    style={styles.responseLink}
                                >
                                    <Text style={styles.responseText}>
                                        {ausentes} não vão
                                    </Text>

                                    <Ionicons
                                        name="chevron-forward"
                                        size={14}
                                        color={theme.colors.textLight}
                                    />
                                </Pressable>

                                <View style={styles.responseDivider} />

                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`Ver ${pendentes} passageiros sem resposta`}
                                    onPress={() =>
                                        abrirPassageiros('PENDENTES')
                                    }
                                    style={styles.responseLink}
                                >
                                    <Text
                                        style={[
                                            styles.responseText,
                                            pendentes > 0 && {
                                                color: theme.colors.danger,
                                            },
                                        ]}
                                    >
                                        {pendentes} sem resposta
                                    </Text>

                                    <Ionicons
                                        name="chevron-forward"
                                        size={14}
                                        color={theme.colors.textLight}
                                    />
                                </Pressable>
                            </View>
                        ) : (
                            <Text style={styles.muted}>
                                {carregandoPassageiros
                                    ? 'Atualizando passageiros...'
                                    : 'Confirmações indisponíveis'}
                            </Text>
                        )}

                        {!viagemAtiva &&
                            presencasDisponiveis &&
                            !todosResponderam && (
                                <Text style={styles.notice}>
                                    Aguarde as confirmações para iniciar.
                                </Text>
                            )}

                        <View style={styles.flatMenu}>
                            {viagemAtiva && (
                                <>
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel="Cancelar viagem"
                                        disabled={iniciando}
                                        onPress={solicitarCancelamentoViagem}
                                        style={[styles.menuRow, iniciando && styles.disabled]}
                                    >
                                        <Ionicons name="close-circle-outline" size={24} color={theme.colors.danger} />
                                        <Text style={[styles.menuTitle, styles.flex, { color: theme.colors.danger }]}>Cancelar viagem</Text>
                                        <Ionicons name="chevron-forward" size={19} color={theme.colors.textLight} />
                                    </Pressable>
                                    <View style={styles.divider} />
                                    <Pressable accessibilityRole="button" accessibilityLabel="Encerrar viagem ativa"
                                        accessibilityHint="Finaliza a viagem confirmada pelo servidor sem cancelar o histórico"
                                        accessibilityState={{ disabled: iniciando, busy: iniciando }}
                                        disabled={iniciando} onPress={solicitarEncerramentoViagem}
                                        style={[styles.menuRow, iniciando && styles.disabled]}>
                                        <Ionicons name="checkmark-circle-outline" size={24} color={theme.colors.primary} />
                                        <Text style={[styles.menuTitle, styles.flex]}>Encerrar viagem ativa</Text>
                                        <Ionicons name="chevron-forward" size={19} color={theme.colors.textLight} />
                                    </Pressable>
                                    <View style={styles.divider} />
                                </>
                            )}
                            <Pressable
                                accessibilityRole="button"
                                accessibilityState={{
                                    expanded: gestaoAberta,
                                }}
                                onPress={() =>
                                    setGestaoAberta(v => !v)
                                }
                                style={styles.menuRow}
                            >
                                <Ionicons
                                    name="settings-outline"
                                    size={24}
                                    color={theme.colors.primary}
                                />

                                <Text
                                    style={[
                                        styles.menuTitle,
                                        styles.flex,
                                    ]}
                                >
                                    Mais opções da turma
                                </Text>

                                <Ionicons
                                    name={
                                        gestaoAberta
                                            ? 'chevron-up'
                                            : 'chevron-down'
                                    }
                                    size={19}
                                    color={theme.colors.textLight}
                                />
                            </Pressable>
                        </View>

                        {user.id && <View style={{ display: 'none' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                            <LembretesHome key={`${user.id}:${turmaSelecionada.id}`} owner={user.id}
                                turma={turmaSelecionada.id} turno={turmaSelecionada.turno} perfil="motorista"
                                concluidos={estadoViagem?.status === 'ATIVA' && (estadoViagem.sentido === 'IDA' || estadoViagem.sentido === 'VOLTA') ? [estadoViagem.sentido] : []}
                                ready={!!estadoViagem} permissionRevision={permissionRevision} />
                        </View>}
                        {gestaoAberta && (
                            <>
                        <Pressable accessibilityRole="button" style={styles.menuRow} onPress={()=>router.push({pathname:'/historico-motorista',params:{turmaId:String(turmaSelecionada.id)}})}>
                            <Ionicons name="time-outline" size={22} color={theme.colors.primary}/><Text style={[styles.menuTitle,styles.flex]}>Histórico de viagens</Text><Ionicons name="chevron-forward" size={18} color={theme.colors.textLight}/>
                        </Pressable>


                        <PainelTurmaSelecionada
                            turma={turmaSelecionada}
                            onAtualizarTurma={t => {
                                if (
                                    turmaSelecionadaRef.current?.id !==
                                    t.id
                                ) return;

                                turmaSelecionadaRef.current = t;
                                setTurmaSelecionada(t);

                                setTurmas(lista =>
                                    lista.map(item =>
                                        item.id === t.id
                                            ? t
                                            : item
                                    )
                                );
                            }}
                        />
                                <View style={styles.flatMenu}>
                            <Pressable
                                accessibilityRole="button"
                                onPress={() =>
                                    abrirPassageiros('TODOS', true)
                                }
                                style={styles.menuRow}
                            >
                                <Ionicons
                                    name="people-outline"
                                    size={24}
                                    color={theme.colors.primary}
                                />

                                <Text
                                    style={[
                                        styles.menuTitle,
                                        styles.flex,
                                    ]}
                                >
                                    Passageiros
                                </Text>

                                <Text style={styles.muted}>
                                    {presencasDisponiveis
                                        ? total
                                        : '—'}
                                </Text>

                                <Ionicons
                                    name="chevron-forward"
                                    size={19}
                                    color={theme.colors.textLight}
                                />
                            </Pressable>

                            <View style={styles.divider} />

                            <Pressable
                                accessibilityRole="button"
                                onPress={() =>
                                    router.push({
                                        pathname: '/notificacoes',
                                        params: {
                                            aba: 'pedidos',
                                        },
                                    })
                                }
                                style={styles.menuRow}
                            >
                                <Ionicons
                                    name="person-add-outline"
                                    size={24}
                                    color={theme.colors.primary}
                                />

                                <Text
                                    style={[
                                        styles.menuTitle,
                                        styles.flex,
                                    ]}
                                >
                                    Solicitações da turma
                                </Text>

                                <Text style={styles.muted}>
                                    {carregandoPendentes ||
                                    erroPendentes
                                        ? '—'
                                        : alunosPendentes.length}
                                </Text>

                                <Ionicons
                                    name="chevron-forward"
                                    size={19}
                                    color={theme.colors.textLight}
                                />
                            </Pressable>

                            <View style={styles.divider} />

                                </View>
                                <View style={styles.card}>
                                    <Pressable
                                        accessibilityRole="button"
                                        onPress={() =>
                                            router.push({
                                                pathname:
                                                    '/configuracoes-turma',
                                                params: {
                                                    turmaId: String(
                                                        turmaSelecionada.id
                                                    ),
                                                },
                                            })
                                        }
                                        style={styles.menuRow}
                                    >
                                        <Ionicons
                                            name="settings-outline"
                                            size={24}
                                            color={theme.colors.primary}
                                        />

                                        <Text
                                            style={[
                                                styles.menuTitle,
                                                styles.flex,
                                            ]}
                                        >
                                            Configurações da turma
                                        </Text>

                                        <Ionicons
                                            name="chevron-forward"
                                            size={20}
                                            color={
                                                theme.colors.textLight
                                            }
                                        />
                                    </Pressable>

                                </View>
                            </>
                        )}

                    </>
                )}
            </ScrollView>

            <Modal
                visible={modalTurmas}
                animationType="fade"
                transparent
                onRequestClose={() =>
                    setModalTurmas(false)
                }
            >
                <View style={[styles.overlay, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
                    <Pressable
                        style={styles.backdrop}
                        onPress={() => setModalTurmas(false)}
                    />

                    <View style={styles.sheet}>
                        <View style={styles.line}>
                            <Text
                                style={[
                                    styles.title,
                                    styles.flex,
                                ]}
                            >
                                Trocar turma
                            </Text>

                            <Pressable
                                accessibilityLabel="Fechar turmas"
                                accessibilityRole="button"
                                style={styles.iconButton}
                                onPress={() =>
                                    setModalTurmas(false)
                                }
                            >
                                <Ionicons
                                    name="close"
                                    size={24}
                                    color={theme.colors.text}
                                />
                            </Pressable>
                        </View>

                        {turmas.length > 1 && (
                            <TextInput
                                value={pesquisa}
                                onChangeText={setPesquisa}
                                placeholder="Pesquisar turma"
                                placeholderTextColor={
                                    theme.colors.textLight
                                }
                                accessibilityLabel="Pesquisar turma"
                                style={styles.search}
                            />
                        )}

                        <ScrollView
                            keyboardShouldPersistTaps="handled"
                        >
                            {filterTurmas(turmas, pesquisa).map(
                                t => (
                                    <Pressable
                                        key={t.id}
                                        accessibilityRole="button"
                                        accessibilityState={{
                                            selected:
                                                t.id ===
                                                turmaSelecionada?.id,
                                        }}
                                        style={[
                                            styles.turmaOpcao,
                                            t.id === turmaSelecionada?.id &&
                                                styles.turmaOpcaoAtiva
                                        ]}
                                        onPress={() =>
                                            selecionarTurma(t)
                                        }
                                    >
                                        <View style={styles.flex}>
                                            <Text
                                                style={styles.menuTitle}
                                            >
                                                {nomeTurma(t)}
                                            </Text>

                                            <Text style={styles.muted}>
                                                {t.turno ||
                                                    'Turno geral'}
                                            </Text>
                                        </View>

                                        <Ionicons
                                            name={
                                                t.id ===
                                                turmaSelecionada?.id
                                                    ? 'checkmark-circle'
                                                    : 'chevron-forward'
                                            }
                                            size={24}
                                            color={theme.colors.primary}
                                        />
                                    </Pressable>
                                )
                            )}

                            {!filterTurmas(turmas, pesquisa)
                                .length && (
                                <Text style={styles.muted}>
                                    Nenhuma turma encontrada.
                                </Text>
                            )}
                        </ScrollView>


                    </View>
                </View>
            </Modal>

            <Modal
                visible={modalPassageiros}
                animationType="fade"
                transparent
                onRequestClose={() =>
                    setModalPassageiros(false)
                }
            >
                <View style={[styles.overlay, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
                    <Pressable
                        style={styles.backdrop}
                        onPress={() =>
                            setModalPassageiros(false)
                        }
                    />

                    <View
                        style={[
                            styles.sheet,
                            styles.passengerSheet,
                            {
                                paddingBottom: Math.max(insets.bottom, 8),
                                paddingLeft: Math.max(insets.left, 12),
                                paddingRight: Math.max(insets.right, 12),
                            },
                        ]}
                    >
                        <View style={styles.handle} />

                        <View style={styles.line}>
                            <View style={styles.flex}>
                                <Text style={styles.title}>
                                    {gerenciarPassageiros
                                        ? 'Gerenciar passageiros'
                                        : 'Passageiros'}
                                </Text>

                                <Text style={styles.muted}>
                                    {turmaSelecionada
                                        ? nomeTurma(turmaSelecionada)
                                        : ''}
                                </Text>
                            </View>

                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Fechar passageiros"
                                onPress={() =>
                                    setModalPassageiros(false)
                                }
                                style={styles.iconButton}
                            >
                                <Ionicons
                                    name="close"
                                    size={24}
                                    color={theme.colors.text}
                                />
                            </Pressable>
                        </View>

                        <View style={styles.searchRow}>
                            <Ionicons
                                name="search-outline"
                                size={21}
                                color={theme.colors.textLight}
                            />

                            <TextInput
                                value={buscaPassageiro}
                                onChangeText={setBuscaPassageiro}
                                placeholder="Buscar passageiro"
                                placeholderTextColor={
                                    theme.colors.textLight
                                }
                                accessibilityLabel="Buscar passageiro"
                                style={styles.searchInput}
                                autoCorrect={false}
                            />

                            {!!buscaPassageiro && (
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel="Limpar busca"
                                    onPress={() =>
                                        setBuscaPassageiro('')
                                    }
                                    style={styles.iconButton}
                                >
                                    <Ionicons
                                        name="close-circle"
                                        size={19}
                                        color={theme.colors.textLight}
                                    />
                                </Pressable>
                            )}
                        </View>

                        <View>
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={
                                    styles.filters
                                }
                                keyboardShouldPersistTaps="handled"
                            >
                                {(
                                    [
                                        {
                                            value: 'TODOS',
                                            label: 'Todos',
                                            count: total,
                                        },
                                        {
                                            value: 'IDA',
                                            label: 'Ida',
                                            count: ida,
                                        },
                                        {
                                            value: 'VOLTA',
                                            label: 'Volta',
                                            count: volta,
                                        },
                                        {
                                            value: 'NAO_VOU',
                                            label: 'Não vão',
                                            count: ausentes,
                                        },
                                        {
                                            value: 'PENDENTES',
                                            label: 'Pendentes',
                                            count: pendentes,
                                        },
                                    ] as {
                                        value: Filtro;
                                        label: string;
                                        count: number;
                                    }[]
                                ).map(f => (
                                    <Pressable
                                        key={f.value}
                                        accessibilityRole="button"
                                        accessibilityState={{
                                            selected:
                                                filtro === f.value,
                                        }}
                                        onPress={() =>
                                            setFiltro(f.value)
                                        }
                                        style={[
                                            styles.filter,
                                            filtro === f.value &&
                                                styles.filterSelected,
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.filterText,
                                                filtro === f.value && {
                                                    color:
                                                        theme.colors.surface,
                                                },
                                            ]}
                                        >
                                            {f.label}

                                            {presencasDisponiveis
                                                ? ` ${f.count}`
                                                : ''}
                                        </Text>
                                    </Pressable>
                                ))}
                            </ScrollView>
                        </View>

                        {carregandoPassageiros && (
                            <AsyncState
                                loading
                                title="Carregando passageiros..."
                            />
                        )}

                        {!carregandoPassageiros &&
                            erroPassageiros && (
                                <AsyncState
                                    message={erroPassageiros}
                                    onRetry={() =>
                                        turmaSelecionada
                                            ? buscarPassageirosPorTurma(
                                                  turmaSelecionada.id
                                              )
                                            : Promise.resolve(false)
                                    }
                                />
                            )}

                        {!carregandoPassageiros &&
                            !erroPassageiros && (
                                <ScrollView
                                    style={styles.passengerScroll}
                                    keyboardShouldPersistTaps="handled"
                                    showsVerticalScrollIndicator={false}
                                >
                                    {!listaFiltrada.length && (
                                        <AsyncState
                                            status="empty"
                                            title="Nenhum passageiro encontrado"
                                        />
                                    )}

                                    {grupos
                                        .filter(
                                            g => g.itens.length > 0
                                        )
                                        .map(g => (
                                            <View
                                                key={g.titulo || filtro}
                                            >
                                                {!!g.titulo && (
                                                    <Text
                                                        style={
                                                            styles.groupTitle
                                                        }
                                                    >
                                                        {g.titulo} ·{' '}
                                                        {g.itens.length}
                                                    </Text>
                                                )}

                                                {g.itens.map(p => (
                                                    <View
                                                        key={p.id}
                                                        style={
                                                            styles.passengerRow
                                                        }
                                                    >
                                                        <View
                                                            style={
                                                                styles.avatar
                                                            }
                                                        >
                                                            <Text
                                                                style={
                                                                    styles.initial
                                                                }
                                                            >
                                                                {p.nome
                                                                    ?.trim()
                                                                    .charAt(0)
                                                                    .toUpperCase() ||
                                                                    'P'}
                                                            </Text>
                                                        </View>

                                                        <View
                                                            style={
                                                                styles.flex
                                                            }
                                                        >
                                                            <Text
                                                                style={
                                                                    styles.menuTitle
                                                                }
                                                            >
                                                                {p.nome ||
                                                                    'Passageiro'}
                                                            </Text>

                                                            <Text
                                                                style={[
                                                                    styles.muted,
                                                                    {
                                                                        color:
                                                                            participa(
                                                                                p,
                                                                                'IDA'
                                                                            ) ||
                                                                            participa(
                                                                                p,
                                                                                'VOLTA'
                                                                            )
                                                                                ? theme.colors.success
                                                                                : theme.colors.textLight,
                                                                    },
                                                                ]}
                                                            >
                                                                {rotuloStatus(
                                                                    p.status
                                                                )}
                                                            </Text>
                                                        </View>

                                                        {gerenciarPassageiros && (
                                                            <Pressable
                                                                accessibilityRole="button"
                                                                accessibilityLabel={`Remover ${p.nome}`}
                                                                onPress={() =>
                                                                    removerAluno(
                                                                        p.id,
                                                                        p.nome
                                                                    )
                                                                }
                                                                style={
                                                                    styles.iconButton
                                                                }
                                                            >
                                                                <Ionicons
                                                                    name="trash-outline"
                                                                    size={20}
                                                                    color={
                                                                        theme.colors.danger
                                                                    }
                                                                />
                                                            </Pressable>
                                                        )}
                                                    </View>
                                                ))}
                                            </View>
                                        ))}
                                </ScrollView>
                            )}
                    </View>
                </View>
            </Modal>
        </View>
    );
}

const styles = themedStyles(() =>
    StyleSheet.create({
        container: {
            flex: 1,
            backgroundColor: theme.colors.background,
        },

        center: {
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: theme.colors.background,
        },

        content: {
            padding: 16,
            paddingBottom: 24,
            gap: 10,
            width: '100%', maxWidth: (theme.layout?.contentMaxWidth ?? 600), alignSelf: 'center',
        },

        flex: {
            flex: 1,
            minWidth: 0,
            gap: 4,
        },

        card: {
            backgroundColor: theme.colors.surface,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: 18,
            padding: 16,
            gap: 12,
        },

        turmaNome: {
            fontSize: 17,
            fontWeight: '700',
            color: theme.colors.text,
        },

        iconButton: {
            minWidth: 48,
            minHeight: 48,
            justifyContent: 'center',
            alignItems: 'center',
        },

        line: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
        },

        title: {
            fontSize: 20,
            fontWeight: '700',
            color: theme.colors.text,
        },

        muted: {
            color: theme.colors.textLight,
            fontSize: 14,
            lineHeight: 19,
        },

        notice: {
            color: theme.colors.danger,
            fontSize: 14,
            lineHeight: 20,
        },

        continuar: {
            backgroundColor: theme.colors.primary,
            minHeight: 80,
            padding: 16,
            borderRadius: 16,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
        },

        primaryTitle: {
            color: theme.colors.surface,
            fontSize: 18,
            fontWeight: '700',
        },

        primaryDetail: {
            color: theme.colors.surface,
            fontSize: 14,
            lineHeight: 19,
        },

        secondaryButton: {
            minHeight: 72,
            borderWidth: 1.5,
            borderColor: theme.colors.primary,
            borderRadius: 14,
            padding: 14,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
        },

        secondaryTitle: {
            color: theme.colors.primary,
            fontSize: 18,
            fontWeight: '700',
        },

        disabled: {
            opacity: 0.45,
        },

        menuRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minHeight: 64,
            paddingVertical: 6,
        },

        menuTitle: {
            fontSize: 16,
            color: theme.colors.text,
            fontWeight: '700',
        },

        divider: {
            height: StyleSheet.hairlineWidth,
            backgroundColor: theme.colors.border,
        },

        overlay: {
            flex: 1,
            justifyContent: 'flex-end',
            backgroundColor: 'rgba(0,0,0,0.48)',
        },

        backdrop: {
            flex: 1,
        },

        sheet: {
            maxHeight: '96%',
            width: '100%', maxWidth: 800, alignSelf: 'center',
            padding: 12,
            paddingBottom: 28,
            gap: 14,
            backgroundColor: theme.colors.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
        },

        search: {
            minHeight: 48,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: 12,
            color: theme.colors.text,
            paddingHorizontal: 14,
            fontSize: 16,
        },

        filters: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingRight: 4,
        },

        filter: {
            minHeight: 44,
            paddingHorizontal: 14,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: theme.colors.subtle,
            borderRadius: 22,
        },

        filterSelected: {
            backgroundColor: theme.colors.primary,
            borderColor: theme.colors.primary,
        },

        filterText: {
            fontSize: 14,
            fontWeight: '600',
            color: theme.colors.text,
        },

        passengerRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minHeight: 60,
            paddingVertical: 8,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.colors.border,
        },

        initial: {
            fontSize: 18,
            fontWeight: '700',
            color: theme.colors.primary,
        },

        turmaBar: {
            flexDirection: 'row', alignItems: 'center', gap: 8,
            paddingVertical: 4, paddingBottom: 6,
        },
        turmaCompacta: {
            flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center',
            paddingHorizontal: 12, borderRadius: 12, backgroundColor: theme.colors.subtle,
        },

        turmaCabecalho: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
        },

        turmaNomeAtual: {
            fontSize: 19,
            fontWeight: '700',
            color: theme.colors.text,
            marginTop: 5,
        },

        turmaTurno: {
            fontSize: 14,
            color: theme.colors.textLight,
            marginTop: 3,
        },

        turmaAcoes: {
            flexDirection: 'row',
            gap: 10,
        },

        turmaTrocar: {
            flex: 1,
            minHeight: 46,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            borderRadius: 12,
            backgroundColor: theme.colors.subtle,
        },

        turmaTrocarTexto: {
            fontSize: 14,
            fontWeight: '600',
            color: theme.colors.primary,
        },

        turmaCriar: {
            flex: 1,
            minHeight: 46,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
        },

        turmaCriarTexto: {
            fontSize: 14,
            fontWeight: '600',
            color: theme.colors.primary,
        },

        turmaOpcao: {
            flexDirection: 'row',
            alignItems: 'center',
            minHeight: 68,
            paddingHorizontal: 14,
            paddingVertical: 10,
            gap: 12,
            borderRadius: 10,
        },

        turmaOpcaoAtiva: {
            backgroundColor: theme.colors.subtle,
        },
        label: {
            color: theme.colors.textLight,
            fontSize: 11,
            fontWeight: '700',
            letterSpacing: 0.8,
        },

        dayHeading: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            paddingTop: 4,
        },

        dayTitle: {
            color: theme.colors.text,
            fontSize: 20,
            fontWeight: '700',
        },

        readyMark: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
        },

        readyText: {
            color: theme.colors.success,
            fontSize: 12,
            fontWeight: '600',
        },

        tripList: {
            flexDirection: 'row',
            gap: 10,
        },

        tripTile: {
            flex: 1,
            minWidth: 0,
            backgroundColor: theme.colors.surface,
            borderWidth: 1,
            borderRadius: 14,
            borderColor: theme.colors.border,
            paddingVertical: 10,
            paddingHorizontal: 12,
            gap: 3,
        },

        tripTop: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
        },

        tripIcon: {
            width: 34,
            height: 34,
            borderRadius: 17,
            backgroundColor: theme.colors.subtle,
            alignItems: 'center',
            justifyContent: 'center',
        },

        tripTitle: {
            flexShrink: 1,
            fontSize: 18,
            fontWeight: '700',
            color: theme.colors.text,
        },

        tripDestination: {
            fontSize: 12,
            color: theme.colors.textLight,
            lineHeight: 17,
        },

        tripInfo: {
            flex: 1,
            minHeight: 48,
            justifyContent: 'center',
            paddingVertical: 6,
        },

        tripNumber: {
            fontSize: 22,
            fontWeight: '700',
            color: theme.colors.text,
            fontVariant: ['tabular-nums'],
        },

        tripCount: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 3,
            flexWrap: 'wrap',
        },

        countText: {
            color: theme.colors.textLight,
            fontSize: 13,
            fontWeight: '600',
        },

        startButton: {
            minHeight: 42,
            paddingHorizontal: 8,
            paddingVertical: 6,
            flexDirection: 'row',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 4,
            borderRadius: 10,
            backgroundColor: getThemeMode() === 'dark' ? '#292929' : theme.colors.primary,
            borderWidth: 1,
            borderColor: getThemeMode() === 'dark' ? '#454545' : theme.colors.primary,
        },

        startText: {
            flexShrink: 1,
            textAlign: 'center',
            fontSize: 14,
            fontWeight: '700',
            color: getThemeMode() === 'dark' ? theme.colors.text : theme.colors.surface,
        },

        responseRow: {
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: 10,
        },

        responseText: {
            color: theme.colors.textLight,
            fontSize: 13,
            fontWeight: '600',
        },

        responseLink: {
            minHeight: 44,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 3,
        },

        responseDivider: {
            width: 1,
            height: 14,
            backgroundColor: theme.colors.border,
        },

        flatMenu: {
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: theme.colors.border,
            marginTop: 2,
        },

        passengerSheet: {
            height: '96%',
            maxHeight: '96%',
            gap: 6,
        },

        handle: {
            width: 34,
            height: 4,
            borderRadius: 4,
            backgroundColor: theme.colors.border,
            alignSelf: 'center',
        },

        searchRow: {
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: theme.colors.background,
            paddingHorizontal: 12,
            borderRadius: 12,
            gap: 8,
            minHeight: 48,
        },

        searchInput: {
            flex: 1,
            minHeight: 48,
            color: theme.colors.text,
            fontSize: 15,
        },

        passengerScroll: {
            flex: 1,
        },

        groupTitle: {
            fontSize: 13,
            color: theme.colors.textLight,
            fontWeight: '700',
            marginTop: 14,
            marginBottom: 5,
        },

        avatar: {
            width: 38,
            height: 38,
            borderRadius: 19,
            backgroundColor: theme.colors.subtle,
            alignItems: 'center',
            justifyContent: 'center',
        },
    })
);