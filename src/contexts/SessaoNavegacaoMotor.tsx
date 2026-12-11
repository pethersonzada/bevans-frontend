import { Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import MapboxGL from '@rnmapbox/maps';
import type { LocationObject } from 'expo-location';
import { useRouter } from 'expo-router';
import type { CicloMotor, ParametrosNavegacao } from '../services/sessaoNavegacao';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Linking,
    ScrollView,

    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    useWindowDimensions,
    View,
} from 'react-native';
import { navegacaoCompacta, textoManobra, type ResumoCompacto, type MapaCompacto } from '../services/navegacaoCompacta';
import { pipNativo } from '../services/pipNativo';
import { vozNativa } from '../services/vozNativa';
import { criarGuiaVoz } from '../services/guiaVoz';
import { assinarAmostrasSegundoPlano } from '../services/amostrasSegundoPlano';
import { useAppAlert, AppAlertModalLayer } from '../contexts/AppAlertContext';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { themedStyles } from '../styles/themedStyles';

import { AsyncState } from '../components/AsyncState';
import { apiFetch, apiRequest, errorMessage, readApiJson, readApiError, onResourceUnavailable, apiAccountUid } from '../config/api';
import { useAuth } from '../contexts/AuthContext';
import { useSessionPolling } from '../hooks/useFocusedPolling';
import { atualizarChegada, chegadaAtual, conferirPainelParadas, impedimentoConclusao, restaurarConclusoes, type ChegadaPonto, type PainelParadas } from '../services/conclusaoParada';
import { iniciarLocalizacaoNavegacao, iniciarPublicacaoNativa, publicacaoNativaVigente, pararPublicacaoNativa, NavigationLocationError, type AquisicaoGps, type FonteGps, type PermissaoGps } from '../services/navigationLocation';
import { alterarEstadoOperacional, mensagemErroOperacao, rotulosEstado } from '../services/operacoes';
import { assinaturaRoteiro, chaveCacheRoteiro, filtrarGeometriasLegadas, type ExecucaoRoteiro, type PontoNavegacao } from '../services/roteiroNavegacao';
import { buscarDirecoes, pedidoGateway, identidadeRetentativa, type PedidoGateway, ErroDirecoes, estimarSegundosRestantes, posicaoPertoDoInicio, origemEfetivaCompativel, politicaDirecoes, type Manobra } from '../services/direcoesNavegacao';
import { medirNavegacao } from '../services/diagnosticoNavegacao';
import { obterSessaoDirecoes, guardarGeometria, recuperarGeometria, limparGeometria, encerrarSessaoDirecoes,
    iniciarConsulta, finalizarConsulta, podeConsultar, reservarEnvio, devolverEnvio, confirmarContador,
    type SessaoDirecoes } from '../services/economiaDirecoes';
import {
    coordenadasRestantesDoTrecho, distanciaMetros, linhaNavegacao, medirRota,
    metrosProjetados, quadroNaRota, quadroVisualCoerente, posicaoCompativelComTrecho, type Coordenada, type LatLng, type MedidasRota, type ProgressoVisual,
    type Projecao, type QuadroNavegacao,
} from '../services/geometriaNavegacao';
import { avaliarAmostraVisual, criarMotorNavegacao, criarDetectorRecalculo, criarWatchdogOrientacao, criarConfirmacaoGeometria, criarEpisodioOrientacao, diferencaAngular, GPS_EXPIRA_MS, GPS_VISUAL_EXPIRA_MS, PRECISAO_DIRECOES_METROS, PRECISAO_MOTOR_METROS, PRECISAO_PUBLICACAO_METROS,
    type AmostraValidada, type EstadoGps, type MotivoOrientacao } from '../services/motorNavegacao';
import { criarProjecaoGpsDegradado, interpolarPosicaoVisual } from '../services/projecaoGpsDegradado';
import { adicionarHistoricoViario, criarHistereseVisual, criarMovimentoVisual, criarRumoVisual, type HistoricoFisico } from '../services/movimentoVisual';
import { acaoAlternarCamera, coordenadaCameraValida, zoomVisaoGeralAncorada, perfilCamera, ZOOM_MIN_VISAO_GERAL, ZOOM_RETORNO_GPS, type ModoCamera, type PerfilCamera } from '../services/cameraNavegacao';
import { consultarSnapshotOperacional, registrarConclusaoOficial } from '../services/roteiroOperacional';
import { createPositionSender } from '../services/telemetria';
import { concluirIdaColetivaConferida, encerrarViagemConferida } from '../services/viagens';
import { theme } from '../styles/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { layoutNavegacao } from '../styles/layoutNavegacao';

import { ControlesViagem } from '../components/mapa/ControlesViagem';
import { DeslizarConfirmacao } from '../components/mapa/DeslizarConfirmacao';
import { PainelManobra } from '../components/mapa/PainelManobra';
import { AlteracoesViagemMotorista } from '../components/motorista/AlteracoesViagemMotorista';

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || '';
MapboxGL.setAccessToken(MAPBOX_TOKEN);

const IMAGENS_NAVEGACAO = {
    bevansSeta: require('../../assets/images/seta-navegacao.png'),
};
const FILTRO_ROTA_ATUAL = ['==', ['get', 'tipo'], 'rota-atual'] as const;
const FILTRO_VAN = ['==', ['get', 'tipo'], 'van'] as const;
const FILTRO_VAN_SEM_RUMO = ['==', ['get', 'tipo'], 'van-sem-rumo'] as const;
const ESTILO_SETA_NAVEGACAO: NonNullable<
    import('react').ComponentProps<typeof MapboxGL.SymbolLayer>['style']
> = {
    symbolPlacement: 'point',
    iconImage: 'bevansSeta',
    iconSize: 0.32,
    iconAnchor: 'center',
    iconRotate: ['get', 'heading'],
    iconRotationAlignment: 'map',
    iconPitchAlignment: 'viewport',
    iconKeepUpright: false,
    iconAllowOverlap: true,
    iconIgnorePlacement: true,
    iconPadding: 0,
};


const INTERVALO_CAMERA_MS = 100;


const DURACAO_RETORNO_CAMERA_MS = 2400;

type Sentido = 'ida' | 'volta';
class ExecucaoDesatualizada extends Error {
    constructor() {
        super('A execução da viagem mudou. Atualize a navegação para abrir a viagem atual.');
    }
}

type ParadaNavegacao = {
    chave: string;
    nome: string;
    ponto: LatLng;
    indiceRota: number;
};

type GeometriaAtiva = {
    coordenadas: [number, number][];
    manobras: Manobra[];
    paradas: ParadaNavegacao[];
    duracoes: (number | null)[];
};

type MotivoDirecoes = 'inicial' | 'fora' | 'contramao' | 'reconexao' | 'manual' | 'parada-confirmada' | 'recuperacao' | 'resposta-obsoleta';
type RetentativaPrivada = { pedidoAnterior?: PedidoGateway; motivo: MotivoDirecoes; evento?: number };

async function lerCache<T>(chave: string): Promise<T | null> {
    try {
        const raw = await AsyncStorage.getItem(chave);
        if (!raw) return null;
        const valor = JSON.parse(raw) as T & { gravadoEm?: number };
        if (valor?.gravadoEm !== undefined && (!Number.isFinite(valor.gravadoEm) ||
            Date.now() - valor.gravadoEm > 12 * 60 * 60 * 1000)) {
            await AsyncStorage.removeItem(chave);
            return null;
        }
        return valor;
    } catch {
        return null;
    }
}

function criarEstiloNavegacao(escuro: boolean) {
    return JSON.stringify({
        version: 8,
        sources: {},
        layers: [],
        glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
        imports: [
            {
                id: 'basemap',
                url: 'mapbox://styles/mapbox/standard',
                config: {
                    theme: 'monochrome',
                    lightPreset: escuro ? 'night' : 'day',

                    showRoadLabels: false,
                    showPointOfInterestLabels: false,
                    showTransitLabels: false,
                    showPlaceLabels: false,
                    showLandmarkIcons: false,

                    show3dObjects: false,
                    show3dBuildings: false,

                    colorLand: escuro ? '#171717' : '#E8E8E8',
                    colorRoads: escuro ? '#606060' : '#969696',
                    colorMotorways: escuro ? '#858585' : '#707070',
                    colorTrunks: escuro ? '#757575' : '#808080',
                    colorBuildings: escuro ? '#252525' : '#D8D8D8',
                    colorWater: escuro ? '#101010' : '#CCD5DB',
                    colorGreenspace: escuro ? '#1C1C1C' : '#DCE2DA',
                },
            },
        ],
    });
}

const ESTILO_NAVEGACAO_CLARO = criarEstiloNavegacao(false);
const ESTILO_NAVEGACAO_ESCURO = JSON.stringify(require('../styles/mapaEscuroSemNomes.json'));

export function useMotorNavegacao(parametros: ParametrosNavegacao, ciclo: CicloMotor) {
    const mapaEscuro = useThemeRevision() === 'dark';
    const Alert = useAppAlert();
    const router = useRouter();
    const { sentido, turmaId, rotaId, viagemId, modalidade } = parametros;

    const { user } = useAuth();
    const donoCompacto = useRef<object>({});
    const compactoRef = useRef(false);
    const restaurarCompactoRef=useRef(ciclo.compactoPreferido===true);
    const [compacto,setCompacto] = useState(false);
    const [mapaDuplicado,setMapaDuplicado] = useState(false);
    const [pipDisponivel,setPipDisponivel] = useState(false);
    const [emPip,setEmPip] = useState(false);
    const resumoCompactoRef = useRef<ResumoCompacto | null>(null);
    const [estadoVoz,setEstadoVoz]=useState<'desligada'|'preparando'|'pronta'|'indisponivel'>('desligada');
    const vozAtivaRef=useRef(false);
    const vozProntaRef=useRef(false);
    const guiaVozRef=useRef<ReturnType<typeof criarGuiaVoz>|null>(null);
    const guiaVoz=guiaVozRef.current??=criarGuiaVoz();
    const pararVoz=()=>{if(vozAtivaRef.current)void vozNativa.parar();};
    useEffect(()=>{
        const remover=vozNativa.assinar(estado=>{
            if(!vozAtivaRef.current)return;
            vozProntaRef.current=estado==='pronta';
            setEstadoVoz(estado);
        });
        return ()=>{
            vozAtivaRef.current=false;vozProntaRef.current=false;
            remover();void vozNativa.desativar();
        };
    },[]);
    function alternarVoz(){
        if(vozAtivaRef.current){
            vozAtivaRef.current=false;vozProntaRef.current=false;
            setEstadoVoz('desligada');guiaVoz.reset();void vozNativa.desativar();return;
        }
        if(!viagemAtivaRef.current||terminalRef.current||!navegacaoCompacta.possui(donoCompacto.current))return;
        if(!vozNativa.disponivel()){
            Alert.alert('Voz indisponível','Este aparelho ou versão do aplicativo não possui o recurso de voz.');
            return;
        }
        vozAtivaRef.current=true;vozProntaRef.current=false;guiaVoz.reset();setEstadoVoz('preparando');
        void vozNativa.ativar().then(ok=>{if(!ok&&vozAtivaRef.current){setEstadoVoz('indisponivel');}});
    }
    function continuarNavegacao() { return focadaRef.current || (viagemAtivaRef.current && !!execucaoRef.current && !terminalRef.current); }
    function limparResumoCompacto() {
        pararVoz();
        resumoCompactoRef.current=null;
        navegacaoCompacta.atualizar(donoCompacto.current,{resumo:null,mapa:null,online:onlineRef.current});
        if(compactoRef.current && navegacaoCompacta.possui(donoCompacto.current)) void pipNativo.configurar(true,null,onlineRef.current);
    }
    function encerrarCompacto() {
        const possui=navegacaoCompacta.possui(donoCompacto.current);
        compactoRef.current=false;setCompacto(false);resumoCompactoRef.current=null;
        ciclo.preferirCompacto?.(false);
        navegacaoCompacta.atualizar(donoCompacto.current,{habilitado:false,resumo:null,mapa:null,emPip:false});
        if(possui)void pipNativo.configurar(false,null);
    }
    function alternarCompacto() {
        if(!navegacaoCompacta.possui(donoCompacto.current)||!execucaoRef.current||!viagemAtivaRef.current||terminalRef.current)return;
        if(compactoRef.current){encerrarCompacto();return;}
        compactoRef.current=true;setCompacto(true);
        ciclo.preferirCompacto?.(true);
        navegacaoCompacta.atualizar(donoCompacto.current,{habilitado:true,emMapa:focadaRef.current,resumo:resumoCompactoRef.current,online:onlineRef.current});
        void pipNativo.configurar(true,resumoCompactoRef.current,onlineRef.current);
    }
    function voltarInicio() { router.replace('/(tabs)/home'); }
    useEffect(()=>{let ativo=true;void pipNativo.disponivel().then(ok=>{if(ativo)setPipDisponivel(ok);});return()=>{ativo=false;};},[]);
    useEffect(()=>pipNativo.assinar(ativo=>{
        setEmPip(ativo);
        navegacaoCompacta.atualizar(donoCompacto.current,{emPip:ativo});
    }),[]);

    const { width, height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const chaveJanela = `${width}:${height}:${insets.top}:${insets.bottom}:${insets.left}:${insets.right}`;
    const [rodapeMedido, setRodapeMedido] = useState({ chave: '', altura: 0 });
    const [cabecalhoMedido, setCabecalhoMedido] = useState({ chave: '', altura: 0 });
    const alturaRodape = rodapeMedido.chave === chaveJanela ? rodapeMedido.altura : 0;
    const alturaCabecalho = cabecalhoMedido.chave === chaveJanela ? cabecalhoMedido.altura : 0;
    const layout = useMemo(() => layoutNavegacao(width, height, insets, alturaRodape, alturaCabecalho),
        [width, height, insets.top, insets.bottom, insets.left, insets.right, alturaRodape, alturaCabecalho]);
    const medirRodape = useCallback((altura: number) => setRodapeMedido(anterior =>
        anterior.chave === chaveJanela && anterior.altura === altura ? anterior : { chave: chaveJanela, altura }), [chaveJanela]);
    const medirCabecalho = useCallback((altura: number) => setCabecalhoMedido(anterior =>
        anterior.chave === chaveJanela && anterior.altura === altura ? anterior : { chave: chaveJanela, altura }), [chaveJanela]);
    const paddingCameraRef = useRef(layout.paddingCamera);
    const assinaturaLayout = `${chaveJanela}:${layout.inicioMapa}:${layout.pitch}:${JSON.stringify(layout.paddingCamera)}`;
    const ultimoLayoutRef = useRef(assinaturaLayout);
    const cameraRef = useRef<MapboxGL.Camera>(null);

    const [direcaoAtual, setDirecaoAtual] = useState<Sentido>(
        (sentido as Sentido) || 'ida'
    );

    const [quadroVisual, setQuadroVisual] = useState<QuadroNavegacao | null>(null);
    const [marcadorEstimado, setMarcadorEstimado] = useState<{ ponto: LatLng; expirado: boolean } | null>(null);
    const limparEstimativaRef = useRef<(() => void) | null>(null);

    const [rota, setRota] = useState<PontoNavegacao[]>([]);

    const [garagem, setGaragem] = useState<LatLng | null>(null);
    const [destino, setDestino] = useState<LatLng | null>(null);

    const [coordenadasRota, setCoordenadasRota] = useState<
        [number, number][]
    >([]);

    const [manobraAtual, setManobraAtual] = useState<Manobra | null>(null);

    const [loading, setLoading] = useState(true);
    const recarregarSnapshotRef = useRef<(() => void) | null>(null);
    const gpsRef = useRef<ReturnType<typeof iniciarLocalizacaoNavegacao> | null>(null);
    const iniciarGpsRef=useRef<(()=>void)|null>(null);
    const [viagemAtiva, setViagemAtiva] = useState(false);
    const viagemAtivaRef = useRef(false);
    const onlineRef = useRef(true);
    const erroSnapshotRef = useRef(false);
    const encerrandoRef = useRef(false);
    const [finalizando, setFinalizando] = useState(false);
    const usuarioAtualRef = useRef(user?.id);
    usuarioAtualRef.current = user?.id;
    const chaveEscopo = JSON.stringify([user?.id,turmaId,sentido,rotaId,viagemId,modalidade]);
    const escopoAtualRef=useRef(chaveEscopo); escopoAtualRef.current=chaveEscopo;
    const terminalRef=useRef(false);

    const [online, setOnline] = useState(true);
    const [erroRede, setErroRede] = useState<string | null>(null);
    const [avisoGpsSegundoPlano, setAvisoGpsSegundoPlano] = useState<string | null>(null);
    const [erroNavegacao, setErroNavegacao] = useState<string | null>(null);

    const [estadoGps, setEstadoGps] = useState<EstadoGps>('buscando');
    const [orientacaoEstimada, setOrientacaoEstimada] = useState(false);
    const [motivoOrientacao, setMotivoOrientacao] = useState<MotivoOrientacao>('sem-geometria');
    const [aquisicaoGps, setAquisicaoGps] = useState<AquisicaoGps>('buscando');
    const [permissaoGps, setPermissaoGps] = useState<PermissaoGps | null>(null);
    const tentativaGpsNativoRef = useRef<string | null>(null);
    const [qualidadeVisual, setQualidadeVisual] = useState<'atual' | 'imprecisa' | 'horario' | 'ultima'>('atual');
    const [recalculandoRota, setRecalculandoRota] = useState(false);

    const [velocidadeAtual, setVelocidadeAtual] = useState(0);

    const [distanciaRestante, setDistanciaRestante] =
        useState<number | null>(null);

    const [etaMinutos, setEtaMinutos] = useState<number | null>(null);
    const [estimativaProxima, setEstimativaProxima] = useState<{ distancia: number; eta: number | null } | null>(null);

    const [turmaIdAtual, setTurmaIdAtual] = useState<number | null>(null);

    const montadoRef = useRef(true);

    const coordenadasRotaRef = useRef<[number, number][]>([]);
    const manobrasRef = useRef<Manobra[]>([]);

    const rotaRef = useRef<PontoNavegacao[]>([]);


    const headingRef = useRef<number | null>(null);
    const ultimaCameraRef = useRef(-Infinity);
    const modoCameraRef = useRef<ModoCamera>('ACOMPANHAMENTO');
    const [modoCamera,setModoCamera] = useState<ModoCamera>('ACOMPANHAMENTO');
    const perfilCameraRef = useRef<PerfilCamera | null>(null);
    const velocidadeCameraRef = useRef(0);
    const distanciaCameraRef = useRef<number | null>(null);
    const historicoRef = useRef<HistoricoFisico>({trechos:[],ultimo:null});
    const [historico,setHistorico] = useState<HistoricoFisico>(historicoRef.current);
    const histereseVisualRef = useRef(criarHistereseVisual());
    const alternativaRef = useRef<string | null>(null);
    const zoomNavegacaoRef = useRef(18);
    const retomadaCameraAteRef = useRef(-Infinity);
    const ultimoQuadroCameraRef = useRef<QuadroNavegacao | null>(null);
    const quadroVisualRef = useRef<QuadroNavegacao | null>(null);
    const progressoLinhaRef = useRef<ProgressoVisual | null>(null);
    const medidasRotaRef = useRef<MedidasRota | null>(null);
    const ultimaValidadaRef = useRef<AmostraValidada | null>(null);
    // Âncora física independente da posição visual interpolada ou projetada na rota.
    const ultimoGpsCameraRef = useRef<{coordenada:Coordenada;instante:number}|null>(null);
    const ultimoRumoConfiavelRef = useRef<number | null>(null);
    // Rumo físico/visual não implica confiança para restringir a via no provedor.
    const rumoDirecoesRef = useRef<{ instante: number; rumo: number | null } | null>(null);
    const estimativaRef = useRef<{ duracoes: (number | null)[]; limites: number[] } | null>(null);
    const direcoesRef = useRef<AbortController | null>(null);
    const recalculoOrigemRef = useRef<{ ponto: LatLng; rumo: number | null } | null>(null);
    const motivoPendenteRef = useRef<MotivoDirecoes | null>(null);
    const sessaoDirecoesRef = useRef<SessaoDirecoes | null>(null);
    const [orcamentoEsgotado, setOrcamentoEsgotado] = useState(false);
    // A restrição externa vale mesmo se houver reconexão ou troca de viagem.
    const esperaProvedorRef = useRef(0);
    const erroDirecoesRef = useRef(false);
    const retentativaRef = useRef({ liberadaEm: 0, falhas: 0 });
    const contextoInvalidoRef = useRef<string | null>(null);
    const chaveDesvioRef = useRef<number | null>(null);
    const detectorRecalculoRef = useRef<ReturnType<typeof criarDetectorRecalculo> | null>(null);
    const detectorRecalculo = detectorRecalculoRef.current ??= criarDetectorRecalculo();
    const recuperacaoRef = useRef<ReturnType<typeof criarWatchdogOrientacao> | null>(null);
    const recuperacao = recuperacaoRef.current ??= criarWatchdogOrientacao();
    const confirmacaoGeometriaRef = useRef<ReturnType<typeof criarConfirmacaoGeometria> | null>(null);
    const confirmacaoGeometria = confirmacaoGeometriaRef.current ??= criarConfirmacaoGeometria();
    const episodioRef = useRef<ReturnType<typeof criarEpisodioOrientacao> | null>(null);
    const episodio = episodioRef.current ??= criarEpisodioOrientacao();
    const [recuperacaoPersistente, setRecuperacaoPersistente] = useState(false);
    const eventoRecalculoRef = useRef<number | undefined>(undefined);
    const eventoSolicitadoRef = useRef<number | undefined>(undefined);
    const retentativaPrivadaRef = useRef<RetentativaPrivada | null>(null);
    const timerRetentativaRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const appAtivoRef = useRef(true);
    const fixSegundoPlanoRef = useRef(-Infinity);
    function podeNavegarAgora() {
        if(appAtivoRef.current)return true;
        const execucao=execucaoRef.current,idade=Date.now()-fixSegundoPlanoRef.current;
        return !!execucao && idade>=0 && idade<GPS_EXPIRA_MS && publicacaoNativaVigente('VIAGEM',String(execucao.viagemId));
    }

    const animFrameRef = useRef<number | null>(null);
    const movimentoVisualRef = useRef<ReturnType<typeof criarMovimentoVisual> | null>(null);
    const movimentoVisual = movimentoVisualRef.current ??= criarMovimentoVisual();
    const rumoVisualRef = useRef<ReturnType<typeof criarRumoVisual> | null>(null);
    const rumoVisual = rumoVisualRef.current ??= criarRumoVisual();

    const controladoresAtivosRef = useRef<Set<AbortController>>(
        new Set()
    );

    const turmaIdRef = useRef<number | null>(null);
    const viagemIdRef = useRef<number | null>(null);
    const publisherRef = useRef<ReturnType<typeof createPositionSender> | null>(null);
    const paradasRef = useRef<ParadaNavegacao[]>([]);
    // Conserva somente a apresentação anterior durante a troca de geometria.
    const indiceParadaVisualRef = useRef<number | null>(null);
    const visitadosRef = useRef<Set<string>>(new Set());
    const execucaoRef = useRef<ExecucaoRoteiro | null>(null);
    const assinaturaRef = useRef('');
    const ordemRevisaoRef = useRef(0);
    const conclusoesOficiaisRef = useRef(false);
    const [trajetoIncompativel, setTrajetoIncompativel] = useState(false);
    const ultimaRecuperacaoParadaRef = useRef<{ chave: string; ponto: LatLng; instante: number } | null>(null);
    const ultimoBloqueioDirecoesRef = useRef<{ motivo: string; instante: number } | null>(null);
    const chegadaRef = useRef<ChegadaPonto | null>(null);
    const [chegada, setChegada] = useState<ChegadaPonto | null>(null);
    const [painelOperacional, setPainelOperacional] = useState<PainelParadas | null>(null);
    const [confirmandoParada, setConfirmandoParada] = useState(false);
    const confirmandoParadaRef = useRef(false);
    const leituraOperacaoRef = useRef(0);
    const focadaRef = useRef(false);
    const [feedbackParada, setFeedbackParada] = useState('');
    const indiceMinimoRef = useRef(0);
    const [proximaParada, setProximaParada] = useState<string | null>(null);
    const [paradasRestantes, setParadasRestantes] = useState(0);
    const [painelAberto, setPainelAberto] = useState(false);
    const [alteracoesAbertas, setAlteracoesAbertas] = useState(false);

    // Foco é propriedade da apresentação, não da execução de navegação.
    useEffect(() => ciclo.assinarFoco(visivel => {
        focadaRef.current = visivel;
        navegacaoCompacta.atualizar(donoCompacto.current,{emMapa:visivel});
        if (visivel) {
            tentarGpsNativo();
            // A primeira fix recente reancora a nova vista; não reutiliza movimento visual em voo.
            return;
        }
        limparEstimativaRef.current?.();
        cancelarAnimacaoVisual();
        if (!viagemAtivaRef.current || !execucaoRef.current) {
            if (direcoesRef.current) rearmarConsulta();
            direcoesRef.current?.abort();
            publisherRef.current?.cancel();
        }
        ++leituraOperacaoRef.current;
        chegadaRef.current = null;
        setChegada(null);
    }), [ciclo]);



    useEffect(() => {
        coordenadasRotaRef.current = coordenadasRota;
    }, [coordenadasRota]);

    useEffect(() => {
        rotaRef.current = rota;
    }, [rota]);

    useEffect(() => {
        turmaIdRef.current = turmaIdAtual;
    }, [turmaIdAtual]);

    async function consultarOperacao(path: string, timeoutMs = 20000) {
        const controller = new AbortController();
        controladoresAtivosRef.current.add(controller);
        try {
            return await apiFetch(path, { signal: controller.signal, timeoutMs });
        } finally {
            controladoresAtivosRef.current.delete(controller);
        }
    }

    useEffect(() => {
        // Old queue entries have no identity/turma/trip context and must never be replayed.
        void AsyncStorage.removeItem('@bevans:fila_localizacoes').catch(() => { });
        void AsyncStorage.getAllKeys().then(chaves => {
            const legadas = filtrarGeometriasLegadas(chaves);
            if (legadas.length) return AsyncStorage.multiRemove(legadas);
        }).catch(() => {});
        const unsubscribe = NetInfo.addEventListener(state => {
            const available = state.isConnected !== false && state.isInternetReachable !== false;
            const reconectou = available && !onlineRef.current;
            onlineRef.current = available;
            setOnline(available);
            navegacaoCompacta.atualizar(donoCompacto.current,{online:available});
            if (!available) {
                limparResumoCompacto();
                if (direcoesRef.current) rearmarConsulta();
                direcoesRef.current?.abort();
                publisherRef.current?.cancel();
                setErroRede('Sem conexão. O rastreamento será retomado quando a rede voltar.');
            } else {
                if (reconectou) {
                    // Reconexão acorda a intenção, mas não antecipa backoff ou Retry-After.
                    setErroRede(null);
                    if (erroSnapshotRef.current) recarregarSnapshotRef.current?.();
                    else if (!medidasRotaRef.current || erroDirecoesRef.current || retentativaPrivadaRef.current || motivoPendenteRef.current)
                        solicitarRotaSeNecessaria('reconexao');
                }
            }
        });
        return unsubscribe;
    }, []);

    // Segue o quadro realmente exibido, não a próxima posição bruta do GPS.
    // Limita comandos nativos e usa uma transição curta para acompanhar as curvas.
    function seguirCamera(quadro: QuadroNavegacao, forcar = false, recentralizar = false, duracaoRetorno = DURACAO_RETORNO_CAMERA_MS) {
        if (!montadoRef.current || !focadaRef.current || !cameraRef.current || modoCameraRef.current !== 'ACOMPANHAMENTO') return;
        const gps=ultimoGpsCameraRef.current;
        if(!gps)return;
        const agora = Date.now();
        if (!recentralizar && agora < retomadaCameraAteRef.current) return;
        if (!forcar && agora - ultimaCameraRef.current < INTERVALO_CAMERA_MS) return;
        const anterior = ultimoQuadroCameraRef.current;
        const perfilAnterior = perfilCameraRef.current;
        const atual=ultimaValidadaRef.current;
        const fresco=!!atual&&agora-atual.instante<GPS_EXPIRA_MS;
        const perfil = fresco?perfilCamera(velocidadeCameraRef.current,distanciaCameraRef.current,perfilAnterior,layout.paisagem):
            perfilAnterior??{zona:'URBANA' as const,zoom:ZOOM_RETORNO_GPS,pitch:48};
        const posicao={longitude:gps.coordenada[0],latitude:gps.coordenada[1]};
        const heading=fresco?(quadro.heading??anterior?.heading??0):(anterior?.heading??0);
        perfilCameraRef.current = perfil;
        if (!forcar && anterior && perfilAnterior && distanciaMetros(anterior.posicao,posicao)<0.15 &&
            diferencaAngular(anterior.heading??0,heading)<0.4 &&
            Math.abs(perfil.zoom-perfilAnterior.zoom)<0.01 && Math.abs(perfil.pitch-perfilAnterior.pitch)<0.1) return;
        ultimaCameraRef.current = agora;
        ultimoQuadroCameraRef.current = {posicao,heading,progresso:null};
        cameraRef.current.setCamera({
            centerCoordinate: gps.coordenada,
            padding: paddingCameraRef.current,
            heading,
            zoomLevel: Math.max(13,Math.min(20,perfil.zoom+zoomNavegacaoRef.current-18)),
            pitch: perfil.pitch,
            animationMode: recentralizar ? 'easeTo' : 'linearTo',
            animationDuration: recentralizar ? duracaoRetorno : INTERVALO_CAMERA_MS + 20,
        });
    }

    function mudarModoCamera(modo:ModoCamera){
        modoCameraRef.current=modo;setModoCamera(modo);
    }
    function registrarGpsCamera(ponto:LatLng,instante:number){
        const coordenada:Coordenada=[ponto.longitude,ponto.latitude];
        if(!coordenadaCameraValida(coordenada))return;
        const anterior=ultimoGpsCameraRef.current;
        // O motor já validou frescura e ordem após eventual ajuste do relógio.
        // Não deixe timestamps do futuro prenderem a âncora ou a animação.
        const agora=Date.now();
        const relogioRecuou=!!anterior&&anterior.instante>agora+1000;
        if(relogioRecuou){
            ultimaCameraRef.current=-Infinity;
            retomadaCameraAteRef.current=-Infinity;
        }
        if(!anterior||relogioRecuou||instante>anterior.instante)
            ultimoGpsCameraRef.current={coordenada,instante};
    }
    function centralizarNaVan(duracao = DURACAO_RETORNO_CAMERA_MS) {
        if (!montadoRef.current || !focadaRef.current || !cameraRef.current) return;
        const gps=ultimoGpsCameraRef.current;
        if(!gps)return;
        mudarModoCamera('ACOMPANHAMENTO');
        zoomNavegacaoRef.current=18;
        retomadaCameraAteRef.current = Date.now() + duracao + INTERVALO_CAMERA_MS;
        perfilCameraRef.current={zona:'URBANA',zoom:ZOOM_RETORNO_GPS,pitch:48};
        const heading=headingRef.current??ultimoQuadroCameraRef.current?.heading??ultimoRumoConfiavelRef.current??0;
        ultimaCameraRef.current=Date.now();
        ultimoQuadroCameraRef.current={posicao:{longitude:gps.coordenada[0],latitude:gps.coordenada[1]},heading,progresso:null};
        cameraRef.current.setCamera({centerCoordinate:gps.coordenada,zoomLevel:ZOOM_RETORNO_GPS,pitch:48,heading,
            padding:paddingCameraRef.current,animationMode:'easeTo',animationDuration:duracao});
    }
    function alternarModoCamera() {
        if (acaoAlternarCamera(modoCameraRef.current).proximo === 'VISAO_GERAL') visaoGeral();
        else centralizarNaVan(450);
    }
    function visaoGeral(duracao=450){
        if(!cameraRef.current)return;
        const gps=ultimoGpsCameraRef.current;
        if(!gps)return;
        const pendentes=rotaRef.current.filter(p=>p.tipo!=='ORIGEM'&&!visitadosRef.current.has(p.chave))
            .map(p=>[p.longitude,p.latitude]);
        const p=paddingCameraRef.current;
        const zoom=zoomVisaoGeralAncorada(gps.coordenada,pendentes,{
            largura:width-layout.inicioMapa-layout.fimMapa-p.paddingLeft-p.paddingRight-56,
            altura:height-p.paddingTop-p.paddingBottom-56,
        });
        mudarModoCamera('VISAO_GERAL');
        retomadaCameraAteRef.current = Date.now()+duracao;
        zoomNavegacaoRef.current=zoom;
        cameraRef.current.setCamera({centerCoordinate:gps.coordenada,zoomLevel:zoom,
            pitch:0,heading:0,padding:p,animationMode:'easeTo',animationDuration:duracao});
    }
    function ajustarZoom(delta:number){
        if(!cameraRef.current)return;
        const gps=ultimoGpsCameraRef.current;
        if(modoCameraRef.current!=='LIVRE'&&!gps)return;
        zoomNavegacaoRef.current=Math.max(modoCameraRef.current==='VISAO_GERAL'?ZOOM_MIN_VISAO_GERAL:13,Math.min(20,zoomNavegacaoRef.current+delta));
        if(modoCameraRef.current==='ACOMPANHAMENTO'&&gps){
            const quadro=quadroVisualRef.current??ultimoQuadroCameraRef.current;
            if(quadro)seguirCamera(quadro,true,true,350);
        }else if(modoCameraRef.current==='VISAO_GERAL'&&gps){
            cameraRef.current.setCamera({centerCoordinate:gps.coordenada,zoomLevel:zoomNavegacaoRef.current,pitch:0,heading:0,padding:paddingCameraRef.current,animationMode:'easeTo',animationDuration:200});
        }else cameraRef.current.setCamera({zoomLevel:zoomNavegacaoRef.current,animationDuration:200});
    }

    function publicarQuadro(proximo: QuadroNavegacao, forcarCamera = false) {
        const quadro = { ...proximo, heading: rumoVisual.avancar(Date.now()) };
        const anterior = quadroVisualRef.current;
        quadroVisualRef.current = quadro;
        if (quadro.progresso) progressoLinhaRef.current = quadro.progresso;
        headingRef.current = quadro.heading;
        if (!anterior || anterior.posicao.latitude !== quadro.posicao.latitude ||
            anterior.posicao.longitude !== quadro.posicao.longitude || anterior.heading !== quadro.heading ||
            anterior.progresso?.medidas !== quadro.progresso?.medidas ||
            anterior.progresso?.metros !== quadro.progresso?.metros) setQuadroVisual(quadro);
        seguirCamera(quadro, forcarCamera);
    }

    function cancelarAnimacaoVisual() {
        if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
        movimentoVisual.parar();
    }

    function animarParaNovaPosicao(posicao: LatLng, projecao: Projecao | null, rumo: number | null,
        leitura: Pick<AmostraValidada, 'ponto' | 'instante' | 'velocidade' | 'rumoSensor' | 'precisao'>, leituraIsolada = false) {
        const anterior = quadroVisualRef.current;
        const medidas = medidasRotaRef.current;
        const alvo = projecao && medidas ? quadroNaRota(medidas, metrosProjetados(medidas, projecao), rumo) :
            { posicao, heading: rumo, progresso: null };
        const limite = medidas?.acumuladas[paradasRef.current[0]?.indiceRota ?? -1] ?? Infinity;
        const agora = Date.now();
        rumoVisual.receber(agora, rumo, leitura, medidas, projecao);
        const atualizado = movimentoVisual.receber(anterior, alvo, leitura, agora, medidas, limite, leituraIsolada);
        if (atualizado.quadro) publicarQuadro(atualizado.quadro, !anterior);
        medirNavegacao('apresentacao', agora - leitura.instante);
        if (!atualizado.ativo || animFrameRef.current !== null) return;
        const passo = () => {
            animFrameRef.current = null;
            if (!montadoRef.current) return;
            const proximo = movimentoVisual.avancar(Date.now(), medidasRotaRef.current);
            if (!proximo) return;
            publicarQuadro(proximo.quadro);
            if (proximo.ativo) animFrameRef.current = requestAnimationFrame(passo);
        };
        animFrameRef.current = requestAnimationFrame(passo);
    }

    // A origem do snapshot é referência cadastral, não uma parada a concluir.
    // A van pode começar de onde estiver. O destino é o fim, não embarque.
    function quantidadeParadasEmbarque(paradas: ParadaNavegacao[]): number {
        return paradas.filter(parada => rotaRef.current.some(p =>
            p.chave === parada.chave && p.tipo !== 'ORIGEM' && p.tipo !== 'DESTINO'
        )).length;
    }

    function aplicarGeometria({ coordenadas, manobras, paradas, duracoes }: GeometriaAtiva) {
        limparResumoCompacto();
        // Receber uma polilinha não encerra um episódio sem orientação.
        confirmacaoGeometria.receber(Date.now());
        episodio.candidata(Date.now());
        medirNavegacao('geometria-candidata', 0);
        setTrajetoIncompativel(false);
        const mesmaParada = paradasRef.current[0]?.chave === paradas[0]?.chave;
        // Mantém a extrapolação física durante a troca de geometria; o progresso antigo perde validade pela identidade da rota.
        setCoordenadasRota(coordenadas);
        coordenadasRotaRef.current = coordenadas;
        medidasRotaRef.current = medirRota(coordenadas);
        histereseVisualRef.current.reset();
        progressoLinhaRef.current = null;
        const roteadas = paradas.filter(p => p.indiceRota >= 0);
        estimativaRef.current = duracoes?.length === roteadas.length && roteadas.every((p, i) => p === paradas[i]) &&
            duracoes.every(d => d === null || (Number.isFinite(d) && d >= 0))
            ? { duracoes, limites: roteadas.map(p => p.indiceRota) } : null;
        const quadro = quadroVisualRef.current;
        if (quadro) publicarQuadro({ ...quadro, progresso: null });
        manobrasRef.current = manobras;
        setManobraAtual(null);
        setDistanciaRestante(null); setEstimativaProxima(null);
        setEtaMinutos(null);
        paradasRef.current = paradas;
        indiceParadaVisualRef.current = null;
        indiceMinimoRef.current = 0;
        if (!mesmaParada) {
            chegadaRef.current = null;
            setChegada(null);
        }
        setProximaParada(paradas[0]?.nome || null);
        setParadasRestantes(quantidadeParadasEmbarque(paradas));
    }

    function guardarTrajetoEmMemoria() {
        const s = sessaoDirecoesRef.current, medidas = medidasRotaRef.current;
        if (!s || !medidas || !paradasRef.current.length) return;
        // A geometria parcial não pode ser restaurada como um roteiro integral.
        if (paradasRef.current.some(p => p.indiceRota < 0)) { limparGeometria(s); return; }
        const inicio = indiceMinimoRef.current;
        const paradas = paradasRef.current;
        const duracoes = estimativaRef.current?.duracoes.slice(-paradas.length) ?? paradas.map(() => null);
        guardarGeometria(s, assinaturaRef.current, ordemRevisaoRef.current, {
            coordenadas: medidas.coordenadas.slice(inicio),
            manobras: manobrasRef.current.filter(m => m.indiceRota >= inicio)
                .map(m => ({ ...m, indiceRota: m.indiceRota - inicio })),
            paradas: paradas.map(p => ({ ...p, indiceRota: p.indiceRota - inicio })),
            duracoes,
        });
    }

    function prepararParadas(pendentes: PontoNavegacao[]) {
        paradasRef.current = pendentes.map(p => ({ chave: p.chave, nome: p.nome,
            ponto: { latitude: p.latitude, longitude: p.longitude }, indiceRota: -1 }));
        setProximaParada(pendentes[0]?.nome ?? null);
        setParadasRestantes(pendentes.filter(p => p.tipo !== 'DESTINO').length);
    }

    function atualizarTrajetoPendente(pendentes: PontoNavegacao[], confirmadoEm: number) {
        limparResumoCompacto();
        const antes = paradasRef.current, medidas = medidasRotaRef.current;
        reiniciarRecalculoPrivado();
        const deslocamento = antes.length - pendentes.length;
        const restante = antes.slice(Math.max(0, deslocamento));
        const mesmoSufixo = medidas && deslocamento >= 0 && restante.length === pendentes.length &&
            (!restante.length || restante[0].indiceRota >= 0) &&
            restante.every((p, i) => p.chave === pendentes[i].chave &&
                p.ponto.latitude === pendentes[i].latitude && p.ponto.longitude === pendentes[i].longitude);
        chegadaRef.current = null; setChegada(null);
        setManobraAtual(null); setEstimativaProxima(null);
        const fix = posicaoUtilizavel();
        const inicioRestante = deslocamento > 0 ? antes[deslocamento - 1]?.indiceRota : indiceMinimoRef.current;
        const compativelEspacial = !fix || !restante.length || !!medidas &&
            posicaoCompativelComTrecho(medidas, inicioRestante ?? -1, restante[0].indiceRota, fix.ponto, fix.precisao);
        if (mesmoSufixo && compativelEspacial) {
            if (deslocamento > 0) {
                indiceMinimoRef.current = antes[deslocamento - 1].indiceRota;
                const quadro = quadroVisualRef.current;
                const metros = medidas.acumuladas[indiceMinimoRef.current];
                if (quadro && metros > (progressoLinhaRef.current?.metros ?? -1)) {
                    const progresso = quadroNaRota(medidas, metros, quadro.heading).progresso;
                    publicarQuadro({ ...quadro, progresso });
                }
            }
            paradasRef.current = restante.map((p,i) => ({ ...p, nome:pendentes[i].nome }));
            setProximaParada(pendentes[0]?.nome ?? null);
            setParadasRestantes(quantidadeParadasEmbarque(restante));
            if (!restante.length) {
                setCoordenadasRota([]); setDistanciaRestante(0); setEtaMinutos(0);
            }
            if (restante.length) guardarTrajetoEmMemoria();
            else if (sessaoDirecoesRef.current) limparGeometria(sessaoDirecoesRef.current);
            medirNavegacao('transicao-parada', Date.now() - confirmadoEm, 'ok');
            return;
        }
        if (sessaoDirecoesRef.current) limparGeometria(sessaoDirecoesRef.current);
        indiceParadaVisualRef.current = antes[0]?.indiceRota ?? indiceParadaVisualRef.current;
        prepararParadas(pendentes);
        cancelarAnimacaoVisual();
        medidasRotaRef.current = null;
        direcoesRef.current?.abort();
        estimativaRef.current = null; manobrasRef.current = [];
        setDistanciaRestante(null); setEstimativaProxima(null); setEtaMinutos(null);
        setTrajetoIncompativel(true);
        if (retentativaRef.current.falhas === 0) retentativaRef.current.liberadaEm = 0;
        solicitarRotaSeNecessaria('parada-confirmada');
    }

    function posicaoUtilizavel() {
        const fix = ultimaValidadaRef.current;
        return fix && fix.precisao <= PRECISAO_DIRECOES_METROS && Date.now() - fix.instante < GPS_EXPIRA_MS &&
            fix.instante <= Date.now() + 1000 ? fix : null;
    }

    function invalidarExecucao(execucao: ExecucaoRoteiro, error: unknown) {
        if (terminalRef.current || !montadoRef.current || execucaoRef.current !== execucao ||
            usuarioAtualRef.current !== execucao.usuarioId || escopoAtualRef.current !== chaveEscopo) return;
        encerrarCompacto();
        terminalRef.current=true;
        limparEstimativaRef.current?.();
        ++leituraOperacaoRef.current;
        execucaoRef.current=null; viagemAtivaRef.current=false; erroSnapshotRef.current=false;
        recarregarSnapshotRef.current=null;
        publisherRef.current?.cancel(); gpsRef.current?.remover();
        direcoesRef.current?.abort(); direcoesRef.current=null;
        controladoresAtivosRef.current.forEach(c=>c.abort()); controladoresAtivosRef.current.clear();
        limparRetentativaPrivada(); motivoPendenteRef.current=null; cancelarAnimacaoVisual();
        encerrarSessaoDirecoes(execucao); sessaoDirecoesRef.current=null;
        void pararPublicacaoNativa('VIAGEM',String(execucao.viagemId),apiAccountUid?.()).catch(()=>{});
        void AsyncStorage.removeItem(chaveCacheRoteiro('visitadas',execucao)).catch(()=>{});
        rotaRef.current=[]; paradasRef.current=[]; visitadosRef.current=new Set();
        coordenadasRotaRef.current=[]; medidasRotaRef.current=null; progressoLinhaRef.current=null;
        confirmandoParadaRef.current=false; setConfirmandoParada(false);
        setViagemAtiva(false); setPainelOperacional(null); setRota([]); setCoordenadasRota([]);
        setGaragem(null); setDestino(null); setManobraAtual(null); setProximaParada(null);
        setParadasRestantes(0); setDistanciaRestante(null); setEstimativaProxima(null); setEtaMinutos(null); setRecalculandoRota(false);
        setErroNavegacao(errorMessage(error)); setLoading(false);
        if(focadaRef.current)router.replace('/(tabs)/home');
        ciclo.encerrar();
    }

    // Directions e registros individuais podem retornar 404 por outros motivos.
    async function verificar404Execucao(error:unknown,execucao:ExecucaoRoteiro,signal?:AbortSignal) {
        const vigente=()=>!signal?.aborted && !terminalRef.current && montadoRef.current &&
            execucaoRef.current===execucao && usuarioAtualRef.current===execucao.usuarioId && escopoAtualRef.current===chaveEscopo;
        if ((error as {status?:number})?.status!==404 || !vigente()) return false;
        try {
            await conferirExecucaoAtual(execucao,signal);
            if(!vigente()) return false;
            await consultarSnapshotOperacional(execucao.viagemId,signal);
        } catch(probe) {
            if(vigente() && ((probe as {status?:number})?.status===404 || probe instanceof ExecucaoDesatualizada)) {
                invalidarExecucao(execucao,probe); return true;
            }
        }
        return false;
    }

    async function conferirExecucaoAtual(execucao: ExecucaoRoteiro, signal?: AbortSignal) {
        const status = await apiRequest<{ status: string; viagemId: number; sentido: string; modalidade?: string; rotaPublicaId?: number }>(
            `/rota/status-atual?turmaId=${execucao.turmaId}`, { signal }
        );
        if (status?.status !== 'ATIVA' || status.viagemId !== execucao.viagemId || status.sentido !== execucao.sentido ||
            (execucao.rotaPublicaId !== undefined
                ? status.modalidade !== 'PUBLICA' || status.rotaPublicaId !== execucao.rotaPublicaId
                : status.modalidade === 'PUBLICA')) {
            if (status?.status === 'INATIVA' || (status?.status === 'ATIVA' && Number.isSafeInteger(status.viagemId))) {
                throw new ExecucaoDesatualizada();
            }
            throw new Error('Não foi possível conferir a execução da viagem.');
        }
    }

    async function lerPainelAtual(execucao: ExecucaoRoteiro, signal?: AbortSignal): Promise<PainelParadas> {
        await conferirExecucaoAtual(execucao, signal);
        const painel = conclusoesOficiaisRef.current
            ? (await consultarSnapshotOperacional(execucao.viagemId, signal)).painel
            : await apiRequest<PainelParadas>(`/operacoes/VIAGEM/${execucao.viagemId}`, { signal });
        if (conclusoesOficiaisRef.current && painel?.paradasConcluidas === undefined) throw new Error('Conclusões oficiais indisponíveis.');
        if (!painel) throw new Error('Estado operacional indisponível.');
        if ((painel.ordemRevisao ?? 0) !== ordemRevisaoRef.current) throw new Error('Roteiro alterado. Aguarde a atualização oficial antes de confirmar.');
        conferirPainelParadas(rotaRef.current, painel, execucao.viagemId, execucao.sentido);
        return painel;
    }

    function tentarGpsNativo() {
        const execucao = execucaoRef.current;
        if (terminalRef.current || !execucao || !viagemAtivaRef.current || !appAtivoRef.current) return;
        const id = String(execucao.viagemId);
        if (publicacaoNativaVigente('VIAGEM', id) || tentativaGpsNativoRef.current === id) return;
        tentativaGpsNativoRef.current = id;
        void iniciarPublicacaoNativa('VIAGEM', id).then(iniciou => {
            if (execucaoRef.current !== execucao || !montadoRef.current) return;
            if (iniciou) { publisherRef.current?.cancel(); setAvisoGpsSegundoPlano(null); }
            else tentativaGpsNativoRef.current = null;
        }).catch(error => {
            if (execucaoRef.current === execucao && montadoRef.current)
                setAvisoGpsSegundoPlano(errorMessage(error, 'GPS em segundo plano indisponível.'));
        });
    }
    useEffect(() => {
        if (viagemAtiva && rota.length > 1 && permissaoGps === 'precisa') tentarGpsNativo();
    }, [viagemAtiva, rota.length, permissaoGps]);

    async function atualizarOperacao(signal: AbortSignal) {
        const execucao = execucaoRef.current;
        if (terminalRef.current || !execucao || confirmandoParadaRef.current) return;
        const leitura = ++leituraOperacaoRef.current;
        let reconciliando = false;
        try {
            await conferirExecucaoAtual(execucao, signal);
            const { painel, pontos } = await consultarSnapshotOperacional(execucao.viagemId, signal);
            const revisao = painel.ordemRevisao!;
            const revisou = revisao !== ordemRevisaoRef.current;
            conferirPainelParadas(pontos, painel, execucao.viagemId, execucao.sentido);
            if (signal.aborted || !montadoRef.current || execucao !== execucaoRef.current ||
                leitura !== leituraOperacaoRef.current || confirmandoParadaRef.current) return;
            if (conclusoesOficiaisRef.current && painel.paradasConcluidas === undefined) throw new Error('Conclusões oficiais indisponíveis.');
            conclusoesOficiaisRef.current = painel.paradasConcluidas !== undefined;
            setPainelOperacional(painel);
            const sentidoPrivado = execucao.privadaConfirmada ? execucao.sentido : undefined;
            const confirmacao = sentidoPrivado ? 'OPERACIONAL' : 'MOTORISTA';
            const assinatura = assinaturaRoteiro(execucao, pontos);
            const validas = restaurarConclusoes({
                confirmacao, assinatura,
                chaves: Array.from(visitadosRef.current)
            }, assinatura, pontos, painel, sentidoPrivado);
            const mudouSnapshot = revisou || assinatura !== assinaturaRef.current;
            const mudou = mudouSnapshot || validas.size !== visitadosRef.current.size || [...validas].some(chave => !visitadosRef.current.has(chave));
            if (mudou) {
                const recebidoEm = Date.now();
                confirmandoParadaRef.current = true; setConfirmandoParada(true); reconciliando = true;
                const avancou = validas.size > visitadosRef.current.size;
                const pendentes = pontos.filter(p => p.tipo !== 'ORIGEM' && !validas.has(p.chave));
                // O snapshot do servidor é autoritativo. A indisponibilidade
                // do cache local não pode impedir uma nova revisão de entrar em uso.
                visitadosRef.current = validas;
                if (mudouSnapshot) {
                    // Geometria da revisão anterior não representa mais o roteiro oficial.
                    coordenadasRotaRef.current=[];setCoordenadasRota([]);medidasRotaRef.current=null;
                    progressoLinhaRef.current=null;cancelarAnimacaoVisual();
                    if(quadroVisualRef.current)publicarQuadro({...quadroVisualRef.current,progresso:null});
                    ordemRevisaoRef.current = revisao;
                    assinaturaRef.current = assinatura;
                    rotaRef.current = pontos; setRota(pontos);
                }
                setFeedbackParada(revisou ? 'Roteiro das paradas atualizado.' : avancou ? 'Confirmação registrada.' :
                    'Registro operacional alterado. A parada voltou a ficar pendente.');
                atualizarTrajetoPendente(pendentes, recebidoEm);
                try {
                    await AsyncStorage.setItem(chaveCacheRoteiro('visitadas', execucao), JSON.stringify({
                        confirmacao, assinatura, chaves: Array.from(validas), gravadoEm: Date.now(),
                    }));
                } catch {
                    if (montadoRef.current && execucao === execucaoRef.current && leitura === leituraOperacaoRef.current)
                        setFeedbackParada('Roteiro atualizado. Não foi possível salvar o progresso local para uma próxima abertura.');
                }
            } else if (!medidasRotaRef.current) solicitarRotaSeNecessaria(null);
        } catch (error) {
            if (!signal.aborted && montadoRef.current && execucao === execucaoRef.current && leitura === leituraOperacaoRef.current) {
                setPainelOperacional(null);
                if ((error as {status?:number})?.status===404) { invalidarExecucao(execucao,error); return; }
                if (error instanceof ExecucaoDesatualizada) {
                    void pararPublicacaoNativa('VIAGEM', String(execucao.viagemId)).catch(() => {});
                    encerrarSessaoDirecoes(execucao);
                    encerrarCompacto();
                    execucaoRef.current = null;
                    viagemAtivaRef.current = false;
                    setViagemAtiva(false);
                    direcoesRef.current?.abort();
                    publisherRef.current?.cancel();
                    cancelarAnimacaoVisual();
                    medidasRotaRef.current = null;
                    progressoLinhaRef.current = null;
                    paradasRef.current = [];
                    setCoordenadasRota([]);
                    setManobraAtual(null);
                    setProximaParada(null);
                    setParadasRestantes(0);
                    setDistanciaRestante(null); setEstimativaProxima(null);
                    setEtaMinutos(null);
                    rotaRef.current = [];
                    setRota([]);
                    setGaragem(null);
                    setDestino(null);
                    setErroNavegacao(error.message);
                    gpsRef.current?.remover();
                    if(focadaRef.current)router.replace('/(tabs)/home');
                    ciclo.encerrar();
                } else setFeedbackParada(mensagemErroOperacao(error, 'consulta'));
            }
        } finally {
            if (reconciliando) {
                confirmandoParadaRef.current = false;
                if (montadoRef.current) setConfirmandoParada(false);
            }
        }
    }
    useSessionPolling(atualizarOperacao, 10000, !loading && viagemAtiva && user?.id ? `${user.id}:${viagemIdRef.current}` : false, true, undefined, emPip);

    function abrirConfiguracoesPassageiros() {
        if (!execucaoRef.current || confirmandoParadaRef.current || encerrandoRef.current) return;
        chegadaRef.current = null; setChegada(null);
        router.push({ pathname: '/controle-viagem', params: { tipo: 'VIAGEM', id: String(execucaoRef.current.viagemId), turmaId: String(execucaoRef.current.turmaId) } });
    }

    // IDA confirma embarque; VOLTA privada confirma diretamente a entrega.
    async function confirmarPessoaNoMapa(chave: string, alunoId: number, ausencia = false) {
        const execucao = execucaoRef.current;
        if (!execucao?.privadaConfirmada || confirmandoParadaRef.current || encerrandoRef.current ||
            !onlineRef.current || paradasRef.current[0]?.chave !== chave) return;
        const ponto = rotaRef.current.find(p => p.chave === chave);
        if (!ponto?.passageiros.some(p => p.id === alunoId)) return;
        confirmandoParadaRef.current = true; setConfirmandoParada(true); setFeedbackParada('');
        const leitura = ++leituraOperacaoRef.current;
        const controller=new AbortController(); controladoresAtivosRef.current.add(controller);
        try {
            const painel = await lerPainelAtual(execucao,controller.signal);
            if (!montadoRef.current || !focadaRef.current || execucao !== execucaoRef.current ||
                leitura !== leituraOperacaoRef.current || paradasRef.current[0]?.chave !== chave || !onlineRef.current) return;
            const registro = painel.registros.find(r => r.alunoId === alunoId);
            const embarque = execucao.sentido === 'IDA';
            if (registro && (registro.estado === 'AGUARDANDO' || (!ausencia && !embarque && registro.estado === 'EMBARCADO'))) {
                await alterarEstadoOperacional('VIAGEM', String(execucao.viagemId), registro, true,
                    ausencia ? 'NAO_EMBARCOU' : embarque ? 'EMBARCADO' : 'DESEMBARCADO',undefined,controller.signal,
                    conclusoesOficiaisRef.current && ponto.tipo !== 'DESTINO'
                        ? {revisaoRoteiro:ordemRevisaoRef.current,chaveParada:chave} : undefined);
            }
        } catch (error) {
            if (await verificar404Execucao(error,execucao,controller.signal)) return;
            if (montadoRef.current && execucao===execucaoRef.current) setErroRede(mensagemErroOperacao(error));
        } finally {
            controladoresAtivosRef.current.delete(controller);
            if(execucao===execucaoRef.current && leitura===leituraOperacaoRef.current){
                confirmandoParadaRef.current = false;
                if (montadoRef.current) setConfirmandoParada(false);
            }
        }
        if (montadoRef.current && focadaRef.current && execucao === execucaoRef.current)
            await atualizarOperacao(new AbortController().signal);
    }

    async function registrarParadaVisitada(chave: string) {
        if (confirmandoParadaRef.current) return;
        const execucao = execucaoRef.current;
        const parada = paradasRef.current[0];
        if (!execucao || !parada || parada.chave !== chave) return;
        const ponto = rotaRef.current.find(p => p.chave === chave);
        if (!ponto) return;

        const destinoVoltaManual =
            execucao.privadaConfirmada &&
            ((execucao.sentido === 'VOLTA' && ponto.tipo === 'DESTINO') ||
                (conclusoesOficiaisRef.current && ponto.tipo !== 'DESTINO' && ponto.passageiros.length > 0));

        confirmandoParadaRef.current = true;
        setConfirmandoParada(true); setFeedbackParada('');
        const leitura = ++leituraOperacaoRef.current;
        const controller=new AbortController(); controladoresAtivosRef.current.add(controller);
        try {
            if (!onlineRef.current) throw new Error('Conecte-se para conferir a operação antes de concluir.');
            if (!destinoVoltaManual && !chegadaAtual(chegadaRef.current, chave, Date.now())) throw new Error('Aguardando chegada com GPS preciso e recente.');
            setPainelOperacional(null);
            const painel = await lerPainelAtual(execucao,controller.signal);
            if (!montadoRef.current || !focadaRef.current || leitura !== leituraOperacaoRef.current ||
                execucao !== execucaoRef.current || paradasRef.current[0]?.chave !== chave) return;
            setPainelOperacional(painel);
            const sentidoPrivado = execucao.privadaConfirmada ? execucao.sentido : undefined;
            const confirmacao = sentidoPrivado ? 'OPERACIONAL' : 'MOTORISTA';
            const impedimento = impedimentoConclusao(ponto, painel, sentidoPrivado);
            if (impedimento) throw new Error(impedimento);
            const prefixo = restaurarConclusoes({
                confirmacao, assinatura: assinaturaRef.current,
                chaves: Array.from(visitadosRef.current)
            }, assinaturaRef.current, rotaRef.current, painel, sentidoPrivado, false);
            if (prefixo.size !== visitadosRef.current.size) throw new Error('Uma parada anterior voltou a ficar pendente. Atualize o controle da viagem.');
            if (!onlineRef.current || (!destinoVoltaManual && !chegadaAtual(chegadaRef.current, chave, Date.now()))) {
                throw new Error('A conexão ou a chegada mudou durante a consulta. Confira antes de concluir.');
            }
            let chaves = [...visitadosRef.current, chave];
            if (conclusoesOficiaisRef.current) {
                const revisao = ordemRevisaoRef.current;
                const resultado = await registrarConclusaoOficial(execucao.viagemId, revisao, chave, true,controller.signal);
                if (!montadoRef.current || execucao !== execucaoRef.current || leitura !== leituraOperacaoRef.current ||
                    revisao !== ordemRevisaoRef.current) return;
                conferirPainelParadas(resultado.pontos, resultado.painel, execucao.viagemId, execucao.sentido);
                if (assinaturaRoteiro(execucao, resultado.pontos) !== assinaturaRef.current)
                    throw new Error('Roteiro mudou. Atualize antes de avançar.');
                chaves = [...restaurarConclusoes(null, assinaturaRef.current, resultado.pontos, resultado.painel, sentidoPrivado)];
                setPainelOperacional(resultado.painel);
            }
            // Em servidor atualizado, o cache é apenas uma cópia da confirmação oficial.
            const gravacao = AsyncStorage.setItem(chaveCacheRoteiro('visitadas', execucao), JSON.stringify({
                confirmacao, assinatura: assinaturaRef.current, chaves, gravadoEm: Date.now(),
            }));
            if (conclusoesOficiaisRef.current) await gravacao.catch(() => {});
            else await gravacao;
            if (!montadoRef.current || execucao !== execucaoRef.current || paradasRef.current[0]?.chave !== chave) return;
            visitadosRef.current = new Set(chaves);
            direcoesRef.current?.abort();
            atualizarTrajetoPendente(rotaRef.current.filter(p => p.tipo !== 'ORIGEM' && !visitadosRef.current.has(p.chave)), Date.now());
            setFeedbackParada(`Parada concluída: ${ponto.nome}.`);
        } catch (error) {
            if (await verificar404Execucao(error,execucao,controller.signal)) return;
            if (montadoRef.current && execucao === execucaoRef.current) setFeedbackParada(mensagemErroOperacao(error,'consulta'));
        } finally {
            controladoresAtivosRef.current.delete(controller);
            if(execucao===execucaoRef.current && leitura===leituraOperacaoRef.current){
                confirmandoParadaRef.current = false;
                if (montadoRef.current) setConfirmandoParada(false);
            }
        }
    }

    useEffect(() => {
        montadoRef.current = true;
        terminalRef.current=false;
        if (!user?.id || !navegacaoCompacta.adquirir(donoCompacto.current,user.id)) {
            setMapaDuplicado(true);setLoading(false);return;
        }
        setMapaDuplicado(false);
        navegacaoCompacta.atualizar(donoCompacto.current,{emMapa:focadaRef.current});
        let ativo = true;
        let timerSinal: ReturnType<typeof setTimeout> | undefined;
        let timerVisual: ReturnType<typeof setTimeout> | undefined;
        let instanteVisual = -Infinity;
        let ultimaEnviada = 0;
        let ultimoDiagnostico: { motivo: MotivoOrientacao; instante: number } | null = null;
        const motor = criarMotorNavegacao();
        const projecaoDegradada = criarProjecaoGpsDegradado();
        let posicaoEstimada: LatLng | null = null;
        let quadroEstimadoId: number | null = null;
        let validadeEstimada: ReturnType<typeof setTimeout> | undefined;
        let retomandoMarcador = false;

        function pararQuadrosEstimados() {
            if (quadroEstimadoId !== null) cancelAnimationFrame(quadroEstimadoId);
            quadroEstimadoId = null;
        }

        function limparMarcadorEstimado() {
            clearTimeout(validadeEstimada);
            pararQuadrosEstimados();
            posicaoEstimada = null;
            retomandoMarcador = false;
            if (ativo) setMarcadorEstimado(null);
        }

        function limparEstimativa() {
            limparMarcadorEstimado();
            projecaoDegradada.limpar();
        }
        limparEstimativaRef.current = limparEstimativa;

        function podeEstimar() {
            return ativo && appAtivoRef.current && focadaRef.current && viagemAtivaRef.current &&
                !!execucaoRef.current && !terminalRef.current && escopoAtualRef.current === chaveEscopo;
        }

        function moverMarcadorEstimado(destino: LatLng | null) {
            pararQuadrosEstimados();
            retomandoMarcador = destino === null;
            let ultimoQuadro = Date.now();
            const passo = () => {
                quadroEstimadoId = null;
                const alvo = destino ?? quadroVisualRef.current?.posicao;
                if (!podeEstimar() || !posicaoEstimada || !alvo) { limparMarcadorEstimado(); return; }
                const agora = Date.now();
                const segundos = Math.min(0.05, Math.max(0, (agora - ultimoQuadro) / 1000));
                ultimoQuadro = agora;
                const distancia = distanciaMetros(posicaoEstimada, alvo);
                const limite = (retomandoMarcador ? 35 : 25) * segundos;
                if (retomandoMarcador && distancia <= 0.5) { limparMarcadorEstimado(); return; }
                const proporcao = distancia > 0 ? Math.min(1, limite / distancia) : 1;
                posicaoEstimada = interpolarPosicaoVisual(posicaoEstimada, alvo, proporcao);
                setMarcadorEstimado({ ponto: posicaoEstimada, expirado: false });
                if (retomandoMarcador || proporcao < 1) quadroEstimadoId = requestAnimationFrame(passo);
            };
            quadroEstimadoId = requestAnimationFrame(passo);
        }

        function estimarMarcador(loc: LocationObject, ponto: LatLng, agora: number) {
            if (!podeEstimar()) return;
            const medidas = medidasRotaRef.current;
            const fim = paradasRef.current[0]?.indiceRota ?? -1;
            const inicio = indiceMinimoRef.current;
            const rumo = loc.coords.heading;
            const estimativa = projecaoDegradada.estimar({
                ponto, instante: loc.timestamp, precisao: loc.coords.accuracy ?? Infinity,
                velocidade: loc.coords.speed, rumo: rumo !== null && Number.isFinite(rumo) && rumo >= 0 && rumo < 360 ? rumo : null,
            }, agora, medidas && fim > inicio ? { medidas, inicio, fim } : null);
            if (!estimativa) return;
            posicaoEstimada ??= quadroVisualRef.current?.posicao ?? null;
            if (!posicaoEstimada) return;
            moverMarcadorEstimado(estimativa);
            clearTimeout(validadeEstimada);
            const idade = agora - loc.timestamp;
            validadeEstimada = setTimeout(() => {
                pararQuadrosEstimados();
                if (posicaoEstimada) setMarcadorEstimado({ ponto: posicaoEstimada, expirado: true });
                validadeEstimada = setTimeout(limparMarcadorEstimado, GPS_VISUAL_EXPIRA_MS - GPS_EXPIRA_MS);
            }, GPS_EXPIRA_MS - idade);
        }

        const sentidoSolicitado = (sentido as Sentido) || 'ida';
        const publisher = createPositionSender(user?.id || '', () => ({
            userId: usuarioAtualRef.current, viagemId: execucaoRef.current?.viagemId ?? null, online: onlineRef.current,
            active: viagemAtivaRef.current && appAtivoRef.current && continuarNavegacao() && !encerrandoRef.current, mounted: montadoRef.current,
        }));
        publisherRef.current = publisher;

        setLoading(true);
        setGaragem(null);
        setDestino(null);
        setRota([]);
        rotaRef.current = [];
        viagemAtivaRef.current = false;
        setViagemAtiva(false);
        reiniciarExecucao();

        let consultandoSnapshot = false;
        function consultarSnapshot() {
            if (!ativo || terminalRef.current || consultandoSnapshot || escopoAtualRef.current!==chaveEscopo) return;
            consultandoSnapshot = true;
            erroSnapshotRef.current = false;
            setLoading(true);
            setErroNavegacao(null);
            void carregarGaragemERota(sentidoSolicitado, () => ativo && !terminalRef.current && escopoAtualRef.current===chaveEscopo).finally(() => {
                consultandoSnapshot = false;
            });
        }
        recarregarSnapshotRef.current = consultarSnapshot;
        consultarSnapshot();

        function reiniciarExecucao() {
            rumoVisual.reset();
            limparEstimativa();
            erroSnapshotRef.current = false;
            tentativaGpsNativoRef.current = null;
            setAvisoGpsSegundoPlano(null);
            visitadosRef.current = new Set();
            assinaturaRef.current = '';
            conclusoesOficiaisRef.current = false;
            ordemRevisaoRef.current = 0; ultimaRecuperacaoParadaRef.current = null; ultimoBloqueioDirecoesRef.current = null; setTrajetoIncompativel(false);
            setCoordenadasRota([]);
            coordenadasRotaRef.current = [];
            medidasRotaRef.current = null;
            estimativaRef.current = null;
            retentativaRef.current = { liberadaEm: 0, falhas: 0 };
            contextoInvalidoRef.current = null;
            ultimaCameraRef.current = -Infinity;
            perfilCameraRef.current=null;velocidadeCameraRef.current=0;distanciaCameraRef.current=null;
            historicoRef.current={trechos:[],ultimo:null};setHistorico(historicoRef.current);
            histereseVisualRef.current.reset();alternativaRef.current=null;
            mudarModoCamera('ACOMPANHAMENTO');
            retomadaCameraAteRef.current = -Infinity;
            ultimoQuadroCameraRef.current = null;
            quadroVisualRef.current = null;
            progressoLinhaRef.current = null;
            headingRef.current = null;
            ultimaValidadaRef.current = null;
            ultimoGpsCameraRef.current = null;
            ultimoRumoConfiavelRef.current = null;
            rumoDirecoesRef.current = null;
            chaveDesvioRef.current = null;
            reiniciarRecalculoPrivado();
            motivoPendenteRef.current = null;
            erroDirecoesRef.current = false;
            sessaoDirecoesRef.current = null;
            setOrcamentoEsgotado(false);
            setEstadoGps('buscando');
            setOrientacaoEstimada(false);
            setMotivoOrientacao('sem-geometria');
            setAquisicaoGps('buscando');
            setPermissaoGps(null);
            setQualidadeVisual('atual');
            setQuadroVisual(null);
            paradasRef.current = [];
            indiceParadaVisualRef.current = null;
            indiceMinimoRef.current = 0;
            setProximaParada(null);
            setParadasRestantes(0);
            execucaoRef.current = null;
            chegadaRef.current = null; setChegada(null);
            setPainelOperacional(null); setFeedbackParada(''); setAlteracoesAbertas(false);
            setErroNavegacao(null);
            setManobraAtual(null);
            setEtaMinutos(null);
            setDistanciaRestante(null); setEstimativaProxima(null);
        }

        function perderSinal() {
            fixSegundoPlanoRef.current=-Infinity;
            limparResumoCompacto();
            if (execucaoRef.current) episodio.degradar(Date.now());
            setEstimativaProxima(null);
            rumoVisual.manter(Date.now());
            historicoRef.current={...historicoRef.current,ultimo:null};
            ultimaValidadaRef.current = null;
            ultimoRumoConfiavelRef.current = null;
            rumoDirecoesRef.current = null;
            chaveDesvioRef.current = null;
            detectorRecalculo.interromperFixes();
            recuperacao.interromper();
            chegadaRef.current = null;
            setChegada(null);
            setEstadoGps('buscando');
            setOrientacaoEstimada(false);
            setMotivoOrientacao('sem-geometria');
            if (quadroVisualRef.current) setQualidadeVisual('ultima');
            // Ao perder o fix operacional, preserve o centro físico; nunca use origem ou cache.
            if(ultimoGpsCameraRef.current&&modoCameraRef.current==='ACOMPANHAMENTO'&&ultimoQuadroCameraRef.current)
                seguirCamera(ultimoQuadroCameraRef.current,false,false);
            setVelocidadeAtual(0);
            setDistanciaRestante(null); setEstimativaProxima(null);
            setEtaMinutos(null);
            setManobraAtual(null);
        }

        function expirarMarcador(instante: number, agora: number) {
            instanteVisual = instante;
            clearTimeout(timerVisual);
            timerVisual = setTimeout(() => {
                cancelarAnimacaoVisual();
                quadroVisualRef.current = null;
                setQuadroVisual(null);
            }, Math.max(0, GPS_VISUAL_EXPIRA_MS - Math.max(0, agora - instante)));
        }

        function receber(loc: LocationObject, fonte: FonteGps, permissao: PermissaoGps) {
            if(!ativo || terminalRef.current || escopoAtualRef.current!==chaveEscopo) return 'rejeitada' as const;
            const agora = Date.now();
            const idade = agora - loc.timestamp;
            const visual = avaliarAmostraVisual(loc, agora);
            if (typeof visual === 'string') {
                medirNavegacao('amostra', idade, visual, fonte);
                return 'rejeitada';
            }
            const restricao = permissao === 'aproximada' ? 'permissao-aproximada' :
                fonte === 'cache' ? 'somente-cache' : visual.limite;
            if (restricao) {
                if (restricao !== 'somente-cache') recuperacao.interromper();
                if (restricao === 'precisao-baixa' || restricao === 'precisao-invalida') detectorRecalculo.interromperFixes();
                const fixAtual = ultimaValidadaRef.current;
                // Um retorno tardio de uma fonte alternativa não substitui a leitura atual.
                if (instanteVisual <= agora + 1000 && loc.timestamp <= instanteVisual) {
                    medirNavegacao('amostra', idade, loc.timestamp === instanteVisual ? 'duplicada' : 'fora-de-ordem', fonte);
                    return 'rejeitada';
                }
                medirNavegacao('amostra', idade, restricao, fonte);
                if (restricao === 'precisao-baixa' && fonte === 'assinatura' && permissao === 'precisa')
                    estimarMarcador(loc, visual.ponto, agora);
                if (fixAtual && agora - fixAtual.instante < GPS_EXPIRA_MS) return 'visual';
                setQualidadeVisual(visual.limite === 'futura' ? 'horario' :
                    fonte === 'cache' || idade >= GPS_EXPIRA_MS ? 'ultima' : 'imprecisa');
                setEstadoGps('degradado');
                if ((loc.coords.accuracy ?? 0) > PRECISAO_MOTOR_METROS) return 'visual';
                animarParaNovaPosicao(visual.ponto, null, null, {
                    ponto: visual.ponto, instante: loc.timestamp, velocidade: null, rumoSensor: null,
                    precisao: loc.coords.accuracy ?? Infinity,
                }, true);
                expirarMarcador(loc.timestamp, agora);
                return 'visual';
            }
            const medidas = medidasRotaRef.current, parada = paradasRef.current[0];
            const janela = medidas && parada && parada.indiceRota >= 0
                ? { medidas, inicio: indiceMinimoRef.current, fim: parada.indiceRota } : null;
            const resultado = motor.processar(loc, agora, janela);
            if (typeof resultado === 'string') {
                if (resultado === 'salto') { detectorRecalculo.interromperFixes(); recuperacao.interromper(); }
                medirNavegacao('amostra', idade, resultado, fonte);
                return 'rejeitada';
            }
            const { amostra, pontoFiltrado, movimento, projecao, estado, desvio, desvioEvidente, evidenciasDesde,
                orientacao, motivoOrientacao, distanciaLateral, anguloComVia, rumoDirecoes } = resultado;
            if (!ultimoDiagnostico || ultimoDiagnostico.motivo !== motivoOrientacao || agora - ultimoDiagnostico.instante >= 5000) {
                medirNavegacao('confianca', idade, motivoOrientacao, fonte, {
                    precisaoM: amostra.precisao, lateralM: distanciaLateral, angulo: anguloComVia,
                    velocidadeKmh: (movimento.velocidade ?? 0) * 3.6, orientacaoEstimada: orientacao?.aproximada ?? false,
                });
                ultimoDiagnostico = { motivo: motivoOrientacao, instante: agora };
            }
            medirNavegacao('amostra', idade, 'ok', fonte);
            expirarMarcador(amostra.instante, agora);
            setQualidadeVisual(estado === 'degradado' || orientacao?.aproximada ? 'imprecisa' : 'atual');
            const leituraIsolada = fonte === 'leitura-atual' && !ultimaValidadaRef.current;
            ultimaValidadaRef.current = amostra;
            projecaoDegradada.ancorar(amostra.ponto, amostra.instante);
            registrarGpsCamera(amostra.ponto,amostra.instante);
            ultimoRumoConfiavelRef.current = movimento.emMovimento ? movimento.rumo : null;
            rumoDirecoesRef.current = { instante: amostra.instante, rumo: rumoDirecoes };
            clearTimeout(timerSinal);
            timerSinal = setTimeout(perderSinal, Math.max(0, GPS_EXPIRA_MS - (agora - amostra.instante)));
            setEstadoGps(estado);
            setMotivoOrientacao(motivoOrientacao);
            setOrientacaoEstimada(orientacao?.aproximada ?? false);
            const velocidadeKmh = (movimento.velocidade ?? 0) * 3.6;
            setVelocidadeAtual(Math.round(velocidadeKmh));
            velocidadeCameraRef.current=velocidadeKmh;
            distanciaCameraRef.current=parada?distanciaMetros(amostra.ponto,parada.ponto):null;
            if (execucaoRef.current && viagemAtivaRef.current) {
                const confirmado = medidas && projecao && estado === 'alinhado' && motivoOrientacao === 'alinhado' &&
                    !desvio && projecao.distancia <= Math.min(15, Math.max(6, amostra.precisao))
                    ? quadroNaRota(medidas, metrosProjetados(medidas, projecao), null).progresso : null;
                const h = adicionarHistoricoViario(historicoRef.current, amostra, confirmado);
                if (h !== historicoRef.current) { historicoRef.current = h; setHistorico(h); }
            }
            if (parada && focadaRef.current && appAtivoRef.current && fonte !== 'segundo-plano') {
                chegadaRef.current = atualizarChegada(chegadaRef.current, parada.chave, distanciaMetros(amostra.ponto, parada.ponto),
                    amostra.precisao, amostra.velocidade === null ? Infinity : amostra.velocidade * 3.6, amostra.instante, agora);
                setChegada(chegadaRef.current);
            }
            const naTrajetoria = estado !== 'fora' && estado !== 'contramao' && motivoOrientacao !== 'desvio-lateral';
            if (appAtivoRef.current && focadaRef.current) animarParaNovaPosicao(naTrajetoria ? pontoFiltrado : amostra.ponto,
                histereseVisualRef.current.avaliar(!!projecao, naTrajetoria) ? projecao : null,
                movimento.rumo, { ...amostra, velocidade: movimento.velocidade }, leituraIsolada);
            if (posicaoEstimada && !retomandoMarcador) {
                clearTimeout(validadeEstimada);
                moverMarcadorEstimado(null);
            }

            let temDistancia = false, temEta = false, temManobra = false;
            let resumoFix: ResumoCompacto | null = null;
            if (medidas && orientacao && parada) {
                const metros = orientacao.metros;
                const completo = paradasRef.current.every(p => p.indiceRota >= 0);
                const restante = Math.max(0, medidas.acumuladas.at(-1)! - metros);
                temDistancia = completo;
                setDistanciaRestante(completo ? restante : null);
                const estimativa = estimativaRef.current;
                const segundos = estimativa && estimarSegundosRestantes(estimativa.duracoes, estimativa.limites, medidas.acumuladas, metros);
                const fimProxima = medidas.acumuladas[parada.indiceRota];
                const indiceDuracao = estimativa?.limites.indexOf(parada.indiceRota, Math.max(0, estimativa.limites.length - paradasRef.current.filter(p => p.indiceRota >= 0).length)) ?? -1;
                const segundosProxima = estimativa && indiceDuracao >= 0 && estimativa.duracoes[indiceDuracao] !== null
                    ? estimarSegundosRestantes(estimativa.duracoes.slice(0, indiceDuracao + 1), estimativa.limites.slice(0, indiceDuracao + 1), medidas.acumuladas, metros) : null;
                setEstimativaProxima(!completo && Number.isFinite(fimProxima) ? {
                    distancia: Math.max(0, fimProxima - metros), eta: segundosProxima === null ? null : Math.ceil(segundosProxima / 60),
                } : null);
                temDistancia = completo || Number.isFinite(fimProxima);
                temEta = completo ? segundos !== null : segundosProxima !== null;
                setEtaMinutos(!completo || segundos === null ? null : Math.ceil(segundos / 60));
                const inicio = indiceMinimoRef.current;
                const manobra = manobrasRef.current.find(m => m.indiceRota >= inicio && m.indiceRota <= parada.indiceRota &&
                    (!m.tipo.startsWith('arrive') || m.indiceRota !== inicio || inicio === parada.indiceRota) &&
                    medidas.acumuladas[m.indiceRota] >= metros - 5) ?? null;
                temManobra = manobra !== null;
                setManobraAtual(manobra);
                if (manobra && motivoOrientacao === 'alinhado' && !desvio && estado === 'alinhado') {
                    const indiceOficial=rotaRef.current.findIndex(p=>p.chave===parada.chave);
                    const numero=rotaRef.current.slice(0,indiceOficial+1).filter(p=>p.tipo!=='ORIGEM').length;
                    const paradaOficial=rotaRef.current[indiceOficial]?.tipo==='DESTINO'?'Destino oficial':numero>0?'Parada oficial '+numero:'Próxima parada oficial';
                    resumoFix={paradaOficial,instrucao:textoManobra(manobra.tipo),distanciaManobra:Math.max(0,medidas.acumuladas[manobra.indiceRota]-metros),
                        eta:segundosProxima===null?null:Math.ceil(segundosProxima/60),
                        destinoEta:'parada',paradasRestantes:paradasRef.current.length,online:onlineRef.current,validoAte:amostra.instante+GPS_EXPIRA_MS};
                }
            } else {
                setDistanciaRestante(null); setEstimativaProxima(null);
                setEtaMinutos(null);
                setManobraAtual(null);
            }

            // Preservar a confirmação conservadora da main, incluindo orientação lenta validada.
            const orientacaoAtual = !!orientacao && (motivoOrientacao === 'alinhado' || motivoOrientacao === 'estimado');
            const tempoConfirmacao = confirmacaoGeometria.avaliar(amostra.instante,
                orientacaoAtual && !desvio && estado !== 'fora' && estado !== 'contramao', agora);
            if (tempoConfirmacao !== null) medirNavegacao('orientacao-restaurada', tempoConfirmacao);
            if (execucaoRef.current && parada) {
                const coerente = orientacaoAtual && !desvio && estado !== 'fora' && estado !== 'contramao' &&
                    temDistancia && temEta && temManobra;
                const concluido = episodio.avaliar(amostra.instante, coerente, agora);
                const saude = episodio.atual(agora);
                setRecuperacaoPersistente(saude.perdaMs >= 8000);
                if (concluido) {
                    medirNavegacao('episodio-restaurado', concluido.perdaMs, 'ok', fonte, {
                        tentativasEpisodio: concluido.tentativas, primeiraTentativaMs: concluido.primeiraTentativaMs,
                        temDistancia, temEta, temManobra,
                    });
                    // Se o próprio GPS recuperou orientação, não gastar outra
                    // consulta automática pendente. Preservar ações oficiais/manuais.
                    const motivo = retentativaPrivadaRef.current?.motivo ?? motivoPendenteRef.current;
                    if (motivo === 'recuperacao' || motivo === 'fora' || motivo === 'contramao' || motivo === 'resposta-obsoleta') {
                        limparRetentativaPrivada();
                        if (motivoPendenteRef.current === 'resposta-obsoleta') motivoPendenteRef.current = null;
                        erroDirecoesRef.current = false;
                    }
                }
            }

            if (!execucaoRef.current?.privadaConfirmada && desvio) setTrajetoIncompativel(true);
            else if (orientacao && medidas) setTrajetoIncompativel(false);
            if (!execucaoRef.current?.privadaConfirmada && desvio && evidenciasDesde !== null && chaveDesvioRef.current !== evidenciasDesde) {
                chaveDesvioRef.current = evidenciasDesde;
                medirNavegacao('desvio', agora - evidenciasDesde, desvio);
            }
            const pedido = recalculoOrigemRef.current;
            const rumo = ultimoRumoConfiavelRef.current;
            if (!execucaoRef.current?.privadaConfirmada && desvioEvidente && pedido && rumo !== null && pedido.rumo !== null &&
                diferencaAngular(rumo, pedido.rumo) > 100 && distanciaMetros(amostra.ponto, pedido.ponto) > 12) {
                rearmarConsulta();
                direcoesRef.current?.abort();
            }
            if (execucaoRef.current?.privadaConfirmada) {
                const { evento, novo } = detectorRecalculo.avaliar(amostra, janela, movimento);
                eventoRecalculoRef.current = evento?.desde;
                if (novo && evento) {
                    setTrajetoIncompativel(true);
                    setManobraAtual(null);
                    medirNavegacao('desvio', 0, evento.tipo);
                }
                const retentativa = retentativaPrivadaRef.current;
                if (retentativa?.evento !== undefined && retentativa.evento !== evento?.desde)
                    limparRetentativaPrivada();
                const recuperar = recuperacao.avaliar(amostra, movimento, !!execucaoRef.current && !!parada && !orientacao, agora) && !confirmacaoGeometria.aguardando(agora);
                if (retentativaPrivadaRef.current?.motivo === 'recuperacao' && !recuperacao.ativa())
                    limparRetentativaPrivada();
                // Não substitui a detecção original, nem a ordem do snapshot.
                // Rearma apenas quando o evento original não existe ou já foi enviado.
                const causa = recuperar && (!evento || evento.desde === eventoSolicitadoRef.current)
                    ? 'recuperacao' : evento?.tipo ?? null;
                if (amostra.precisao <= PRECISAO_DIRECOES_METROS)
                    solicitarRotaSeNecessaria(causa);
            } else {
                const recuperar = recuperacao.avaliar(amostra, movimento, !!execucaoRef.current && !!parada && !orientacao, agora) && !confirmacaoGeometria.aguardando(agora);
                solicitarRotaSeNecessaria(desvio ?? (recuperar ? 'recuperacao' : null), !movimento.emMovimento, desvioEvidente);
            }
            if(vozAtivaRef.current && vozProntaRef.current) {
                if(resumoFix && manobrasRef.current.length && parada && execucaoRef.current &&
                    appAtivoRef.current && viagemAtivaRef.current && !terminalRef.current && !encerrandoRef.current &&
                    navegacaoCompacta.possui(donoCompacto.current)) {
                    const m=manobrasRef.current.find(m=>medidas && m.indiceRota>=indiceMinimoRef.current &&
                        m.indiceRota<=parada.indiceRota && (!m.tipo.startsWith('arrive') || m.indiceRota!==indiceMinimoRef.current || indiceMinimoRef.current===parada.indiceRota) &&
                        orientacao && medidas.acumuladas[m.indiceRota]>=orientacao.metros-5);
                    const chave=m ? [execucaoRef.current.viagemId,parada.chave,m.tipo,...m.coordenada.map(v=>v.toFixed(4))].join(':') : '';
                    const texto=guiaVoz.avaliar(chave,resumoFix,agora);
                    if(texto)void vozNativa.falar(texto,resumoFix.validoAte);
                } else pararVoz();
            }
            if (viagemAtivaRef.current && navegacaoCompacta.possui(donoCompacto.current)) {
                resumoCompactoRef.current=resumoFix;
                let mapa: MapaCompacto | null = null;
                if (compactoRef.current) {
                    const encaixe = medidas && projecao && estado === 'alinhado' && motivoOrientacao === 'alinhado' && !desvio
                        ? quadroNaRota(medidas, metrosProjetados(medidas, projecao), movimento.rumo) : null;
                    const posicao = encaixe?.posicao ?? amostra.ponto;
                    mapa = {posicao:[posicao.longitude,posicao.latitude], rumo:movimento.rumo,
                        linha: encaixe?.progresso && medidas && parada
                            ? coordenadasRestantesDoTrecho(medidas.coordenadas,encaixe.progresso,parada.indiceRota).slice(0,256) : [],
                        validoAte:amostra.instante+GPS_EXPIRA_MS, conectado:!!encaixe};
                }
                navegacaoCompacta.atualizar(donoCompacto.current,{resumo:resumoFix,mapa,online:onlineRef.current});
                if(compactoRef.current)void pipNativo.configurar(true,resumoFix,onlineRef.current,mapa);
            }
            if (fonte !== 'segundo-plano' && amostra.precisao <= PRECISAO_PUBLICACAO_METROS && execucaoRef.current &&
                !publicacaoNativaVigente('VIAGEM', String(execucaoRef.current.viagemId)) &&
                (ultimaEnviada > agora + 1000 || amostra.instante > ultimaEnviada)) {
                const execucao=execucaoRef.current;
                void publisher.send({ ...amostra.ponto, precisao: amostra.precisao,
                    observadoEm: new Date(amostra.instante).toISOString(), velocidade: amostra.velocidade ?? undefined })
                    .then(enviado => {
                        if (ativo && !terminalRef.current && execucao===execucaoRef.current && enviado) {
                            ultimaEnviada = amostra.instante;
                            medirNavegacao('publicacao', Date.now() - amostra.instante);
                            setErroRede(null);
                        }
                    }).catch(async error => {
                        if (!ativo || execucao!==execucaoRef.current || terminalRef.current) return;
                        if (appAtivoRef.current) setErroRede(`Falha ao compartilhar a localização. ${errorMessage(error)}`);
                        await verificar404Execucao(error,execucao);
                    });
            }
            return amostra.precisao <= PRECISAO_DIRECOES_METROS ? 'navegacao' : 'visual';
        }

        let gps:ReturnType<typeof iniciarLocalizacaoNavegacao>|null=null;
        function iniciarGps(){
            if(gps||!ativo||terminalRef.current)return;
            gps = iniciarLocalizacaoNavegacao({
            aoReceber: receber,
            aoMudarAquisicao: estado => {
                setAquisicaoGps(estado);
                if (estado === 'denied' || estado === 'blocked' || estado === 'services') limparEstimativa();
                if (estado === 'denied' || estado === 'blocked') {
                    encerrarCompacto();
                    clearTimeout(timerSinal);
                    clearTimeout(timerVisual);
                    perderSinal();
                    cancelarAnimacaoVisual();
                    motor.perderSinal();
                    rumoVisual.reset();
                    quadroVisualRef.current = null;
                    instanteVisual = -Infinity;
                    setQuadroVisual(null);
                    publisher.cancel();
                    direcoesRef.current?.abort();
                }
            },
            aoMudarPermissao: permissao => {
                if (permissao !== 'precisa') limparEstimativa();
                setPermissaoGps(permissao);
            },
            aoFalharProvedor: fonte => medirNavegacao('amostra', NaN, 'erro', fonte),
            aoMudarVisibilidade: visivel => {
                appAtivoRef.current = visivel;
                if (visivel) {
                    fixSegundoPlanoRef.current=-Infinity;
                    movimentoVisual.retomar();
                    tentarGpsNativo();
                    return;
                }
                limparEstimativa();
                movimentoVisual.suspender();
                // A publicação nativa continua responsável pelo GPS. O motor
                // montado aceita a próxima amostra dessa mesma tarefa, sem
                // criar outro watcher ou restaurar estado de processo morto.
                clearTimeout(timerSinal);
                perderSinal();
                publisher.cancel();
                if (direcoesRef.current) rearmarConsulta();
                direcoesRef.current?.abort();
            },
            });
            gpsRef.current = gps;
        }
        iniciarGpsRef.current=iniciarGps;
        // Identidade de disco não autoriza iniciar GPS. Só após snapshot oficial.
        if(!ciclo.restaurada)iniciarGps();
        const removerAmostras=assinarAmostrasSegundoPlano(({uid,tipo,id,loc})=>{
            const execucao=execucaoRef.current;
            if(appAtivoRef.current||!ativo||terminalRef.current||encerrandoRef.current||!continuarNavegacao()||!execucao||
                !viagemAtivaRef.current||tipo!=='VIAGEM'||id!==String(execucao.viagemId)||uid!==apiAccountUid?.()||
                !publicacaoNativaVigente(tipo,id))return;
            const idade=Date.now()-loc.timestamp;
            if(idade<0||idade>=GPS_EXPIRA_MS)return;
            fixSegundoPlanoRef.current=loc.timestamp;
            if(receber(loc,'segundo-plano','precisa')==='rejeitada')fixSegundoPlanoRef.current=-Infinity;
        });
        const removerTerminal=onResourceUnavailable?.(error=>{
            const execucao=execucaoRef.current;
            if(ativo && execucao && error.resource==='viagem' && error.resourceId===String(execucao.viagemId)) invalidarExecucao(execucao,error);
        });

        return () => {
            if(navegacaoCompacta.possui(donoCompacto.current)) {
                compactoRef.current=false;resumoCompactoRef.current=null;void pipNativo.configurar(false,null);
                navegacaoCompacta.liberar(donoCompacto.current);
            }
            pararVoz();
            removerAmostras();
            removerTerminal?.();
            ativo = false;
            montadoRef.current = false;
            appAtivoRef.current = false;
            gps?.remover();
            gpsRef.current = null;iniciarGpsRef.current=null;
            recarregarSnapshotRef.current = null;
            clearTimeout(timerSinal);
            clearTimeout(timerVisual);
            limparEstimativa();
            limparEstimativaRef.current = null;
            limparRetentativaPrivada();
            cancelarAnimacaoVisual();
            publisher.cancel();
            direcoesRef.current?.abort();
            controladoresAtivosRef.current.forEach(c => c.abort());
            controladoresAtivosRef.current.clear();
        };
    }, [turmaId, sentido, rotaId, viagemId, modalidade, user?.id]);

    async function carregarGaragemERota(
        direcaoUsada: Sentido,
        vigente: () => boolean
    ) {
        let garagemCarregada: LatLng | null = null;
        let destinoCarregado: LatLng | null = null;

        let rotaCarregada: PontoNavegacao[] = [];
        let painelCarregado: PainelParadas | null = null;
        let alvo: ExecucaoRoteiro | null = null;
        let consultaDeTurma=false;


        try {
            if (!user?.id) {
                throw new Error('Usuário não autenticado');
            }

            const resTurmas = await consultarOperacao(`/turmas/motorista/${user.id}`);

            if (!resTurmas.ok) throw await readApiError(resTurmas);

            const turmas = await readApiJson<any>(resTurmas);

            if (!Array.isArray(turmas)) throw new Error('Resposta de turmas inválida.');
            if (turmas.length === 0 && !turmaId) {
                throw new Error(
                    'Nenhuma turma encontrada para este motorista'
                );
            }

            // O contrato do backend exige turmaId. Consulta após localizar as turmas.
            let turmaIdAtiva: number | null = null;
            let viagemIdAtiva: number | null = null;
            let publicacaoAtiva: number | undefined;
            let privadaConfirmada = false;
            const idSolicitado = turmaId ? Number(turmaId) : null;
            if (idSolicitado !== null && (!Number.isSafeInteger(idSolicitado) || idSolicitado <= 0)) throw new Error('Turma invalida.');
            const candidatas = idSolicitado !== null ? turmas.filter((item: { id: number }) => Number(item.id) === idSolicitado) : turmas;
            if(idSolicitado!==null && candidatas.length===0 && vigente()) {
                terminalRef.current=true; recarregarSnapshotRef.current=null;
                viagemAtivaRef.current=false; setViagemAtiva(false); gpsRef.current?.remover();
                publisherRef.current?.cancel(); setLoading(false); if(focadaRef.current)router.replace('/(tabs)/home'); ciclo.encerrar(); return;
            }
            for (const turma of candidatas) {
                const resStatus = await consultarOperacao(`/rota/status-atual?turmaId=${turma.id}`, 6000);
                if(resStatus.status===404 && idSolicitado===null) continue;
                consultaDeTurma=idSolicitado!==null;
                const status = await readApiJson<any>(resStatus);
                consultaDeTurma=false;
                if (status?.status === 'ATIVA') {
                    if (!Number.isSafeInteger(status.viagemId) || status.viagemId <= 0) throw new Error('Viagem ativa sem identificador válido.');
                    viagemIdAtiva = status.viagemId;
                    privadaConfirmada = status.modalidade === 'PRIVADA';
                    if (status.modalidade === 'PUBLICA') {
                        if (!Number.isSafeInteger(status.rotaPublicaId) || status.rotaPublicaId <= 0) throw new Error('Viagem pública sem publicação válida.');
                        publicacaoAtiva = status.rotaPublicaId;
                    }
                    if ((modalidade==='PUBLICA'||rotaId) && (status.modalidade!=='PUBLICA'||status.rotaPublicaId!==Number(rotaId))) throw new Error('A viagem ativa não corresponde à modalidade e à publicação selecionadas.');
                    turmaIdAtiva = Number(turma.id);
                    const sentidoServidor = String(status.sentido || '').toLowerCase();
                    if (sentidoServidor !== 'ida' && sentidoServidor !== 'volta') throw new Error('Sentido da viagem ativa inválido.');
                    direcaoUsada = sentidoServidor;
                    break;
                }
            }
            const idEscolhido = idSolicitado ?? turmaIdAtiva;

            const turmaAtual = idEscolhido !== null
                ? turmas.find((t: any) => Number(t.id) === idEscolhido)
                : null;

            if (!turmaAtual || turmaIdAtiva !== Number(turmaAtual.id) || viagemIdAtiva === null) {
                if(viagemId)throw new ExecucaoDesatualizada();
                throw new Error('Não há viagem ativa confirmada para esta turma.');
            }
            if (viagemId && (!/^[1-9]\d*$/.test(viagemId) || Number(viagemId)!==viagemIdAtiva)) throw new ExecucaoDesatualizada();
            if (publicacaoAtiva !== undefined) {
                const rotas=await apiRequest<{id:number;turmaId:number}[]>('/rotas-publicas/minhas');
                if(!Array.isArray(rotas)||!rotas.some(r=>r.id===publicacaoAtiva&&r.turmaId===Number(turmaAtual.id)))throw new Error('Esta execução não pertence à rota pública selecionada.');
            }
            if (!vigente()) return;

            viagemAtivaRef.current = turmaIdAtiva === Number(turmaAtual.id);
            setViagemAtiva(viagemAtivaRef.current);

            setTurmaIdAtual(turmaAtual.id);
            turmaIdRef.current = turmaAtual.id;
            viagemIdRef.current = viagemIdAtiva;

            alvo = {
                usuarioId:user.id,turmaId:Number(turmaAtual.id),viagemId:viagemIdAtiva,
                sentido:direcaoUsada.toUpperCase() as 'IDA'|'VOLTA',rotaPublicaId:publicacaoAtiva,privadaConfirmada,
            };
            const controller = new AbortController();
            controladoresAtivosRef.current.add(controller);
            try {
                const { painel: operacao, pontos } = await consultarSnapshotOperacional(viagemIdAtiva, controller.signal);
                rotaCarregada = pontos;
                conferirPainelParadas(rotaCarregada, operacao, viagemIdAtiva, direcaoUsada.toUpperCase());
                if (vigente()) setPainelOperacional(operacao);
                painelCarregado = operacao;
            } finally {
                controladoresAtivosRef.current.delete(controller);
            }
            if (!vigente()) return;
            // Os extremos já representam o sentido desta execução, inclusive na VOLTA.
            garagemCarregada = rotaCarregada[0];
            destinoCarregado = rotaCarregada[rotaCarregada.length - 1];
            const execucao = alvo;
            const assinatura = assinaturaRoteiro(execucao, rotaCarregada);
            const visitasSalvas = await lerCache(chaveCacheRoteiro('visitadas', execucao));
            if (!vigente()) return;
            execucaoRef.current = execucao;
            ciclo.confirmar(execucao);
            assinaturaRef.current = assinatura;
            if (!painelCarregado) throw new Error('Estado operacional indisponível.');
            ordemRevisaoRef.current = painelCarregado.ordemRevisao ?? 0;
            conclusoesOficiaisRef.current = painelCarregado.paradasConcluidas !== undefined;
            sessaoDirecoesRef.current = obterSessaoDirecoes(execucao);
            setOrcamentoEsgotado(sessaoDirecoesRef.current.orcamentoEsgotado);
            visitadosRef.current = restaurarConclusoes(visitasSalvas, assinatura, rotaCarregada, painelCarregado,
                execucao.privadaConfirmada ? execucao.sentido : undefined);
            if (conclusoesOficiaisRef.current || typeof (visitasSalvas as {assinatura?: unknown} | null)?.assinatura === 'string' &&
                (visitasSalvas as {assinatura:string}).assinatura.startsWith('[')) {
                void AsyncStorage.setItem(chaveCacheRoteiro('visitadas', execucao), JSON.stringify({
                    confirmacao: execucao.privadaConfirmada ? 'OPERACIONAL' : 'MOTORISTA',
                    assinatura, chaves: Array.from(visitadosRef.current), gravadoEm: Date.now(),
                })).catch(() => {});
            }

        } catch (e) {
            if (!vigente()) return;
            if (e instanceof ExecucaoDesatualizada) {
                terminalRef.current=true; recarregarSnapshotRef.current=null;
                viagemAtivaRef.current=false;setViagemAtiva(false);gpsRef.current?.remover();
                encerrarCompacto();publisherRef.current?.cancel();direcoesRef.current?.abort();limparRetentativaPrivada();
                setErroNavegacao(errorMessage(e));setLoading(false);
                if(focadaRef.current)router.replace('/(tabs)/home');ciclo.encerrar();return;
            }
            if ((e as {status?:number})?.status===404 && (alvo || consultaDeTurma)) {
                if(alvo){execucaoRef.current=alvo;invalidarExecucao(alvo,e);}
                else {
                    terminalRef.current=true; recarregarSnapshotRef.current=null;
                    viagemAtivaRef.current=false; setViagemAtiva(false); gpsRef.current?.remover();
                    publisherRef.current?.cancel(); direcoesRef.current?.abort(); limparRetentativaPrivada();
                    setLoading(false); if(focadaRef.current)router.replace('/(tabs)/home'); ciclo.encerrar();
                }
                return;
            }

            erroSnapshotRef.current = !onlineRef.current;
            // Nunca navegar com lista de passageiros ou destinos em cache de outra execução.
            garagemCarregada = null;
            destinoCarregado = null;
            rotaCarregada = [];
            execucaoRef.current = null;
            assinaturaRef.current = '';
            visitadosRef.current = new Set();
            if (montadoRef.current) setErroNavegacao(errorMessage(e));
        }

        if (!montadoRef.current || !vigente()) return;

        if (!garagemCarregada || !destinoCarregado) {
            if(focadaRef.current) Alert.alert(
                'Navegação indisponível',
                'Não foi possível confirmar os pontos desta viagem. Atualize a rota antes de navegar.'
            );

            setLoading(false);
            return;
        }

        setGaragem(garagemCarregada);

        setDestino(destinoCarregado);

        setRota(rotaCarregada);
        rotaRef.current = rotaCarregada;
        const pendentes = rotaCarregada.filter(p => p.tipo !== 'ORIGEM' && !visitadosRef.current.has(p.chave));
        prepararParadas(pendentes);
        const s = sessaoDirecoesRef.current;
        const salvo = s && recuperarGeometria(s, assinaturaRef.current, ordemRevisaoRef.current, pendentes);
        const fix = posicaoUtilizavel();
        if (salvo && (!fix || posicaoCompativelComTrecho(medirRota(salvo.coordenadas), 0,
                salvo.paradas[0]?.indiceRota ?? -1, fix.ponto, fix.precisao))) {
            aplicarGeometria(salvo);
            medirNavegacao('directions', 0, 'cache-sessao');
        }

        setDirecaoAtual(direcaoUsada);

        if (montadoRef.current && vigente()) {
            iniciarGpsRef.current?.();
            if(restaurarCompactoRef.current){restaurarCompactoRef.current=false;if(!compactoRef.current)alternarCompacto();}
            setLoading(false);
            solicitarRotaSeNecessaria(null);
        }
    }

    function limparRetentativaPrivada() {
        if (timerRetentativaRef.current !== null) clearTimeout(timerRetentativaRef.current);
        timerRetentativaRef.current = null;
        retentativaPrivadaRef.current = null;
    }

    function agendarRetentativaPrivada(pedido: RetentativaPrivada, prazo: number) {
        limparRetentativaPrivada();
        retentativaPrivadaRef.current = pedido;
        timerRetentativaRef.current = setTimeout(() => {
            timerRetentativaRef.current = null;
            if (retentativaPrivadaRef.current === pedido) solicitarRotaSeNecessaria(pedido.motivo);
        }, prazo);
    }

    function reiniciarRecalculoPrivado() {
        detectorRecalculo.reiniciar();
        recuperacao.reiniciar();
        confirmacaoGeometria.reiniciar();
        episodio.reiniciar(); setRecuperacaoPersistente(false);
        eventoRecalculoRef.current = eventoSolicitadoRef.current = undefined;
        limparRetentativaPrivada();
    }

    function rearmarConsulta(evento?: number) {
        if (terminalRef.current || !execucaoRef.current || encerrandoRef.current) return;
        if (evento === undefined || eventoSolicitadoRef.current === evento) eventoSolicitadoRef.current = undefined;
        if (motivoPendenteRef.current !== 'parada-confirmada') motivoPendenteRef.current = 'resposta-obsoleta';
        erroDirecoesRef.current = true;
        episodio.falhou();
    }

    function solicitarRotaSeNecessaria(motivo: MotivoDirecoes | null, parado = false, urgente = false) {
        if (motivo === 'parada-confirmada' ||
            (motivoPendenteRef.current !== 'parada-confirmada' && (motivo === 'manual' || motivo === 'reconexao')))
            motivoPendenteRef.current = motivo;
        if (terminalRef.current || !execucaoRef.current || encerrandoRef.current) return;
        if (motivo === 'recuperacao' && !recuperacao.ativa()) return;
        if (retentativaPrivadaRef.current?.motivo === 'recuperacao' && !recuperacao.ativa()) limparRetentativaPrivada();
        // Uma conclusão oficial pretere qualquer retry antigo, inclusive evento
        // de desvio que já não pertence à próxima perna.
        if (motivoPendenteRef.current === 'parada-confirmada' && retentativaPrivadaRef.current?.motivo !== 'parada-confirmada')
            limparRetentativaPrivada();
        const retentativa = retentativaPrivadaRef.current;
        const agora = Date.now();
        const bloqueio = (razao: string) => {
            const anterior = ultimoBloqueioDirecoesRef.current;
            if (anterior?.motivo === razao && agora - anterior.instante < 5000) return;
            ultimoBloqueioDirecoesRef.current = { motivo: razao, instante: agora };
            medirNavegacao('directions-bloqueio', 0, 'ok', undefined, {
                motivoDirecoes: motivo ?? motivoPendenteRef.current ?? 'inicial', bloqueioDirecoes: razao,
                esperaMs: Math.max(0, Math.max(retentativaRef.current.liberadaEm, esperaProvedorRef.current)-agora),
            });
        };
        if (medidasRotaRef.current && !motivo && !motivoPendenteRef.current && !retentativa) {
            if (episodio.atual(agora).perdaMs >= 8000) bloqueio('aguarda-evidencia-recuperacao');
            return;
        }
        if (!onlineRef.current || !podeNavegarAgora() || !continuarNavegacao()) return bloqueio('sem-conexao-ou-app-inativo');
        const sessao = sessaoDirecoesRef.current;
        if (!sessao) return;
        if (sessao.orcamentoEsgotado) {
            setOrcamentoEsgotado(true);
            return bloqueio('orcamento-viagem');
        }
        if (direcoesRef.current || sessao.emCurso) return bloqueio('consulta-em-andamento');
        if (agora < Math.max(retentativaRef.current.liberadaEm, esperaProvedorRef.current)) return bloqueio('espera-provedor');
        const origem = posicaoUtilizavel();
        if (!origem) return bloqueio(ultimaValidadaRef.current ?
            ultimaValidadaRef.current.precisao > PRECISAO_DIRECOES_METROS ? 'gps-impreciso' : 'gps-expirado' : 'sem-fix-validado');
        const pendentes = rotaRef.current.filter(p => p.tipo !== 'ORIGEM' && !visitadosRef.current.has(p.chave));
        if (!pendentes.length) return;
        const contexto = JSON.stringify([ordemRevisaoRef.current,pendentes.map(p=>p.chave)]);
        if (contextoInvalidoRef.current === contexto && motivoPendenteRef.current !== 'manual')
            return bloqueio('contexto-directions-invalido');
        if (contextoInvalidoRef.current !== contexto || motivoPendenteRef.current === 'manual')
            contextoInvalidoRef.current = null;
        const causa = motivoPendenteRef.current === 'parada-confirmada' ? 'parada-confirmada' :
            (motivoPendenteRef.current === 'reconexao' && retentativa?.motivo === 'inicial' ? 'reconexao' : retentativa?.motivo) ?? (motivoPendenteRef.current === 'resposta-obsoleta' ? 'resposta-obsoleta' :
                motivo ?? motivoPendenteRef.current ?? 'inicial');
        const evento = execucaoRef.current.privadaConfirmada && (causa === 'fora' || causa === 'contramao')
            ? eventoRecalculoRef.current : undefined;
        if (evento !== undefined && evento === eventoSolicitadoRef.current && !retentativa) return bloqueio('evento-ja-enviado');
        if (retentativa?.evento !== undefined && retentativa.evento !== evento) return bloqueio('evento-retentativa-obsoleto');
        const mudouOficial = causa === 'parada-confirmada';
        if (!podeConsultar(sessao, agora, urgente, mudouOficial)) return bloqueio('cooldown-viagem');
        if (causa === 'fora' && parado) {
            const anterior = ultimaRecuperacaoParadaRef.current;
            if (anterior?.chave === pendentes[0].chave && agora - anterior.instante < 30000 &&
                distanciaMetros(anterior.ponto, origem.ponto) <= Math.max(20, origem.precisao * 2)) {
                return bloqueio('recuperacao-parada-repetida');
            }
            ultimaRecuperacaoParadaRef.current = { chave: pendentes[0].chave, ponto: origem.ponto, instante: agora };
        }
        void carregarGeometriaRota(pendentes, origem, causa, sessao, urgente, mudouOficial, evento, retentativa);
    }

    async function carregarGeometriaRota(pendentes: PontoNavegacao[], origem: AmostraValidada, motivo: MotivoDirecoes,
            sessao: SessaoDirecoes, urgente: boolean, mudouOficial: boolean, evento: number | undefined,
            retentativa: RetentativaPrivada | null) {
        const execucao = execucaoRef.current;
        const assinatura = assinaturaRef.current;
        const revisao = ordemRevisaoRef.current;
        if (!execucao || !pendentes.length || !onlineRef.current || !podeNavegarAgora() || !continuarNavegacao() ||
                !iniciarConsulta(sessao, Date.now(), urgente, mudouOficial)) return;
        limparRetentativaPrivada();
        if (mudouOficial) motivoPendenteRef.current = null;
        const controller = new AbortController();
        direcoesRef.current = controller;
        const inicio = Date.now();
        const chaves = pendentes.map(p => p.chave);
        // Uma tentativa por resposta obsoleta também atende o desvio já
        // detectado. Capturar a identidade no envio, nunca consumir evento
        // novo que apareça enquanto a resposta estiver em trânsito.
        const eventoCoberto = execucao.privadaConfirmada ? eventoRecalculoRef.current : undefined;
        // Mapbox aceita 25 coordenadas: GPS + até 24 destinos oficiais.
        // Os demais pontos continuam na fila e serão roteados ao avançar.
        const trecho = pendentes.slice(0,24);
        const vigente = () => montadoRef.current && podeNavegarAgora() && continuarNavegacao() && direcoesRef.current === controller &&
            execucao === execucaoRef.current && assinatura === assinaturaRef.current && revisao === ordemRevisaoRef.current && chaves.join('|') ===
            rotaRef.current.filter(p => p.tipo !== 'ORIGEM' && !visitadosRef.current.has(p.chave)).map(p => p.chave).join('|');
        let expirou = false;
        const timeout = setTimeout(() => { expirou = true; controller.abort(); }, 12000);
        const rumo = ultimoRumoConfiavelRef.current;
        const evidenciaRumo = rumoDirecoesRef.current;
        const bearing = evidenciaRumo?.instante === origem.instante ? evidenciaRumo.rumo : null;
        const chaveAlternativa = JSON.stringify([revisao,chaves]);
        recalculoOrigemRef.current = { ponto: origem.ponto, rumo };
        setRecalculandoRota(true);
        let pedidoEnviado: PedidoGateway | undefined;
        try {
            const tentativaPadrao = alternativaRef.current === chaveAlternativa;
            const novoPedido = pedidoGateway(execucao.viagemId,revisao,trecho.map(p=>rotaRef.current.findIndex(q=>q.chave===p.chave)),
                tentativaPadrao ? 'PADRAO' : 'RAIO',
                { latitude: origem.ponto.latitude, longitude: origem.ponto.longitude, accuracy: origem.precisao,
                    heading: tentativaPadrao ? null : bearing, speed: origem.velocidade, observadoEm: new Date(origem.instante).toISOString() });
            const pedido = identidadeRetentativa(novoPedido, retentativa?.pedidoAnterior);
            pedidoEnviado = pedido;
            const { coordenadas, manobras, indicesWaypoints, duracoes, origemEfetiva } = await buscarDirecoes(
                pedido, apiFetch, controller.signal,
                tentativa => medirNavegacao('directions-tentativa', tentativa.ms, tentativa.codigo, undefined,
                    { etapaDirecoes: tentativa.etapa, http: tentativa.http, raioM: tentativa.raio, motivoDirecoes: motivo,
                        consultasDirecoes: execucao === execucaoRef.current ? sessao.consultas : undefined,
                         tentativaId: pedido.requestId, revisao }),
                () => {
                    if (!vigente() || controller.signal.aborted || !onlineRef.current) return false;
                    if (!reservarEnvio(sessao, Date.now())) return false;
                    recuperacao.registrarEnvio(origem, Date.now());
                    episodio.enviada(Date.now());
                    if (eventoCoberto !== undefined) eventoSolicitadoRef.current = eventoCoberto;
                    return true;
                }, n=>confirmarContador(sessao,n));
            if (!vigente() || controller.signal.aborted) return;
            const agora = posicaoUtilizavel(), rumoAtual = ultimoRumoConfiavelRef.current;
            // O fix do envio não comprova a posição na chegada da resposta.
            // Não publicar nem guardar a candidata se o GPS expirou/degradou.
            // Uma nova amostra roteável retomará automaticamente a tentativa.
            if (!agora) {
                rearmarConsulta(evento);
                const falhas = retentativaRef.current.falhas + 1;
                retentativaRef.current = { falhas, liberadaEm: falhas === 1 ? 0 :
                    Date.now() + Math.min(60000, 5000 * 2 ** (falhas - 2)) };
                medirNavegacao('directions-bloqueio', Date.now() - inicio, 'cancelada', undefined,
                    { motivoDirecoes: motivo, bloqueioDirecoes: 'gps-inutilizavel-na-resposta' });
                medirNavegacao('directions', Date.now() - inicio, 'cancelada');
                return;
            }
            // Uma resposta de fallback/cache não é automaticamente ancorada no
            // fix solicitado. Verificar a origem efetiva mesmo sem deslocamento.
            if (!origemEfetivaCompativel(coordenadas, origemEfetiva, origem, agora)) {
                rearmarConsulta(evento);
                const falhas = retentativaRef.current.falhas + 1;
                retentativaRef.current = { falhas, liberadaEm: Date.now() + Math.min(60000, 5000 * 2 ** (falhas - 1)) };
                medirNavegacao('directions-bloqueio', Date.now() - inicio, 'cancelada', undefined,
                    { motivoDirecoes: motivo, bloqueioDirecoes: 'origem-efetiva-incompativel' });
                medirNavegacao('directions', Date.now() - inicio, 'cancelada');
                return;
            }
            if (agora) {
                const deslocamento = distanciaMetros(agora.ponto, origem.ponto);
                const mudouSentido = deslocamento > 12 && rumo !== null && rumoAtual !== null &&
                    diferencaAngular(rumo, rumoAtual) > 100;
                const saiuDaGeometria = deslocamento > 45 && !posicaoPertoDoInicio(coordenadas, agora.ponto,
                    deslocamento, Math.max(14, agora.precisao * 1.5));
                if (mudouSentido || saiuDaGeometria) {
                    // O servidor respondeu, mas a van já saiu da origem da geometria.
                    // Não consuma definitivamente o evento nem reutilize o requestId:
                    // o próximo fix válido deve solicitar a geometria da posição atual.
                    rearmarConsulta(evento);
                    const falhas = retentativaRef.current.falhas + 1;
                    // A primeira obsolescência pode ser recuperada já no próximo fix.
                    // Evitar tempestade em provedor continuamente atrasado.
                    retentativaRef.current = { falhas, liberadaEm: falhas === 1 ? 0 :
                        Date.now() + Math.min(60000, 5000 * 2 ** (falhas - 2)) };
                    medirNavegacao('directions', Date.now() - inicio, 'cancelada');
                    return;
                }
            }
            const paradas = pendentes.map((p, i) => ({
                chave: p.chave, nome: p.nome, ponto: { latitude: p.latitude, longitude: p.longitude },
                indiceRota: indicesWaypoints[i + 1] ?? -1,
            }));
            aplicarGeometria({ coordenadas, manobras, paradas, duracoes });
            guardarTrajetoEmMemoria();
            // Cooldown de transporte, não confirmação de orientação (registrada por fix).
            sessao.ultimoSucesso = Date.now();
            motivoPendenteRef.current = null;
            erroDirecoesRef.current = false;
            alternativaRef.current=null;
            retentativaRef.current = { liberadaEm: 0, falhas: 0 };
            setErroNavegacao(null);
            medirNavegacao('directions', Date.now() - inicio);
        } catch (error) {
            if (vigente() && await verificar404Execucao(error,execucao,controller.signal)) return;
            if (error instanceof ErroDirecoes && error.tentarAposMs > 0 &&
                (error.codigo === 'Limite' || error.codigo === 'OrcamentoGlobal' || error.codigo === 'Servidor' || error.codigo === 'SemAcesso')) {
                esperaProvedorRef.current = Math.max(esperaProvedorRef.current, Date.now() + error.tentarAposMs);
                sessao.esperaProvedor = Math.max(sessao.esperaProvedor, esperaProvedorRef.current);
            }
            if (!vigente() || !onlineRef.current) return;
            if (controller.signal.aborted && !expirou) {
                rearmarConsulta(evento);
                medirNavegacao('directions', Date.now() - inicio, 'cancelada');
                return;
            }
            if (error instanceof ErroDirecoes && error.codigo === 'EmCurso') {
                const prazo = error.tentarAposMs || 650;
                sessao.esperaProvedor = Math.max(sessao.esperaProvedor, Date.now() + prazo);
                devolverEnvio(sessao, Date.now());
                retentativaRef.current = { falhas: 0, liberadaEm: Date.now() + prazo };
                if (pedidoEnviado) agendarRetentativaPrivada({ pedidoAnterior: pedidoEnviado, motivo, evento }, prazo);
                episodio.falhou();
                return;
            }
            if (error instanceof ErroDirecoes && error.codigo === 'Orcamento') {
                sessao.orcamentoEsgotado=true;setOrcamentoEsgotado(true);
                setErroNavegacao(error.message);
                return;
            }
            const politica = error instanceof ErroDirecoes ? politicaDirecoes(error.codigo) : 'novo-intento';
            const semVia = politica === 'alternativa';
            const fallbackPendente = semVia && alternativaRef.current !== chaveAlternativa;
            if (semVia) alternativaRef.current = chaveAlternativa;
            if(politica === 'contexto' && error instanceof ErroDirecoes) {
                contextoInvalidoRef.current = chaveAlternativa;
                motivoPendenteRef.current = null;
                limparRetentativaPrivada();
                setErroNavegacao(error.message); episodio.falhou();
                retentativaRef.current={falhas:0,liberadaEm:Date.now()+Math.max(15000,error.tentarAposMs)};
                return;
            }
            // Falhas sem resposta utilizável podem ter chegado ao servidor.
            // Novo intento usa novo UUID e a posição atual; recusa explícita
            // (EmCurso, Limite, SemGps) conserva a semântica de retry existente.
            const novoIntento = expirou || politica === 'novo-intento' || politica === 'configuracao' || politica === 'revisao';
            // Recusas temporárias também devem preservar a intenção fora da modalidade
            // privada. O próximo fix elegível respeita o mesmo backoff e orçamento.
            const recusaTemporaria = error instanceof ErroDirecoes &&
                (error.codigo === 'EmCurso' || error.codigo === 'Limite' ||
                 error.codigo === 'OrcamentoGlobal' || error.codigo === 'SemGps' || fallbackPendente);
            if (novoIntento || (!execucao.privadaConfirmada && medidasRotaRef.current && recusaTemporaria))
                rearmarConsulta(evento);
            const falhas = retentativaRef.current.falhas + 1;
            const espera = Math.min(60000, 15000 * 2 ** (falhas - 1));
            const prazo = Math.max(espera, politica === 'configuracao' ? 300000 : 0, error instanceof ErroDirecoes ? error.tentarAposMs : 0);
            retentativaRef.current = { falhas, liberadaEm: Date.now() + prazo };
            if (novoIntento)
                agendarRetentativaPrivada({ motivo: motivoPendenteRef.current === 'parada-confirmada' ?
                    'parada-confirmada' : 'resposta-obsoleta' }, prazo);
            else if (pedidoEnviado && error instanceof ErroDirecoes &&
                (fallbackPendente || error.codigo === 'Limite' || error.codigo === 'OrcamentoGlobal' || error.codigo === 'SemGps'))
                agendarRetentativaPrivada({ pedidoAnterior: pedidoEnviado, motivo, evento }, prazo);
            erroDirecoesRef.current = true;
            episodio.falhou();
            medirNavegacao('directions', Date.now() - inicio, 'erro');
            setErroNavegacao(expirou ? 'O serviço de direções demorou. Tentando novamente.' :
                errorMessage(error, 'Não foi possível montar a rota.'));
            if(error instanceof ErroDirecoes && error.codigo==='Revisao' && !controller.signal.aborted)
                await atualizarOperacao(controller.signal);
        } finally {
            clearTimeout(timeout);
            finalizarConsulta(sessao);
            if (direcoesRef.current === controller) {
                direcoesRef.current = null;
                recalculoOrigemRef.current = null;
                if (montadoRef.current) {
                    setRecalculandoRota(false);
                    // Uma mudança oficial que cancelou este pedido não precisa
                    // aguardar outro fix; o pedido anterior já liberou a trava.
                    if (motivoPendenteRef.current === 'parada-confirmada')
                        solicitarRotaSeNecessaria('parada-confirmada');
                }
            }
        }
    }

    async function efetivarEncerramento(execucao: ExecucaoRoteiro) {
        if (encerrandoRef.current || confirmandoParadaRef.current || !onlineRef.current ||
            !montadoRef.current || !focadaRef.current || execucao !== execucaoRef.current) return;
        const turmaIdParam = turmaIdRef.current, motoristaIdParam = user?.id;
        if (!turmaIdParam || !motoristaIdParam) {
            Alert.alert('Erro', 'Turma ou motorista não identificado.');
            return;
        }
        encerrandoRef.current = true;
        publisherRef.current?.cancel();
        direcoesRef.current?.abort();
        setFinalizando(true);
        try {
            if (execucao.privadaConfirmada && execucao.sentido === 'VOLTA') {
                const painel = await lerPainelAtual(execucao);
                if (!montadoRef.current || !focadaRef.current || execucao !== execucaoRef.current) return;
                if (painel.registros.some(r => r.estado === 'AGUARDANDO' || r.estado === 'EMBARCADO')) {
                    throw new Error('Confirme os desembarques ou as ausências antes de encerrar a volta.');
                }
            }
            if (execucao.privadaConfirmada && execucao.sentido === 'IDA') {
                await concluirIdaColetivaConferida(turmaIdParam, execucao.viagemId);
            } else {
                await encerrarViagemConferida(turmaIdParam, execucao.viagemId);
            }
            publisherRef.current?.cancel();
            await pararPublicacaoNativa('VIAGEM', String(execucao.viagemId)).catch(() => {});
            encerrarSessaoDirecoes(execucao);
            encerrarCompacto();
            viagemAtivaRef.current = false;
            if (montadoRef.current) {
                void AsyncStorage.removeItem(chaveCacheRoteiro('visitadas', execucao)).catch(() => {});
                setViagemAtiva(false);
            }
            await AsyncStorage.multiRemove(['@bevans:viagem_ativa', '@bevans:viagem_ativa_' + motoristaIdParam]).catch(() => {});
            if (montadoRef.current && focadaRef.current) router.replace('/(tabs)/home');
            ciclo.encerrar();
        } catch (error) {
            if (await verificar404Execucao(error,execucao)) return;
            if (montadoRef.current && focadaRef.current && execucao===execucaoRef.current) {
                Alert.alert('Encerramento não confirmado', errorMessage(error, 'Atualize e tente novamente.'));
            }
        } finally {
            encerrandoRef.current = false;
            if (montadoRef.current) setFinalizando(false);
        }
    }

    async function handleEncerrarViagem() {
        if (!onlineRef.current) return Alert.alert('Conexão necessária', 'Conecte-se à internet para sincronizar o encerramento.');
        const execucao = execucaoRef.current;
        if (!execucao || encerrandoRef.current || confirmandoParadaRef.current ||
            !montadoRef.current || !focadaRef.current) return;
        if (execucao.privadaConfirmada && execucao.sentido === 'IDA') {
            // Um único comando oficial, independente da navegação ou da qualidade do GPS.
            // O botão informa que embarcados desembarcam e pendentes não embarcaram.
            Alert.alert(
                'Encerrar viagem?',
                'Confirme que todos os passageiros embarcados desembarcaram. Os que ainda aguardam serão registrados como não embarcaram.',
                [
                    {
                        text: 'Continuar viagem',
                        style: 'cancel',
                    },
                    {
                        text: 'Encerrar viagem',
                        style: 'destructive',
                        onPress: () => {
                            void efetivarEncerramento(execucao);
                        },
                    },
                ]
            );
            return;
        }
        Alert.alert('Encerrar Viagem', 'Você tem certeza de que deseja encerrar a rota atual?',
            [{ text: 'Voltar', style: 'cancel' }, { text: 'Sim, encerrar', style: 'destructive', onPress: () => efetivarEncerramento(execucao) }]);
    }

    const pontosOperacionaisGeoJSON = useMemo(
        () => ({
            type: 'FeatureCollection' as const,

            features: rota
                .filter(p => p.tipo !== 'ORIGEM')
                .map((p, index) => ({
                    type: 'Feature' as const,

                    properties: {
                        id: p.chave,
                        label: p.tipo === 'DESTINO' ? 'D' : visitadosRef.current.has(p.chave) ? '✓' : String(index + 1),
                        nome: p.nome, tipo: p.tipo, paradaId: p.paradaId,
                        passageiros: p.passageiros.map(a => a.nome).join(', '),
                        proxima: p.chave===rota.find(q=>q.tipo!=='ORIGEM'&&!visitadosRef.current.has(q.chave))?.chave,
                        cor: visitadosRef.current.has(p.chave) ? '#10B981' : '#3B82F6',
                    },

                    geometry: {
                        type: 'Point' as const,
                        coordinates: [
                            Number(p.longitude),
                            Number(p.latitude),
                        ],
                    },
                })),
        }),
        [rota, paradasRestantes, proximaParada]
    );

    const estimativaVisivel = viagemAtiva && permissaoGps === 'precisa' ? marcadorEstimado : null;
    const temPosicao = quadroVisual !== null || estimativaVisivel !== null;
    const temAncoraCamera = ultimoGpsCameraRef.current !== null;
    // Configuração inicial sem coordenadas da turma; o GPS posiciona a câmera.
    // Sem defaultSettings dinâmicas: somente comandos completos após um fix físico.

    function enquadrarJanelaAtual() {
        paddingCameraRef.current = layout.paddingCamera;
        if(Date.now()<retomadaCameraAteRef.current)return;
        if (modoCameraRef.current === 'VISAO_GERAL') {visaoGeral(0);return;}
        if (modoCameraRef.current !== 'ACOMPANHAMENTO') return;
        const quadro=quadroVisualRef.current??ultimoQuadroCameraRef.current;
        if(quadro)seguirCamera(quadro,true,true,0);
    }
    useEffect(() => {
        if (ultimoLayoutRef.current === assinaturaLayout) return;
        ultimoLayoutRef.current = assinaturaLayout;
        // Reenquadra sem remontar o mapa, interromper o GPS ou pedir nova rota.
        enquadrarJanelaAtual();
    }, [assinaturaLayout]);
    const indiceProximaParada = paradasRef.current[0]?.indiceRota ?? -1;
    const limiteVisual = indiceProximaParada >= 0 ? indiceProximaParada : indiceParadaVisualRef.current;
    const rotaFuturaGeoJSON = useMemo(() => linhaNavegacao(
        limiteVisual === null ? [] : coordenadasRota.slice(limiteVisual), 'rota-futura'
    ), [coordenadasRota, limiteVisual]);

    // A interpolação mantém sua dinâmica física; apenas o quadro apresentado pode aderir à linha.
    const quadroApresentado = quadroVisual ? quadroVisualCoerente(quadroVisual, medidasRotaRef.current, 0.12) : null;
    const linhaConectada = !estimativaVisivel && qualidadeVisual === 'atual' &&
        !!quadroApresentado?.progresso && quadroApresentado.progresso.medidas.coordenadas === coordenadasRota;
    const progressoVisual = linhaConectada ? quadroApresentado.progresso : progressoLinhaRef.current;
    const linhaAtual = useMemo(() => linhaNavegacao(
        coordenadasRestantesDoTrecho(coordenadasRota, progressoVisual, limiteVisual), 'rota-atual'
    ), [coordenadasRota, progressoVisual, limiteVisual]);
    const navegacaoGeoJSON = useMemo(() => {
        const posicao = estimativaVisivel?.ponto ?? quadroApresentado?.posicao;
        const heading = estimativaVisivel ? null : quadroVisual?.heading;
        const van = posicao ? [{
            type: 'Feature' as const, properties: { tipo: heading == null ? 'van-sem-rumo' : 'van', heading: heading ?? 0,
                incerta: !!estimativaVisivel || qualidadeVisual !== 'atual', ...(estimativaVisivel ? { estimada: true } : {}) },
            geometry: { type: 'Point' as const, coordinates: [posicao.longitude, posicao.latitude] },
        }] : [];
        return { type: 'FeatureCollection' as const, features: [...linhaAtual.features, ...van] };
    }, [linhaAtual, quadroApresentado, qualidadeVisual, estimativaVisivel]);

    const erroGps = aquisicaoGps === 'blocked' || aquisicaoGps === 'denied' || aquisicaoGps === 'services'
        ? new NavigationLocationError(aquisicaoGps).message : null;
    const abrirConfiguracoesGps = () => {
        void Linking.openSettings().catch(error => Alert.alert('Erro', errorMessage(error)));
    };
    const avisoGps = erroGps || (aquisicaoGps === 'autorizando' ? 'Aguardando autorização de localização.' :
        permissaoGps === 'aproximada' ? 'Localização aproximada. Ative a localização precisa para navegar.' :
        estimativaVisivel ? (estimativaVisivel.expirado ? 'Mostrando a última posição estimada. Buscando uma leitura atual.'
            : 'Posição estimada com baixa precisão.') :
        qualidadeVisual === 'ultima' && temPosicao ? 'Mostrando a última posição. Buscando uma leitura atual.' :
        qualidadeVisual === 'horario' && temPosicao ? 'Horário da leitura GPS inconsistente. Buscando uma leitura atual.' :
        orientacaoEstimada ? 'Orientação estimada pelo GPS.' :
        qualidadeVisual === 'imprecisa' && temPosicao ? 'Posição com baixa precisão. Aguardando um sinal melhor.' :
        aquisicaoGps === 'recuperando' ? 'GPS sem leituras recentes. Tentando recuperar o sinal…' :
        estadoGps === 'buscando' ? 'Buscando a primeira posição do GPS…' :
        estadoGps === 'contramao' ? 'Deslocamento no sentido oposto ao trajeto.' :
        estadoGps === 'fora' ? 'Veículo fora do trajeto.' :
        estadoGps === 'incerto' && motivoOrientacao === 'ambiguo' ? 'Mais de um trecho compatível com a posição.' :
        estadoGps === 'incerto' && motivoOrientacao !== 'sem-geometria' ? 'Conferindo a posição na rota.' : null);
    const deveAbrirConfiguracoes = aquisicaoGps === 'blocked' || permissaoGps === 'aproximada';

    // A Activity em PiP apresenta o mapa compacto no layout autenticado, não dois mapas.
    if(emPip) return <View style={styles.fullScreenContainer}/>;
    if(mapaDuplicado) return <View style={styles.loadingContainer}><Text style={styles.paradaAviso}>Já existe uma navegação ativa.</Text><TouchableOpacity accessibilityRole="button" onPress={()=>router.back()}><Text style={styles.paradaAviso}>Voltar à navegação</Text></TouchableOpacity></View>;
    if (loading && !temPosicao && !temAncoraCamera) {
        return (
            <View style={styles.loadingContainer}>
                <AsyncState loading appearance="map" title="Carregando navegação..." message={avisoGps || 'Buscando os dados da rota.'} />
            </View>
        );
    }

    if (!temPosicao && ((!temAncoraCamera && (!garagem || !destino)) || aquisicaoGps === 'denied' || aquisicaoGps === 'blocked')) {
        return (
            <ScrollView style={styles.falhaNavegacao} contentContainerStyle={[styles.falhaConteudo, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
                <AsyncState appearance="map" title="Navegação indisponível" message={erroGps || erroNavegacao || erroRede || 'Não foi possível carregar a origem e o destino da rota.'}
                    onRetry={() => {
                        if (deveAbrirConfiguracoes) abrirConfiguracoesGps();
                        else if (erroGps) gpsRef.current?.tentarNovamente();
                        else recarregarSnapshotRef.current?.();
                    }} />
                {deveAbrirConfiguracoes && <TouchableOpacity accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center' }}
                    onPress={abrirConfiguracoesGps}>
                    <Text style={{ color: theme.colors.map.text }}>Abrir configurações de localização</Text>
                </TouchableOpacity>}
                {viagemAtiva && execucaoRef.current && (
                    <View style={styles.conclusaoCard}>
                        <Text style={styles.conclusaoTitulo}>Controle da viagem</Text>
                        <Text style={styles.conclusaoTexto}>{execucaoRef.current.privadaConfirmada && execucaoRef.current.sentido === 'IDA'
                            ? 'Quando todos tiverem desembarcado, encerre aqui. Passageiros aguardando serão registrados como não embarcaram.'
                            : 'A navegação está indisponível, mas você pode conferir os passageiros e encerrar pela API.'}</Text>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Ver passageiros" style={styles.conclusaoVoltar} onPress={abrirConfiguracoesPassageiros}>
                            <Text style={styles.conclusaoTexto}>Ver passageiros</Text>
                        </TouchableOpacity>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Encerrar viagem sem navegação" disabled={finalizando} style={styles.conclusaoBotao} onPress={handleEncerrarViagem}>
                            <Text style={styles.conclusaoBotaoTexto}>{finalizando ? 'Encerrando…' : execucaoRef.current?.privadaConfirmada && execucaoRef.current.sentido === 'IDA'
                                ? 'Encerrar e confirmar desembarques' : 'Encerrar viagem'}</Text>
                        </TouchableOpacity>
                    </View>
                )}
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Voltar ao início" style={{ minHeight: 48, justifyContent: 'center' }}
                    onPress={() => router.replace('/(tabs)/home')}>
                    <Text style={{ color: theme.colors.map.text }}>Voltar ao início</Text>
                </TouchableOpacity>
            </ScrollView>
        );
    }

    const proximoPonto = rota.find(p => p.chave === paradasRef.current[0]?.chave);
    const privada = execucaoRef.current?.privadaConfirmada === true;
    const idaPrivada = privada && execucaoRef.current?.sentido === 'IDA';
    const destinoIda = idaPrivada && proximoPonto?.tipo === 'DESTINO';
    const passageiroUnico = proximoPonto?.passageiros.length === 1 ? proximoPonto.passageiros[0] : undefined;
    const passageiroNoTitulo = passageiroUnico &&
        passageiroUnico.nome.trim().toLocaleLowerCase('pt-BR') === proximaParada?.trim().toLocaleLowerCase('pt-BR')
        ? passageiroUnico : undefined;
    const rotuloRegistro = (registro?: PainelParadas['registros'][number]) => registro
        ? privada && !idaPrivada && registro.estado === 'AGUARDANDO' ? 'Desembarque pendente' : rotulosEstado[registro.estado]
        : 'Estado indisponível';
    const impedimento = destinoIda ? null
        : proximoPonto ? impedimentoConclusao(proximoPonto, painelOperacional,
            privada ? execucaoRef.current?.sentido : undefined) : null;
    const destinoVoltaManual =
        privada &&
        execucaoRef.current?.sentido === 'VOLTA' &&
        proximoPonto?.tipo === 'DESTINO';

    const paradaPrivadaResolvida = privada && conclusoesOficiaisRef.current && !!proximoPonto &&
        proximoPonto.tipo !== 'DESTINO' && proximoPonto.passageiros.length > 0 && !impedimento;
    const podeConcluir =
        !!proximoPonto &&
        (paradaPrivadaResolvida || destinoVoltaManual || chegadaAtual(chegada, proximoPonto.chave, Date.now())) &&
        !impedimento &&
        online;

    const registroRodape = passageiroUnico
        ? painelOperacional?.registros.find(r => r.alunoId === passageiroUnico.id)
        : undefined;
    const acaoParadaRodape = (() => {
        if (!viagemAtiva || !proximoPonto || destinoIda) return undefined;
        if (privada && passageiroUnico && registroRodape &&
            (registroRodape.estado === 'AGUARDANDO' || (!idaPrivada && registroRodape.estado === 'EMBARCADO'))) {
            return {
                chave: `${proximoPonto.chave}:${passageiroUnico.id}`,
                label: idaPrivada ? 'Confirmar embarque' : 'Confirmar desembarque',
                deslize: idaPrivada ? 'Deslize para confirmar embarque' : 'Deslize para confirmar desembarque',
                processando: confirmandoParada,
                disabled: !online || confirmandoParada || finalizando,
                onPress: () => confirmarPessoaNoMapa(proximoPonto.chave, passageiroUnico.id),
            };
        }
        if (podeConcluir && (paradaPrivadaResolvida || !privada || !proximoPonto.passageiros.length || proximoPonto.tipo === 'DESTINO')) {
            return {
                chave: proximoPonto.chave,
                label: 'Concluir parada',
                deslize: 'Deslize para concluir parada',
                processando: confirmandoParada,
                disabled: !online || confirmandoParada || finalizando,
                onPress: () => registrarParadaVisitada(proximoPonto.chave),
            };
        }
        return { label: 'Ver detalhes da parada', onPress: () => setPainelAberto(true) };
    })();

    return (
        <View style={styles.fullScreenContainer}>
            <StatusBar
                barStyle={mapaEscuro ? "light-content" : "dark-content"}
                backgroundColor="transparent"
                translucent
            />

            <PainelManobra
                layoutPainel={layout.painel}
                paisagem={layout.paisagem}
                onMedirPainel={medirCabecalho}
                onBack={voltarInicio}
                online={online}
                direcaoAtual={direcaoAtual}
                manobraAtual={manobraAtual}
                distanciaManobra={manobraAtual && quadroVisual?.progresso?.medidas === medidasRotaRef.current && quadroVisual?.progresso ? Math.max(0,quadroVisual.progresso.medidas.acumuladas[manobraAtual.indiceRota]-quadroVisual.progresso.metros) : null}
                mensagemSemManobra={estadoGps === 'alinhado' || orientacaoEstimada ? 'Siga até a próxima parada' :
                    recuperacaoPersistente ? 'Orientação indisponível. Recuperação automática' :
                    coordenadasRota.length ? 'Conferindo a posição na rota' : 'Aguardando trajeto viário'}
            >
                {viagemAtiva && execucaoRef.current && <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={estadoVoz==='desligada'?'Ativar instruções por voz':'Desativar instruções por voz'} accessibilityState={{selected:estadoVoz!=='desligada'}} onPress={alternarVoz} style={styles.gpsAcao}>
                        <Ionicons name={estadoVoz==='pronta'?'volume-high-outline':'volume-mute-outline'} size={22} color={theme.colors.map.text}/>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={compacto?'Desativar navegação compacta':'Ativar navegação compacta'} accessibilityState={{selected:compacto}} onPress={alternarCompacto} style={styles.gpsAcao}>
                        <Ionicons name={compacto ? 'browsers' : 'browsers-outline'} size={22} color={theme.colors.map.text} />
                    </TouchableOpacity>
                    {compacto && pipDisponivel && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Abrir Picture-in-Picture" style={styles.gpsAcao}
                        onPress={()=>{void pipNativo.entrar().then(ok=>{if(!ok)Alert.alert('Picture-in-Picture indisponível','Confira a configuração do Android. A miniatura interna continua disponível.');});}}><Ionicons name="open-outline" size={22} color={theme.colors.map.text} /></TouchableOpacity>}
                </View>}
                {estadoVoz==='preparando' && <Text style={styles.paradaAviso}>Preparando voz…</Text>}
                {estadoVoz==='indisponivel' && <Text style={styles.paradaAviso}>Voz em português indisponível. Confira a síntese de fala nas configurações do Android.</Text>}
                {(proximaParada || feedbackParada) && (
                    <View style={styles.paradaContainer}>
                        <View style={styles.paradaCabecalho}>
                            <View style={styles.paradaIdentidade}>
                                <Text style={styles.paradaRotulo}>
                                    {proximoPonto?.tipo === 'DESTINO'
                                        ? 'Destino final'
                                        : 'Próxima parada'}
                                </Text>

                                <Text style={styles.paradaTitulo} numberOfLines={2}>
                                    {proximaParada || 'Rota atualizada'}
                                </Text>
                            </View>

                            {paradasRestantes > 0 && (
                                <Text style={styles.paradaContagem}>
                                    {paradasRestantes} {paradasRestantes === 1
                                        ? 'restante'
                                        : 'restantes'}
                                </Text>
                            )}
                        </View>
                        {!!feedbackParada && !painelAberto && (
                            <Text style={styles.paradaSecundario} accessibilityLiveRegion="polite">{feedbackParada}</Text>
                        )}
                    </View>
                )}
                {orcamentoEsgotado && <Text style={styles.paradaAviso} accessibilityLiveRegion="polite">
                    Limite de consultas desta viagem atingido. Continue com os pontos oficiais e a orientação local disponível.
                </Text>}
                {(recalculandoRota || trajetoIncompativel || (avisoGps && (avisoGps !== 'Conferindo a posição na rota.' || !!manobraAtual)) || loading || erroNavegacao || erroRede || avisoGpsSegundoPlano) && (
                    <View style={styles.avisoInline}>
                        {loading && <ActivityIndicator size="small" color={theme.colors.map.route} />}
                        <Text style={styles.paradaAviso} accessibilityLiveRegion="polite">
                            {loading ? 'Carregando o roteiro oficial. ' : recalculandoRota ? 'Atualizando trajeto. ' : trajetoIncompativel && !orcamentoEsgotado ? 'Trajeto incompatível. Aguardando condições para atualizar. ' : null}
                            {avisoGps === 'Conferindo a posição na rota.' && !manobraAtual ? null : avisoGps}
                            {(erroNavegacao || erroRede) && ` ${erroNavegacao || erroRede}`}
                            {avisoGpsSegundoPlano && ` ${avisoGpsSegundoPlano}`}
                        </Text>
                    </View>
                )}
                {!loading && !execucaoRef.current && erroNavegacao && (
                    <TouchableOpacity accessibilityRole="button" style={styles.gpsAcao}
                        onPress={() => recarregarSnapshotRef.current?.()}>
                        <Text style={styles.paradaAviso}>Atualizar roteiro</Text>
                    </TouchableOpacity>
                )}
                {(deveAbrirConfiguracoes || aquisicaoGps === 'services' || aquisicaoGps === 'recuperando') && (
                    <TouchableOpacity accessibilityRole="button" style={styles.gpsAcao}
                        onPress={deveAbrirConfiguracoes ? abrirConfiguracoesGps : () => gpsRef.current?.tentarNovamente()}>
                        <Text style={styles.paradaAviso}>{deveAbrirConfiguracoes ? 'Abrir configurações de localização' : 'Tentar GPS agora'}</Text>
                    </TouchableOpacity>
                )}
                {privada && viagemAtiva && (painelOperacional?.alteracoesPendentes ?? 0) > 0 && (
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Analisar pedidos de alteração"
                        style={styles.pedidoAcao} onPress={()=>setAlteracoesAbertas(true)}>
                        <Ionicons name="notifications-outline" size={20} color={theme.colors.map.text}/>
                        <View style={{flex:1,minWidth:0,gap:2}}>
                            <Text style={styles.pedidoTitulo} accessibilityLiveRegion="polite">{painelOperacional?.alteracoesPendentes} {(painelOperacional?.alteracoesPendentes ?? 0)===1?'novo pedido':'novos pedidos'}</Text>
                            <Text style={styles.pedidoLegenda}>{direcaoAtual.toLowerCase()==='volta'?'Volta · Desembarque':'Ida · Embarque'} · Pare para analisar</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={theme.colors.map.textLight}/>
                    </TouchableOpacity>
                )}
            </PainelManobra>

            {alteracoesAbertas && execucaoRef.current && viagemAtiva && <Modal visible transparent animationType="fade"
                supportedOrientations={['portrait','landscape-left','landscape-right']} onRequestClose={()=>setAlteracoesAbertas(false)}>
                <View style={[styles.detalhesOverlay,{
                    paddingTop:insets.top+8,paddingBottom:insets.bottom+8,paddingLeft:insets.left+12,paddingRight:insets.right+12,
                }]}>
                    <View style={[styles.detalhesCard,styles.detalhesPaisagem]}>
                        <View style={styles.detalhesCabecalho}>
                            <Text style={styles.detalhesTitulo}>Alterações da viagem</Text>
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Fechar pedidos" style={styles.detalhesFechar}
                                onPress={()=>setAlteracoesAbertas(false)}><Ionicons name="close" size={24} color={theme.colors.map.text}/></TouchableOpacity>
                        </View>
                        <ScrollView style={{flexShrink:1}} keyboardShouldPersistTaps="handled">
                            <AlteracoesViagemMotorista key={execucaoRef.current.viagemId} viagemId={execucaoRef.current.viagemId}
                                sentido={execucaoRef.current.sentido} onChanged={()=>void atualizarOperacao(new AbortController().signal)}/>
                        </ScrollView>
                    </View>
                </View>
            </Modal>}

            <Modal
                visible={painelAberto}
                supportedOrientations={['portrait', 'landscape-left', 'landscape-right']}
                transparent
                animationType="fade"
                onRequestClose={() => setPainelAberto(false)}
            >
                <AppAlertModalLayer>
                <View style={[styles.detalhesOverlay, layout.paisagem && {
                    paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8,
                    paddingLeft: insets.left + 12, paddingRight: insets.right + 12,
                }]}>
                    <View style={[styles.detalhesCard, layout.paisagem && styles.detalhesPaisagem]}>
                        <View style={styles.detalhesCabecalho}>
                            <Text style={styles.detalhesTitulo}>
                                Detalhes da parada
                            </Text>

                            <TouchableOpacity
                                accessibilityRole="button"
                                accessibilityLabel="Fechar detalhes"
                                style={styles.detalhesFechar}
                                onPress={() => setPainelAberto(false)}
                            >
                                <Ionicons
                                    name="close"
                                    size={24}
                                    color={theme.colors.map.text}
                                />
                            </TouchableOpacity>
                        </View>

                        <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={styles.paradaConteudo} nestedScrollEnabled>
                            {proximoPonto && <>
                                {proximoPonto.passageiros.length > 1 && (
                                    <Text style={styles.paradaSecundario}>{proximoPonto.passageiros.length} passageiros</Text>
                                )}
                                {(!privada || !proximoPonto.passageiros.length) &&
                                    chegada?.chave === proximoPonto.chave &&
                                    chegadaAtual(chegada, proximoPonto.chave, Date.now()) && (
                                    <Text style={[styles.paradaSecundario, { color: theme.colors.map.success }]} accessibilityLiveRegion="polite">Chegou ao ponto</Text>
                                )}

                                {proximoPonto.passageiros.map(p => {
                                    const registro = painelOperacional?.registros.find(r => r.alunoId === p.id);
                                    const acaoDisponivel = privada && !!registro && (registro.estado === 'AGUARDANDO' || (!idaPrivada && registro.estado === 'EMBARCADO'));
                                    const acao = idaPrivada ? 'Confirmar embarque' : 'Confirmar desembarque';
                                    const resolvido = registro?.estado === 'DESEMBARCADO' || registro?.estado === 'NAO_EMBARCOU' || (idaPrivada && registro?.estado === 'EMBARCADO');
                                    const nomeNoTitulo = passageiroNoTitulo?.id === p.id;
                                    return <View key={p.id} style={styles.passageiroBloco}>
                                        {!nomeNoTitulo && <View style={styles.passageiroLinha}>
                                            <Text style={[styles.passageiroNome, { flex: 1 }]} numberOfLines={2}>{p.nome}</Text>
                                            <Text style={[styles.paradaSecundario, resolvido && { color: theme.colors.map.success }]}>{rotuloRegistro(registro)}</Text>
                                        </View>}
                                        {privada && <View style={styles.paradaAcoes}>
                                            {acaoDisponivel && <DeslizarConfirmacao key={`${proximoPonto.chave}:${p.id}`} label={idaPrivada?'Deslize para confirmar embarque':'Deslize para confirmar desembarque'}
                                                accessibilityLabel={`${acao}: ${p.nome}`} disabled={!online || confirmandoParada}
                                                processando={confirmandoParada}
                                                onConfirm={()=>confirmarPessoaNoMapa(proximoPonto.chave,p.id)}/>} 
                                            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Configurações: ${p.nome}`}
                                                disabled={confirmandoParada} style={styles.paradaIconeBotao} onPress={abrirConfiguracoesPassageiros}>
                                                <Ionicons name="settings-outline" size={20} color={theme.colors.map.text} />
                                            </TouchableOpacity>
                                        </View>}
                                        {privada && registro?.estado === 'AGUARDANDO' && <DeslizarConfirmacao key={`${proximoPonto.chave}:${p.id}:ausencia`} label="Deslize para registrar ausência"
                                            accessibilityLabel={`Não embarcou: ${p.nome}`} disabled={!online || confirmandoParada} processando={confirmandoParada}
                                            onConfirm={()=>confirmarPessoaNoMapa(proximoPonto.chave,p.id,true)}/>}
                                    </View>;
                                })}

                                {!proximoPonto.passageiros.length && <Text style={styles.paradaSecundario}>
                                    {proximoPonto.tipo === 'DESTINO' ? 'Último ponto do itinerário' : 'Sem passageiros neste ponto'}
                                </Text>}
                                {destinoIda && !impedimento && <Text style={styles.paradaSecundario}>Ao encerrar, confirme que todos os embarcados saíram da van. Passageiros ainda aguardando serão marcados como não embarcaram.</Text>}
                                {!!impedimento && (!privada || !proximoPonto.passageiros.length || !painelOperacional) &&
                                    <Text style={styles.paradaAviso}>{impedimento}</Text>}

                                {((!privada && proximoPonto.passageiros.length > 0) || proximoPonto.tipo === 'DESTINO' ||
                                    (!destinoIda && (paradaPrivadaResolvida || !privada || !proximoPonto.passageiros.length))) && (
                                    <View style={styles.paradaAcoes}>
                                        {((!privada && proximoPonto.passageiros.length > 0) || proximoPonto.tipo === 'DESTINO') &&
                                            <TouchableOpacity accessibilityRole="button" accessibilityLabel={privada ? 'Configurações de passageiros' : 'Controle de embarque'}
                                                disabled={confirmandoParada} style={[styles.paradaSecundarioBotao, { flex: 1 }]} onPress={abrirConfiguracoesPassageiros}>
                                                <Ionicons name="settings-outline" size={18} color={theme.colors.map.text} />
                                                <Text style={styles.paradaSecundarioTexto}>{privada ? 'Configurações' : 'Embarques'}</Text>
                                            </TouchableOpacity>}
                                        {!destinoIda && (paradaPrivadaResolvida || !privada || !proximoPonto.passageiros.length || proximoPonto.tipo === 'DESTINO') &&
                                            <DeslizarConfirmacao key={proximoPonto.chave} label="Deslize para concluir parada" accessibilityLabel="Concluir parada"
                                                disabled={!podeConcluir || confirmandoParada} processando={confirmandoParada}
                                                onConfirm={()=>registrarParadaVisitada(proximoPonto.chave)}/>} 
                                    </View>
                                )}
                            </>}
                            {!!feedbackParada && <Text style={styles.paradaSecundario} accessibilityLiveRegion="polite">{feedbackParada}</Text>}
                        </ScrollView>
                    </View>
                </View>
                </AppAlertModalLayer>
            </Modal>

            <MapboxGL.MapView
                scaleBarEnabled={false}
                style={[styles.mapa, { marginLeft: layout.inicioMapa, marginRight: layout.fimMapa }]}
                onLayout={enquadrarJanelaAtual}
                styleJSON={mapaEscuro ? ESTILO_NAVEGACAO_ESCURO : ESTILO_NAVEGACAO_CLARO}
                logoEnabled={true}
                attributionEnabled={true}
                compassEnabled={false}
                onCameraChanged={estado => {
                    if(estado.gestures.isGestureActive){
                        mudarModoCamera('LIVRE');retomadaCameraAteRef.current=-Infinity;
                        if(Number.isFinite(estado.properties.zoom))zoomNavegacaoRef.current=estado.properties.zoom;
                    }
                }}
                onMapIdle={estado=>{
                    if(modoCameraRef.current!=='ACOMPANHAMENTO'&&Number.isFinite(estado.properties.zoom))
                        zoomNavegacaoRef.current=estado.properties.zoom;
                }}
                onDidFinishLoadingStyle={() => {
                    const quadro=quadroVisualRef.current??ultimoQuadroCameraRef.current;
                    if(quadro)seguirCamera(quadro,true);
                }}
                onDidFinishLoadingMap={() => {
                    const quadro=quadroVisualRef.current??ultimoQuadroCameraRef.current;
                    if(quadro)seguirCamera(quadro,true);
                }}
            >
                <MapboxGL.Camera
                    ref={cameraRef}
                />

                <MapboxGL.Images images={IMAGENS_NAVEGACAO} />
                <MapboxGL.ShapeSource id="historicoFisicoSource" shape={{type:'FeatureCollection',features:[
                    ...historico.trechos.flatMap(t=>linhaNavegacao(t,'percorrido').features),
                    ...(historico.incertos??[]).map(coordinates=>({type:'Feature' as const,properties:{tipo:'incerto'},geometry:{type:'Point' as const,coordinates}})),
                ]}}>
                     <MapboxGL.LineLayer id="historicoFisicoLine" filter={['==',['get','tipo'],'percorrido']} style={{lineColor:'#9CA3AF',lineWidth:4,lineOpacity:0.65,lineCap:'round',lineJoin:'round'}} />
                     <MapboxGL.CircleLayer id="historicoIncertos" filter={['==',['get','tipo'],'incerto']} style={{circleColor:'#9CA3AF',circleRadius:2,circleOpacity:0.4}}/>
                </MapboxGL.ShapeSource>
                <MapboxGL.ShapeSource id="rotaFuturaSource" shape={rotaFuturaGeoJSON}>
                    <MapboxGL.LineLayer id="rotaFuturaLine" style={{
                        lineColor: theme.colors.map.futureRoute, lineEmissiveStrength: 1, lineWidth: 5, lineCap: 'round',
                        lineJoin: 'round', lineOpacity: 0.75,
                    }} />
                </MapboxGL.ShapeSource>

                {garagem && <MapboxGL.PointAnnotation
                    id="garagem"
                    coordinate={[
                        garagem.longitude,
                        garagem.latitude,
                    ]}
                >
                    <View style={styles.markerPontoBox}>
                        <Text style={styles.markerEmoji}>
                            🏠
                        </Text>
                    </View>
                </MapboxGL.PointAnnotation>}

                {destino && <MapboxGL.PointAnnotation
                    id="destino"
                    coordinate={[
                        destino.longitude,
                        destino.latitude,
                    ]}
                >
                    <View
                        style={[
                            styles.markerPontoBox,
                            styles.markerDestino,
                        ]}
                    >
                        <Text style={styles.markerEmoji}>
                            🏁
                        </Text>
                    </View>
                </MapboxGL.PointAnnotation>}

                <MapboxGL.ShapeSource
                    id="pontosOperacionaisSource"
                    shape={pontosOperacionaisGeoJSON}
                >
                    <MapboxGL.CircleLayer id="proximaParadaHalo" filter={['==',['get','proxima'],true] as any}
                        style={{circleRadius:23,circleColor:'#3B82F6',circleOpacity:0.25,circleStrokeWidth:2,circleStrokeColor:'#3B82F6'}} />
                    <MapboxGL.CircleLayer
                        id="pontosOperacionaisCirculo"
                        style={{
                            circleRadius: 14,
                            circleColor: ['get', 'cor'],
                            circleStrokeWidth: 2,
                            circleStrokeColor: theme.colors.map.surface,
                        }}
                    />

                    <MapboxGL.SymbolLayer
                        id="pontosOperacionaisLabel"
                        style={{
                            textField: ['get', 'label'],
                            textSize: 12,
                            textColor: '#FFFFFF',
                            textAllowOverlap: true,
                            iconAllowOverlap: true,
                            textIgnorePlacement: true,
                        }}
                    />
                </MapboxGL.ShapeSource>
                {/* A posição da van e o corte da linha chegam ao Mapbox no mesmo GeoJSON. */}
                <MapboxGL.ShapeSource id="navegacaoVisualSource" shape={navegacaoGeoJSON}>
                    <MapboxGL.LineLayer id="rotaAtualCasing" belowLayerID="pontosOperacionaisCirculo"
                        filter={FILTRO_ROTA_ATUAL as any} style={{
                            lineColor: theme.colors.map.routeCasing, lineEmissiveStrength: 1, lineWidth: 10, lineCap: 'round',
                            lineJoin: 'round', lineOpacity: trajetoIncompativel || !linhaConectada ? 0.15 : 0.45,
                        }} />
                    <MapboxGL.LineLayer id="rotaAtualLine" belowLayerID="pontosOperacionaisCirculo"
                        filter={FILTRO_ROTA_ATUAL as any} style={{
                            lineColor: linhaConectada && !trajetoIncompativel ? theme.colors.map.route : theme.colors.map.futureRoute, lineEmissiveStrength: 1, lineWidth: 6, lineCap: 'round', lineJoin: 'round', lineOpacity: trajetoIncompativel ? 0.32 : !linhaConectada ? 0.4 : 1,
                        }} />
                    <MapboxGL.CircleLayer id="vanSemRumo" filter={FILTRO_VAN_SEM_RUMO as any}
                        style={{ circleRadius: 7, circleColor: ['case', ['get', 'incerta'], theme.colors.map.textLight, theme.colors.map.route],
                            circleStrokeWidth: 2, circleStrokeColor: theme.colors.map.surface }} />
                    <MapboxGL.SymbolLayer
                        id="vanNavegacaoLayer"
                        filter={FILTRO_VAN as any}
                        style={ESTILO_SETA_NAVEGACAO}
                    />
                </MapboxGL.ShapeSource>
            </MapboxGL.MapView>
            {viagemAtiva && execucaoRef.current && <ControlesViagem
                inicioPaisagem={layout.paisagem ? layout.inicioMapa : undefined}
                onMedirPainel={medirRodape}
                velocidadeAtual={velocidadeAtual}
                onRecalcularTrajeto={() => solicitarRotaSeNecessaria('manual')}
                recalculandoTrajeto={recalculandoRota}
                destacarRecalculo={!!erroNavegacao || estadoGps === 'fora' || estadoGps === 'contramao' || trajetoIncompativel}
                recalculoDesabilitado={loading || !online || orcamentoEsgotado}
                acaoPrincipal={acaoParadaRodape}
                onConfigurarParada={
                    viagemAtiva &&
                    proximoPonto &&
                    acaoParadaRodape?.label !== 'Ver detalhes da parada' &&
                    (
                        proximoPonto.passageiros.length > 0 ||
                        proximoPonto.tipo === 'DESTINO'
                    )
                        ? abrirConfiguracoesPassageiros
                        : undefined
                }
                distanciaRestante={distanciaRestante}
                etaMinutos={etaMinutos}
                distanciaProximaParada={estimativaProxima?.distancia ?? null}
                etaProximaParadaMinutos={estimativaProxima?.eta ?? null}
                viagemAtiva={viagemAtiva}
                onIniciarViagem={() => { }}
                onEncerrarViagem={handleEncerrarViagem}
                encerrando={finalizando}
                desembarqueColetivo={idaPrivada}
                modoCamera={modoCamera}
                onAlternarCamera={alternarModoCamera}
                onCentralizar={() => centralizarNaVan()}
                onZoomIn={() => ajustarZoom(0.5)}
                onZoomOut={() => ajustarZoom(-0.5)}
            />}
        </View>
    );
}

const styles = themedStyles(() => StyleSheet.create({
    gpsAcao: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 },
    pedidoAcao: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, marginBottom: 4, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.map.border, backgroundColor: theme.colors.map.input },
    pedidoTitulo: { fontSize: 13, fontWeight: '700', color: theme.colors.map.text },
    pedidoLegenda: { fontSize: 11, color: theme.colors.map.textLight },
    conclusaoOverlay: { flex: 1, padding: 20, justifyContent: 'center', backgroundColor: theme.colors.map.overlay },
    conclusaoCard: { padding: 18, borderRadius: 16, gap: 12, backgroundColor: theme.colors.map.surface, borderWidth: 1, borderColor: theme.colors.map.border },
    conclusaoTitulo: { color: theme.colors.map.text, fontSize: 19, fontWeight: '700' },
    conclusaoTexto: { color: theme.colors.map.textLight, fontSize: 14, lineHeight: 20 },
    conclusaoInput: { color: theme.colors.map.text, backgroundColor: theme.colors.map.input, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.map.border, padding: 12, minHeight: 82, textAlignVertical: 'top' },
    conclusaoBotao: { minHeight: 48, borderRadius: 10, backgroundColor: '#DC2626', alignItems: 'center', justifyContent: 'center' },
    conclusaoBotaoTexto: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
    conclusaoVoltar: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    fullScreenContainer: {
        flex: 1,
        backgroundColor: theme.colors.map.background,
        padding: 0,
        margin: 0,
    },

    mapa: {
        flex: 1,
    },

    falhaNavegacao: { flex: 1, backgroundColor: theme.colors.map.background },
    falhaConteudo: { flexGrow: 1, justifyContent: 'center', gap: 8 },
    detalhesPaisagem: { alignSelf: 'center', width: '100%', maxWidth: 560, maxHeight: '100%' },
    loadingContainer: {
        flex: 1,
        backgroundColor: theme.colors.map.background,
        justifyContent: 'center',
        alignItems: 'center',
    },

    loadingText: {
        color: theme.colors.map.textLight,
        marginTop: theme.spacing.sm,
        fontSize: theme.typography.size.small,
        fontWeight: '600',
    },

    markerPontoBox: {
        backgroundColor: theme.colors.map.surface,
        padding: 8,
        borderRadius: theme.borderRadius.pill,
        borderColor: theme.colors.map.route,
        borderWidth: 2,
    },

    markerDestino: {
        backgroundColor: '#EF4444',
        borderColor: '#FFFFFF',
    },

    markerEmoji: {
        fontSize: 14,
    },

    detalhesOverlay: {
        flex: 1,
        justifyContent: 'center',
        padding: 20,
        backgroundColor: theme.colors.map.overlay,
    },

    detalhesCard: {
        backgroundColor: theme.colors.map.surface,
        borderRadius: 20,
        padding: 16,
        gap: 12,
        maxHeight: '80%',
    },

    detalhesCabecalho: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },

    detalhesTitulo: {
        fontSize: 18,
        fontWeight: '600',
        color: theme.colors.map.text,
        flex: 1,
    },

    detalhesFechar: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },

    paradaContainer: { gap: 4 },
    paradaCabecalho: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
    paradaIdentidade: { flex: 1, gap: 2 },
    paradaRotulo: { color: theme.colors.map.textLight, fontSize: 11, fontWeight: '500' },
    paradaTitulo: { color: theme.colors.map.text, fontSize: 16, fontWeight: '600', lineHeight: 21 },
    paradaContagem: { color: theme.colors.map.textLight, fontSize: 12, fontWeight: '500' },
    paradaConteudo: { gap: 6, paddingBottom: 1 },
    paradaSecundario: { fontSize: 13, lineHeight: 18, color: theme.colors.map.textLight, fontWeight: '400' },
    passageiroBloco: { gap: 4 },
    passageiroLinha: { flexDirection: 'row', alignItems: 'center', gap: 9 },
    passageiroNome: { color: theme.colors.map.text, fontSize: 14, fontWeight: '600' },
    paradaIconeBotao: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.map.input },
    paradaPrimario: { backgroundColor: theme.colors.map.action, minHeight: 46, borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
    paradaPrimarioTexto: { color: theme.colors.map.actionText, fontSize: 14, fontWeight: '600', textAlign: 'center' },
    paradaDesabilitado: { opacity: 0.45 },
    paradaAcoes: { flexDirection: 'row', gap: 8 },
    paradaSecundarioBotao: { minHeight: 46, paddingHorizontal: 8, gap: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.map.input, borderRadius: 10 },
    paradaSecundarioTexto: { color: theme.colors.map.text, fontSize: 12, fontWeight: '600' },
    paradaAviso: { flexShrink: 1, color: theme.colors.map.warning, fontSize: 12, lineHeight: 16, fontWeight: '600' },
    avisoInline: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 6 },
}));
