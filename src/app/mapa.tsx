import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import MapboxGL from '@rnmapbox/maps';
import * as Location from 'expo-location';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Linking,
    ScrollView,

    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { useAppAlert } from '../contexts/AppAlertContext';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { themedStyles } from '../styles/themedStyles';

import { AsyncState } from '../components/AsyncState';
import { AppModal } from '../components/AppModal';
import { apiFetch, apiRequest, errorMessage, readApiJson } from '../config/api';
import { API_URL } from '../config/config';
import { useAuth } from '../contexts/AuthContext';
import { useFocusedPolling } from '../hooks/useFocusedPolling';
import { withDeadline } from '../services/asyncOperation';
import { atualizarChegada, chegadaAtual, conferirPainelParadas, impedimentoConclusao, restaurarConclusoes, type ChegadaPonto, type PainelParadas } from '../services/conclusaoParada';
import { validCoordinates } from '../services/location';
import { ensureNavigationLocation, NavigationLocationError } from '../services/navigationLocation';
import { alterarEstadoOperacional, mensagemErroOperacao, rotulosEstado } from '../services/operacoes';
import { assinaturaRoteiro, chaveCacheRoteiro, geometriaCompativel, dividirPontosParaDirecoes, LIMITE_WAYPOINTS_MAPBOX, pontosParaDirecoes, validarRespostaDirecoes, type ExecucaoRoteiro, type PontoNavegacao } from '../services/roteiroNavegacao';
import { consultarRoteiroOperacional } from '../services/roteiroOperacional';
import { createPositionSender } from '../services/telemetria';
import { concluirIdaConferida, encerrarViagemConferida } from '../services/viagens';
import { theme } from '../styles/theme';

import { CabecalhoMapa } from '../components/mapa/CabecalhoMapa';
import { ControlesViagem } from '../components/mapa/ControlesViagem';
import { PainelManobra } from '../components/mapa/PainelManobra';

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || '';
MapboxGL.setAccessToken(MAPBOX_TOKEN);

const IMAGENS_NAVEGACAO = {
    bevansSeta: require('../../assets/images/seta-navegacao.png'),
};
const FILTRO_ROTA_ATUAL = ['==', ['get', 'tipo'], 'rota-atual'] as const;
const FILTRO_VAN = ['==', ['get', 'tipo'], 'van'] as const;
const INTERVALO_QUADRO_MS = 32;
const INTERVALO_CAMERA_MS = 100;
const ESPERA_RETORNO_CAMERA_MS = 1200;
const DURACAO_RETORNO_CAMERA_MS = 2400;
const TOLERANCIA_RECUO_METROS = 25;

type LatLng = {
    latitude: number;
    longitude: number;
};

type Sentido = 'ida' | 'volta';

type Manobra = {
    instrucao: string;
    tipo: string;
    coordenada: [number, number];
    indiceRota: number;
};

type Projecao = {
    ponto: LatLng;
    distancia: number;
    bearing: number;
    indice: number;
    t: number;
};

type Coordenada = [number, number];
type MedidasRota = { coordenadas: Coordenada[]; acumuladas: number[] };
type ProgressoVisual = { medidas: MedidasRota; metros: number; indice: number; t: number };
type QuadroNavegacao = { posicao: LatLng; heading: number; progresso: ProgressoVisual | null };

// A linha e a van compartilham o mesmo quadro, sem depender do índice inteiro do GPS.
function medirRota(coordenadas: Coordenada[]): MedidasRota {
    const acumuladas = [0];
    for (let i = 1; i < coordenadas.length; i++) {
        acumuladas.push(acumuladas[i - 1] + distanciaMetros(
            { longitude: coordenadas[i - 1][0], latitude: coordenadas[i - 1][1] },
            { longitude: coordenadas[i][0], latitude: coordenadas[i][1] }
        ));
    }
    return { coordenadas, acumuladas };
}

function metrosProjetados(medidas: MedidasRota, projecao: Projecao): number {
    const i = projecao.indice;
    return medidas.acumuladas[i] + (medidas.acumuladas[i + 1] - medidas.acumuladas[i]) * projecao.t;
}

function quadroNaRota(medidas: MedidasRota, metros: number, headingAnterior: number): QuadroNavegacao {
    const { coordenadas, acumuladas } = medidas;
    const fim = coordenadas.length - 1;
    // Busca binária também para as amostras ao redor da posição. A linha e a
    // coordenada permanecem sobre a via; apenas a orientação antecipa a curva.
    function amostra(distancia: number) {
        const m = Math.max(0, Math.min(acumuladas[fim], distancia));
        let a = 0, b = fim;
        while (a + 1 < b) {
            const meio = (a + b) >> 1;
            if (acumuladas[meio] <= m) a = meio;
            else b = meio;
        }
        const comprimento = acumuladas[a + 1] - acumuladas[a];
        const t = comprimento > 0 ? (m - acumuladas[a]) / comprimento : 0;
        const inicio = coordenadas[a], final = coordenadas[a + 1];
        return {
            posicao: {
                longitude: inicio[0] + (final[0] - inicio[0]) * t,
                latitude: inicio[1] + (final[1] - inicio[1]) * t,
            },
            progresso: { medidas, metros: m, indice: a, t },
        };
    }
    const quadro = amostra(metros);
    const m = quadro.progresso.metros;
    const antes = amostra(m - 12).posicao;
    const depois = amostra(m + 12).posicao;
    // Uma janela curta distribui a rotação pelos metros anteriores e seguintes
    // à esquina. Evita saltos de 90 graus entre segmentos e mantém o rumo parado.
    const heading = distanciaMetros(antes, depois) > 0.5
        ? projetarNoSegmento(quadro.posicao, antes, depois).bearing
        : headingAnterior;
    return { ...quadro, heading };
}

function linhaNavegacao(coordenadas: Coordenada[], tipo: string) {
    return {
        type: 'FeatureCollection' as const,
        features: coordenadas.length >= 2 ? [{
            type: 'Feature' as const, properties: { tipo },
            geometry: { type: 'LineString' as const, coordinates: coordenadas },
        }] : [],
    };
}

function coordenadasRestantesDoTrecho(coordenadas: Coordenada[], progresso: ProgressoVisual | null, limite: number | null): Coordenada[] {
    if (coordenadas.length < 2 || limite === null || limite <= 0 || limite >= coordenadas.length) return [];
    if (!progresso || progresso.medidas.coordenadas !== coordenadas) return coordenadas.slice(0, limite + 1);
    if (progresso.metros >= progresso.medidas.acumuladas[limite]) return [];
    const { indice, t } = progresso;
    if (indice >= limite) return [];
    const a = coordenadas[indice], b = coordenadas[indice + 1];
    const corte: Coordenada = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return [corte, ...coordenadas.slice(indice + 1, limite + 1)];
}

function interpolarHeading(origem: number, alvo: number, t: number): number {
    const delta = ((alvo - origem + 180) % 360 + 360) % 360 - 180;
    return (origem + delta * t + 360) % 360;
}

type ParadaNavegacao = {
    chave: string;
    nome: string;
    ponto: LatLng;
    indiceRota: number;
};

type GeometriaSalva = {
    geoJson: any;
    coordenadas: [number, number][];
    manobras: Manobra[];
    paradas: ParadaNavegacao[];
    assinatura: string;
    pendentes: string[];
};

const RAIO_DESVIO_ROTA_METROS = 80;
const DURACAO_ANIMACAO_MS = 1900;
const JANELA_BUSCA_PROJECAO = 40;
const LIMIAR_TEMPO_FORA_ROTA_MS = 6000;
const COOLDOWN_RECALCULO_MS = 20000;

const HEADERS_PADRAO = {
    'Bypass-Tunnel-Reminder': 'true',
};

async function salvarCache<T>(chave: string, valor: T) {
    try {
        await AsyncStorage.setItem(chave, JSON.stringify(valor));
    } catch {
        // Falha no cache não deve interromper a navegação.
    }
}

async function lerCache<T>(chave: string): Promise<T | null> {
    try {
        const raw = await AsyncStorage.getItem(chave);
        return raw ? (JSON.parse(raw) as T) : null;
    } catch {
        return null;
    }
}

function distanciaMetros(a: LatLng, b: LatLng): number {
    const R = 6371000;
    const rad = Math.PI / 180;

    const dLat = (b.latitude - a.latitude) * rad;
    const dLng = (b.longitude - a.longitude) * rad;

    const lat1 = a.latitude * rad;
    const lat2 = b.latitude * rad;

    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1) *
        Math.cos(lat2) *
        Math.sin(dLng / 2) ** 2;

    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function projetarNoSegmento(
    p: LatLng,
    a: LatLng,
    b: LatLng
): {
    ponto: LatLng;
    distancia: number;
    t: number;
    bearing: number;
} {
    const metrosPorGrauLat = 111320;
    const metrosPorGrauLng =
        111320 * Math.cos((a.latitude * Math.PI) / 180);

    const toXY = (pt: LatLng) => ({
        x: (pt.longitude - a.longitude) * metrosPorGrauLng,
        y: (pt.latitude - a.latitude) * metrosPorGrauLat,
    });

    const P = toXY(p);
    const B = toXY(b);

    const ABx = B.x;
    const ABy = B.y;

    const comprimentoQuad = ABx * ABx + ABy * ABy;

    let t =
        comprimentoQuad === 0
            ? 0
            : (P.x * ABx + P.y * ABy) / comprimentoQuad;

    t = Math.max(0, Math.min(1, t));

    const projX = ABx * t;
    const projY = ABy * t;

    const latitude = a.latitude + projY / metrosPorGrauLat;
    const longitude = a.longitude + projX / metrosPorGrauLng;

    const ponto = {
        latitude,
        longitude,
    };

    const distancia = distanciaMetros(p, ponto);

    const bearing =
        (Math.atan2(ABx, ABy) * 180 / Math.PI + 360) % 360;

    return {
        ponto,
        distancia,
        t,
        bearing,
    };
}

function encontrarProjecaoNaRota(
    coordenadas: [number, number][],
    ponto: LatLng,
    indiceAnterior: number | null,
    indiceMinimo: number,
    indiceMaximo: number
): Projecao | null {
    if (coordenadas.length < 2) return null;

    // Nunca procura segmentos depois da próxima parada obrigatória.
    const minimo = Math.max(0, Math.min(coordenadas.length - 2, indiceMinimo));
    const maximo = Math.min(coordenadas.length - 2, Math.max(minimo, indiceMaximo));
    const inicio = indiceAnterior === null
        ? minimo
        : Math.max(minimo, indiceAnterior - 5);
    const fim = indiceAnterior === null
        ? maximo
        : Math.min(maximo, indiceAnterior + JANELA_BUSCA_PROJECAO);
    let melhor: Projecao | null = null;

    for (let i = inicio; i <= fim; i++) {
        const a = { longitude: coordenadas[i][0], latitude: coordenadas[i][1] };
        const b = { longitude: coordenadas[i + 1][0], latitude: coordenadas[i + 1][1] };
        const proj = projetarNoSegmento(ponto, a, b);
        if (!melhor || proj.distancia < melhor.distancia) {
            melhor = { ...proj, indice: i };
        }
    }
    // Sem fallback global: uma rua próxima não pode adiantar a viagem.
    return melhor;
}

function indiceMaisProximoSequencial(
    coordenadas: [number, number][],
    alvo: LatLng,
    inicio: number
): number {
    let melhor = Math.min(inicio, coordenadas.length - 1);
    let distancia = Infinity;
    for (let i = melhor; i < coordenadas.length; i++) {
        const d = distanciaMetros(alvo, {
            latitude: coordenadas[i][1], longitude: coordenadas[i][0],
        });
        if (d < distancia) { distancia = d; melhor = i; }
    }
    return melhor;
}

function distanciaRestanteDesde(
    coordenadas: [number, number][],
    indiceSegmento: number,
    t: number
): number {
    const [lngA, latA] = coordenadas[indiceSegmento];

    const [lngB, latB] =
        coordenadas[
        Math.min(indiceSegmento + 1, coordenadas.length - 1)
        ];

    const segmentoTotal = distanciaMetros(
        {
            latitude: latA,
            longitude: lngA,
        },
        {
            latitude: latB,
            longitude: lngB,
        }
    );

    let total = segmentoTotal * (1 - t);

    for (
        let i = indiceSegmento + 1;
        i < coordenadas.length - 1;
        i++
    ) {
        const [lA, laA] = coordenadas[i];
        const [lB, laB] = coordenadas[i + 1];

        total += distanciaMetros(
            {
                latitude: laA,
                longitude: lA,
            },
            {
                latitude: laB,
                longitude: lB,
            }
        );
    }

    return total;
}

export default function Mapa() {
    useThemeRevision();
    const Alert = useAppAlert();
    const router = useRouter();

    const { sentido, turmaId, rotaId, viagemId, modalidade } = useLocalSearchParams<{
        sentido?: string;
        turmaId?: string;
        rotaId?: string;
        viagemId?: string;
        modalidade?: string;
    }>();

    const { user } = useAuth();

    const cameraRef = useRef<MapboxGL.Camera>(null);

    const [direcaoAtual, setDirecaoAtual] = useState<Sentido>(
        (sentido as Sentido) || 'ida'
    );

    const [localizacao, setLocalizacao] = useState<LatLng | null>(null);
    const [quadroVisual, setQuadroVisual] = useState<QuadroNavegacao | null>(null);

    const [rota, setRota] = useState<PontoNavegacao[]>([]);

    const [garagem, setGaragem] = useState<LatLng | null>(null);
    const [destino, setDestino] = useState<LatLng | null>(null);

    const [geometriaRota, setGeometriaRota] = useState<any>(null);
    const [coordenadasRota, setCoordenadasRota] = useState<
        [number, number][]
    >([]);

    const [manobras, setManobras] = useState<Manobra[]>([]);
    const [manobraAtual, setManobraAtual] = useState<Manobra | null>(null);

    const [loading, setLoading] = useState(true);
    const [tentativaInicial, setTentativaInicial] = useState(0);
    const [localizacaoBloqueada, setLocalizacaoBloqueada] = useState(false);
    const [viagemAtiva, setViagemAtiva] = useState(false);
    const viagemAtivaRef = useRef(false);
    const onlineRef = useRef(true);
    const encerrandoRef = useRef(false);
    const consultandoConclusaoRef = useRef(false);
    const [conclusaoManual, setConclusaoManual] = useState<{ viagemId: number; distanciaMetros: number | null } | null>(null);
    const [motivoConclusao, setMotivoConclusao] = useState('');
    const [finalizando, setFinalizando] = useState(false);
    const usuarioAtualRef = useRef(user?.id);
    usuarioAtualRef.current = user?.id;

    const [online, setOnline] = useState(true);
    const [erroRede, setErroRede] = useState<string | null>(null);
    const [erroNavegacao, setErroNavegacao] = useState<string | null>(null);

    const [foraDaRota, setForaDaRota] = useState(false);
    const [recalculandoRota, setRecalculandoRota] = useState(false);

    const [velocidadeAtual, setVelocidadeAtual] = useState(0);
    const [horarioAtual, setHorarioAtual] = useState('');

    const [distanciaRestante, setDistanciaRestante] =
        useState<number | null>(null);

    const [etaMinutos, setEtaMinutos] = useState<number | null>(null);

    const [turmaIdAtual, setTurmaIdAtual] = useState<number | null>(null);

    const montadoRef = useRef(true);

    const coordenadasRotaRef = useRef<[number, number][]>([]);
    const manobrasRef = useRef<Manobra[]>([]);

    const direcaoAtualRef = useRef<Sentido>(direcaoAtual);
    const rotaRef = useRef<PontoNavegacao[]>([]);

    const garagemRef = useRef<LatLng | null>(null);
    const destinoRef = useRef<LatLng | null>(null);

    const ultimoIndiceProjecaoRef = useRef<number | null>(null);

    const headingRef = useRef(0);
    const ultimaCameraRef = useRef(-Infinity);
    const acompanhamentoCameraRef = useRef(true);
    const retornoCameraTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const retomadaCameraAteRef = useRef(-Infinity);
    const ultimoQuadroCameraRef = useRef<QuadroNavegacao | null>(null);
    const posicaoApresentadaRef = useRef<LatLng | null>(null);
    const quadroVisualRef = useRef<QuadroNavegacao | null>(null);
    const medidasRotaRef = useRef<MedidasRota | null>(null);
    const alvoProgressoRef = useRef<number | null>(null);

    const animFrameRef = useRef<number | null>(null);

    const controladoresAtivosRef = useRef<Set<AbortController>>(
        new Set()
    );

    const primeiroTickForaRotaRef = useRef<number | null>(null);

    const recalculandoRef = useRef(false);
    const ultimaRecalculacaoRef = useRef<number | null>(null);

    const turmaIdRef = useRef<number | null>(null);
    const viagemIdRef = useRef<number | null>(null);
    const publisherRef = useRef<ReturnType<typeof createPositionSender> | null>(null);
    if (!publisherRef.current) publisherRef.current = createPositionSender(user?.id || '', () => ({
        userId: usuarioAtualRef.current, turmaId: turmaIdRef.current, online: onlineRef.current,
        active: viagemAtivaRef.current && !encerrandoRef.current, mounted: montadoRef.current,
    }));
    const paradasRef = useRef<ParadaNavegacao[]>([]);
    // Conserva somente a apresentação anterior durante a troca de geometria.
    const indiceParadaVisualRef = useRef<number | null>(null);
    const visitadosRef = useRef<Set<string>>(new Set());
    const execucaoRef = useRef<ExecucaoRoteiro | null>(null);
    const assinaturaRef = useRef('');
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
    const [painelAberto, setPainelAberto] = useState(true);

    useFocusEffect(useCallback(() => {
        focadaRef.current = true;
        if (!acompanhamentoCameraRef.current && quadroVisualRef.current) centralizarNaVan();
        return () => {
            focadaRef.current = false;
            cancelarRetornoCamera();
            ++leituraOperacaoRef.current;
            chegadaRef.current = null;
            setChegada(null);
        };
    }, []));


    useEffect(() => {
        coordenadasRotaRef.current = coordenadasRota;
    }, [coordenadasRota]);

    useEffect(() => {
        manobrasRef.current = manobras;
    }, [manobras]);

    useEffect(() => {
        direcaoAtualRef.current = direcaoAtual;
    }, [direcaoAtual]);

    useEffect(() => {
        rotaRef.current = rota;
    }, [rota]);

    useEffect(() => {
        garagemRef.current = garagem;
    }, [garagem]);

    useEffect(() => {
        destinoRef.current = destino;
    }, [destino]);

    useEffect(() => {
        turmaIdRef.current = turmaIdAtual;
    }, [turmaIdAtual]);

    async function fetchComTimeout(
        url: string,
        options: RequestInit = {},
        timeoutMs = 20000
    ) {
        const controller = new AbortController();

        controladoresAtivosRef.current.add(controller);

        const timeoutId = setTimeout(
            () => controller.abort(),
            timeoutMs
        );

        try {
            if (!API_URL && !url.startsWith('https://api.mapbox.com/')) throw new Error('O endereço do servidor não está configurado.');
            if (API_URL && url.startsWith(API_URL + '/')) {
                return await apiFetch(url.slice(API_URL.length), {
                    ...options, signal: controller.signal, timeoutMs,
                });
            }
            return await fetch(url, {
                ...options,
                signal: controller.signal,
            });
        } finally {
            clearTimeout(timeoutId);
            controladoresAtivosRef.current.delete(controller);
        }
    }

    async function buscarRotaMapbox(
        pontos: LatLng[]
    ): Promise<{
        routeGeoJSON: any;
        coordenadas: [number, number][];
        manobras: Manobra[];
        pontosAjustados: LatLng[];
        indicesWaypoints: number[];
    }> {
        if (pontos.length > LIMITE_WAYPOINTS_MAPBOX) {
            const coordenadas: Coordenada[] = [], manobras: Manobra[] = [], pontosAjustados: LatLng[] = [], indicesWaypoints: number[] = [];
            const trechos = dividirPontosParaDirecoes(pontos);
            const execucao = execucaoRef.current;
            for (let i = 0; i < trechos.length; i++) {
                if (!montadoRef.current || execucaoRef.current !== execucao) throw new Error('A execução mudou durante a consulta.');
                const trecho = trechos[i];
                const ultimo = coordenadas.at(-1);
                // Solicita o início seguinte na coordenada viária exata onde terminou o anterior.
                const entrada = ultimo ? [{ longitude: ultimo[0], latitude: ultimo[1] }, ...trecho.slice(1)] : trecho;
                const parte = await buscarRotaMapbox(entrada);
                if (!montadoRef.current || execucaoRef.current !== execucao) throw new Error('A execução mudou durante a consulta.');
                const primeiro = parte.coordenadas[0];
                if (ultimo && distanciaMetros({ longitude: ultimo[0], latitude: ultimo[1] },
                    { longitude: primeiro[0], latitude: primeiro[1] }) > 1)
                    throw new Error('Mapbox retornou trechos desconectados. Atualize a navegação.');
                const deslocamento = ultimo ? coordenadas.length - 1 : 0;
                coordenadas.push(...parte.coordenadas.slice(ultimo ? 1 : 0));
                pontosAjustados.push(...parte.pontosAjustados.slice(ultimo ? 1 : 0));
                indicesWaypoints.push(...parte.indicesWaypoints.slice(ultimo ? 1 : 0).map(indice => indice + deslocamento));
                manobras.push(...parte.manobras.filter(a => i === trechos.length - 1 || a.tipo !== 'arrive')
                    .map(a => ({ ...a, indiceRota: a.indiceRota + deslocamento })));
            }
            if (indicesWaypoints.length !== pontos.length) throw new Error('O roteiro dividido perdeu pontos obrigatórios.');
            return { routeGeoJSON: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coordenadas } },
                coordenadas, manobras, pontosAjustados, indicesWaypoints };
        }

        if (!MAPBOX_TOKEN) {
            throw new Error('Token do Mapbox ausente');
        }

        const waypoints = pontos
            .map((p) => `${p.longitude},${p.latitude}`)
            .join(';');

        const url =
            `https://api.mapbox.com/directions/v5/mapbox/driving/${waypoints}` +
            `?geometries=geojson&overview=full&steps=true&language=pt-BR&access_token=${MAPBOX_TOKEN}`;

        const res = await fetchComTimeout(url, {}, 15000);

        const data = await readApiJson<any>(res);
        validarRespostaDirecoes(data, pontos.length);

        const rotaEscolhida = data.routes[0];

        const routeGeoJSON = {
            type: 'Feature',
            properties: {},
            geometry: rotaEscolhida.geometry,
        };

        const geometryCoords = rotaEscolhida.geometry.coordinates;

        const manobras: Manobra[] = [];

        rotaEscolhida.legs?.forEach((leg: any) => {
            leg.steps?.forEach((s: any) => {
                if (!s.maneuver?.instruction) return;

                const loc = s.maneuver.location;

                let idxRota = geometryCoords.findIndex(
                    (c: any) => c[0] === loc[0] && c[1] === loc[1]
                );

                if (idxRota === -1) {
                    let minD = Infinity;

                    for (let i = 0; i < geometryCoords.length; i++) {
                        const d = distanciaMetros(
                            {
                                longitude: geometryCoords[i][0],
                                latitude: geometryCoords[i][1],
                            },
                            {
                                longitude: loc[0],
                                latitude: loc[1],
                            }
                        );

                        if (d < minD) {
                            minD = d;
                            idxRota = i;
                        }
                    }
                }

                manobras.push({
                    instrucao: s.maneuver.instruction,
                    tipo:
                        s.maneuver.type +
                        (s.maneuver.modifier
                            ? `_${s.maneuver.modifier}`
                            : ''),
                    coordenada: loc,
                    indiceRota: idxRota,
                });
            });
        });

        manobras.sort(
            (a, b) => a.indiceRota - b.indiceRota
        );

        if (!Array.isArray(data.waypoints) || data.waypoints.length !== pontos.length) {
            throw new Error('Mapbox não retornou todos os pontos obrigatórios');
        }
        const pontosAjustados: LatLng[] = data.waypoints.map((w: any) => ({
            longitude: Number(w.location[0]), latitude: Number(w.location[1]),
        }));
        const indicesWaypoints: number[] = [];
        let ultimo = 0;
        for (const ponto of pontosAjustados) {
            ultimo = indiceMaisProximoSequencial(geometryCoords, ponto, ultimo);
            indicesWaypoints.push(ultimo);
        }
        return { routeGeoJSON, coordenadas: geometryCoords, manobras, pontosAjustados, indicesWaypoints };
    }

    useEffect(() => {
        const atualizarRelogio = () => {
            const agora = new Date();

            setHorarioAtual(
                agora.toLocaleTimeString('pt-BR', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                })
            );
        };

        atualizarRelogio();

        const timer = setInterval(atualizarRelogio, 1000);

        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        // Old queue entries have no identity/turma/trip context and must never be replayed.
        void AsyncStorage.removeItem('@bevans:fila_localizacoes').catch(() => { });
        const unsubscribe = NetInfo.addEventListener(state => {
            const available = state.isConnected !== false && state.isInternetReachable !== false;
            onlineRef.current = available;
            setOnline(available);
            if (!available) setErroRede('Sem conexão. Novas posições serão enviadas quando a rede voltar.');
        });
        return unsubscribe;
    }, []);

    async function enviarLocalizacao(ponto: LatLng & { precisao?: number; observadoEm?: string }) {
        return publisherRef.current?.send(ponto) ?? false;
    }

    // Segue o quadro realmente exibido, não a próxima posição bruta do GPS.
    // Limita comandos nativos e usa uma transição curta para acompanhar as curvas.
    function seguirCamera(quadro: QuadroNavegacao, forcar = false, recentralizar = false) {
        if (!montadoRef.current || !focadaRef.current || !cameraRef.current || !acompanhamentoCameraRef.current) return;
        const agora = Date.now();
        if (!recentralizar && agora < retomadaCameraAteRef.current) return;
        if (!forcar && agora - ultimaCameraRef.current < INTERVALO_CAMERA_MS) return;
        const anterior = ultimoQuadroCameraRef.current;
        if (!forcar && anterior && distanciaMetros(anterior.posicao, quadro.posicao) < 0.15 &&
            Math.abs(((quadro.heading - anterior.heading + 540) % 360) - 180) < 0.4) return;
        ultimaCameraRef.current = agora;
        ultimoQuadroCameraRef.current = quadro;
        cameraRef.current.setCamera({
            centerCoordinate: [quadro.posicao.longitude, quadro.posicao.latitude],
            heading: quadro.heading,
            zoomLevel: 18,
            pitch: 65,
            animationMode: recentralizar ? 'easeTo' : 'linearTo',
            animationDuration: recentralizar ? DURACAO_RETORNO_CAMERA_MS : INTERVALO_CAMERA_MS + 20,
        });
    }

    function cancelarRetornoCamera() {
        if (retornoCameraTimerRef.current !== null) {
            clearTimeout(retornoCameraTimerRef.current);
            retornoCameraTimerRef.current = null;
        }
    }

    function centralizarNaVan() {
        cancelarRetornoCamera();
        if (!montadoRef.current || !focadaRef.current) return;
        acompanhamentoCameraRef.current = true;
        // A transição nativa deve terminar antes de qualquer comando curto de
        // acompanhamento, inclusive os disparados pelo último quadro do GPS.
        retomadaCameraAteRef.current = Date.now() + DURACAO_RETORNO_CAMERA_MS + INTERVALO_CAMERA_MS;
        if (quadroVisualRef.current) seguirCamera(quadroVisualRef.current, true, true);
    }

    function agendarRetornoCamera() {
        if (acompanhamentoCameraRef.current || retornoCameraTimerRef.current !== null ||
            !montadoRef.current || !focadaRef.current) return;
        retornoCameraTimerRef.current = setTimeout(() => {
            retornoCameraTimerRef.current = null;
            centralizarNaVan();
        }, ESPERA_RETORNO_CAMERA_MS);
    }

    function publicarQuadro(quadro: QuadroNavegacao, forcarCamera = false) {
        const anterior = quadroVisualRef.current;
        quadroVisualRef.current = quadro;
        posicaoApresentadaRef.current = quadro.posicao;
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
    }

    function animarParaNovaPosicao(novaPos: LatLng, projecao: Projecao | null, headingGPS: number | null) {
        cancelarAnimacaoVisual();
        const anterior = quadroVisualRef.current;
        const origem = anterior?.posicao ?? novaPos;
        const headingOrigem = anterior?.heading ?? headingRef.current;
        const medidas = medidasRotaRef.current;
        const naRota = !!projecao && !!medidas && medidas.coordenadas.length > 1;
        const progressoAnterior = anterior?.progresso;
        const mesmoTrajeto = naRota && progressoAnterior?.medidas === medidas;
        const metrosAlvo = naRota ? metrosProjetados(medidas!, projecao!) : null;
        const metrosOrigem = mesmoTrajeto ? progressoAnterior!.metros : metrosAlvo;
        // Jitter de GPS não faz a linha crescer novamente. Um recuo real é tratado como desvio.
        const alvo = metrosAlvo !== null && metrosOrigem !== null
            ? Math.max(metrosOrigem, metrosAlvo, alvoProgressoRef.current ?? metrosAlvo)
            : null;
        if (alvo !== null) alvoProgressoRef.current = alvo;
        const inicio = Date.now();
        let ultimoQuadro = -Infinity;

        const passo = () => {
            if (!montadoRef.current || medidasRotaRef.current !== medidas) return;
            const agora = Date.now();
            const fracao = Math.min(1, Math.max(0, (agora - inicio) / DURACAO_ANIMACAO_MS));
            if (fracao === 1 || agora - ultimoQuadro >= INTERVALO_QUADRO_MS) {
                ultimoQuadro = agora;
                // A interpolação percorre a polilinha viária por distância acumulada.
                // Não corta a esquina em linha reta entre dois pontos GPS.
                // GPS chega aproximadamente a cada 2 s; velocidade visual contínua
                // evita frear e acelerar artificialmente em cada amostra.
                const t = fracao;
                if (naRota && alvo !== null && metrosOrigem !== null) {
                    const quadro = quadroNaRota(medidas!, metrosOrigem + (alvo - metrosOrigem) * t, headingOrigem);
                    publicarQuadro(quadro, fracao === 1);
                } else {
                    // Fora da via, preserve o último recorte confirmado; não invente uma linha
                    // ligando a van à rua. O recálculo oficial continua responsável pelo desvio.
                    publicarQuadro({
                        posicao: { latitude: origem.latitude + (novaPos.latitude - origem.latitude) * t,
                            longitude: origem.longitude + (novaPos.longitude - origem.longitude) * t },
                        heading: interpolarHeading(headingOrigem, headingGPS ?? headingOrigem, t),
                        progresso: progressoAnterior ?? null,
                    }, fracao === 1);
                }
            }
            if (fracao < 1) animFrameRef.current = requestAnimationFrame(passo);
            else animFrameRef.current = null;
        };
        passo();
    }

    // A origem do snapshot é referência cadastral, não uma parada a concluir.
    // A van pode começar de onde estiver. O destino é o fim, não embarque.
    function quantidadeParadasEmbarque(paradas: ParadaNavegacao[]): number {
        return paradas.filter(parada => rotaRef.current.some(p =>
            p.chave === parada.chave && p.tipo !== 'ORIGEM' && p.tipo !== 'DESTINO'
        )).length;
    }

    function aplicarGeometria(
        geoJson: any,
        coordenadas: [number, number][],
        manobrasCalculadas: Manobra[],
        paradas: ParadaNavegacao[]
    ) {
        setGeometriaRota(geoJson);
        setCoordenadasRota(coordenadas);
        coordenadasRotaRef.current = coordenadas;
        cancelarAnimacaoVisual();
        const medidas = medirRota(coordenadas);
        medidasRotaRef.current = medidas;
        alvoProgressoRef.current = null;
        const posicao = posicaoApresentadaRef.current;
        if (posicao && coordenadas.length > 1) {
            // A geometria nova começa na posição solicitada; só procure no começo
            // para não saltar para uma rua sobreposta mais adiante no percurso.
            const limite = Math.min(20, Math.max(0, (paradas[0]?.indiceRota ?? 1) - 1));
            const proj = encontrarProjecaoNaRota(coordenadas, posicao, null, 0, limite);
            if (proj && proj.distancia <= RAIO_DESVIO_ROTA_METROS) {
                const metros = metrosProjetados(medidas, proj);
                alvoProgressoRef.current = metros;
                publicarQuadro(quadroNaRota(medidas, metros, headingRef.current));
            } else publicarQuadro({ posicao, heading: headingRef.current, progresso: null });
        }
        setManobras(manobrasCalculadas);
        manobrasRef.current = manobrasCalculadas;
        setManobraAtual(manobrasCalculadas[0] || null);
        paradasRef.current = paradas;
        indiceParadaVisualRef.current = null;
        indiceMinimoRef.current = 0;
        ultimoIndiceProjecaoRef.current = null;
        chegadaRef.current = null;
        setChegada(null);
        setProximaParada(paradas[0]?.nome || null);
        setParadasRestantes(quantidadeParadasEmbarque(paradas));
    }

    async function lerPainelAtual(execucao: ExecucaoRoteiro, signal?: AbortSignal): Promise<PainelParadas> {
        const status = await apiRequest<{ status: string; viagemId: number; sentido: string; modalidade?: string; rotaPublicaId?: number }>(
            `/rota/status-atual?turmaId=${execucao.turmaId}`, { signal }
        );
        if (status?.status !== 'ATIVA' || status.viagemId !== execucao.viagemId || status.sentido !== execucao.sentido ||
            (execucao.rotaPublicaId !== undefined
                ? status.modalidade !== 'PUBLICA' || status.rotaPublicaId !== execucao.rotaPublicaId
                : status.modalidade === 'PUBLICA')) {
            throw new Error('A execução da viagem mudou. Atualize a navegação antes de concluir.');
        }
        const painel = await apiRequest<PainelParadas>(`/operacoes/VIAGEM/${execucao.viagemId}`, { signal });
        conferirPainelParadas(rotaRef.current, painel, execucao.viagemId, execucao.sentido);
        return painel;
    }

    async function atualizarOperacao(signal: AbortSignal) {
        const execucao = execucaoRef.current;
        if (!execucao || confirmandoParadaRef.current) return;
        const leitura = ++leituraOperacaoRef.current;
        let reconciliando = false;
        try {
            const painel = await lerPainelAtual(execucao, signal);
            if (signal.aborted || !montadoRef.current || execucao !== execucaoRef.current ||
                leitura !== leituraOperacaoRef.current || confirmandoParadaRef.current) return;
            setPainelOperacional(painel);
            const sentidoPrivado = execucao.privadaConfirmada ? execucao.sentido : undefined;
            const confirmacao = sentidoPrivado ? 'OPERACIONAL' : 'MOTORISTA';
            const validas = restaurarConclusoes({
                confirmacao, assinatura: assinaturaRef.current,
                chaves: Array.from(visitadosRef.current)
            }, assinaturaRef.current, rotaRef.current, painel, sentidoPrivado);
            const mudou = validas.size !== visitadosRef.current.size;
            const pendentes = rotaRef.current.filter(p => p.tipo !== 'ORIGEM' && !validas.has(p.chave));
            // Se a consulta viária falhar, o próximo polling tenta novamente,
            // mesmo quando o estado dos passageiros já está sincronizado.
            const precisaGeometria = pendentes.length > 0 && paradasRef.current.length === 0;
            if (mudou || precisaGeometria) {
                confirmandoParadaRef.current = true; setConfirmandoParada(true); reconciliando = true;
                if (mudou) {
                    const avancou = validas.size > visitadosRef.current.size;
                    await AsyncStorage.setItem(chaveCacheRoteiro('visitadas', execucao), JSON.stringify({
                        confirmacao, assinatura: assinaturaRef.current, chaves: Array.from(validas),
                    }));
                    if (signal.aborted || !montadoRef.current || execucao !== execucaoRef.current || leitura !== leituraOperacaoRef.current) return;
                    visitadosRef.current = validas;
                    chegadaRef.current = null; setChegada(null);
                    setFeedbackParada(avancou ? 'Confirmação registrada.' : 'Registro operacional alterado. A parada voltou a ficar pendente.');

                    // Não limpe o estado visual: isso desmontava o MapView.
                    // Suspenda apenas a navegação baseada na geometria anterior.
                    indiceParadaVisualRef.current = paradasRef.current[0]?.indiceRota ?? indiceParadaVisualRef.current;
                    paradasRef.current = [];
                    coordenadasRotaRef.current = [];
                    cancelarAnimacaoVisual();
                    medidasRotaRef.current = null;
                    alvoProgressoRef.current = null;
                    manobrasRef.current = [];
                    setManobraAtual(null);
                    setDistanciaRestante(null); setEtaMinutos(null);
                    setProximaParada(pendentes[0]?.nome || null);
                    setParadasRestantes(pendentes.filter(p => p.tipo !== 'DESTINO').length);
                }
                if (pendentes.length) {
                    const posicao = posicaoApresentadaRef.current;
                    if (posicao) await carregarGeometriaRota(pendentes, posicao);
                } else {
                    indiceParadaVisualRef.current = null;
                    medidasRotaRef.current = null;
                    alvoProgressoRef.current = null;
                    setGeometriaRota(null); setCoordenadasRota([]);
                    setDistanciaRestante(0); setEtaMinutos(0);
                }
            }
        } catch (error) {
            if (!signal.aborted && montadoRef.current && execucao === execucaoRef.current && leitura === leituraOperacaoRef.current) {
                setPainelOperacional(null);
                setFeedbackParada(mensagemErroOperacao(error,'consulta'));
            }
        } finally {
            if (reconciliando) {
                confirmandoParadaRef.current = false;
                if (montadoRef.current) setConfirmandoParada(false);
            }
        }
    }
    useFocusedPolling(atualizarOperacao, 10000, !loading && viagemAtiva && user?.id ? `${user.id}:${viagemIdRef.current}` : false);

    function abrirConfiguracoesPassageiros() {
        if (!execucaoRef.current || confirmandoParadaRef.current || encerrandoRef.current) return;
        chegadaRef.current = null; setChegada(null);
        router.push({ pathname: '/controle-viagem', params: { tipo: 'VIAGEM', id: String(execucaoRef.current.viagemId) } });
    }

    // IDA confirma embarque; VOLTA privada confirma diretamente a entrega.
    async function confirmarPessoaNoMapa(chave: string, alunoId: number) {
        const execucao = execucaoRef.current;
        if (!execucao?.privadaConfirmada || confirmandoParadaRef.current || encerrandoRef.current ||
            !onlineRef.current || paradasRef.current[0]?.chave !== chave) return;
        const ponto = rotaRef.current.find(p => p.chave === chave);
        if (!ponto?.passageiros.some(p => p.id === alunoId)) return;
        confirmandoParadaRef.current = true; setConfirmandoParada(true); setFeedbackParada('');
        const leitura = ++leituraOperacaoRef.current;
        try {
            const painel = await lerPainelAtual(execucao);
            if (!montadoRef.current || !focadaRef.current || execucao !== execucaoRef.current ||
                leitura !== leituraOperacaoRef.current || paradasRef.current[0]?.chave !== chave || !onlineRef.current) return;
            const registro = painel.registros.find(r => r.alunoId === alunoId);
            const embarque = execucao.sentido === 'IDA';
            if (registro && (registro.estado === 'AGUARDANDO' || (!embarque && registro.estado === 'EMBARCADO'))) {
                await alterarEstadoOperacional('VIAGEM', String(execucao.viagemId), registro, true,
                    embarque ? 'EMBARCADO' : 'DESEMBARCADO');
            }
        } catch (error) {
            if (montadoRef.current) setErroRede(mensagemErroOperacao(error));
        } finally {
            confirmandoParadaRef.current = false;
            if (montadoRef.current) setConfirmandoParada(false);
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
        confirmandoParadaRef.current = true;
        setConfirmandoParada(true); setFeedbackParada('');
        const leitura = ++leituraOperacaoRef.current;
        try {
            if (!onlineRef.current) throw new Error('Conecte-se para conferir a operação antes de concluir.');
            if (!chegadaAtual(chegadaRef.current, chave, Date.now())) throw new Error('Aguardando chegada com GPS preciso e recente.');
            setPainelOperacional(null);
            const painel = await lerPainelAtual(execucao);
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
            if (!onlineRef.current || !chegadaAtual(chegadaRef.current, chave, Date.now())) {
                throw new Error('A conexão ou a chegada mudou durante a consulta. Confira antes de concluir.');
            }
            const chaves = [...visitadosRef.current, chave];
            // Persistência bem-sucedida é necessária: cache de GPS v4 nunca é aceito como conclusão.
            await AsyncStorage.setItem(chaveCacheRoteiro('visitadas', execucao), JSON.stringify({
                confirmacao, assinatura: assinaturaRef.current, chaves,
            }));
            if (!montadoRef.current || execucao !== execucaoRef.current || paradasRef.current[0]?.chave !== chave) return;
            visitadosRef.current = new Set(chaves);
            const concluida = paradasRef.current.shift()!;
            indiceMinimoRef.current = Math.min(Math.max(0, coordenadasRotaRef.current.length - 2), concluida.indiceRota);
            ultimoIndiceProjecaoRef.current = indiceMinimoRef.current;
            chegadaRef.current = null; setChegada(null);
            setProximaParada(paradasRef.current[0]?.nome || null);
            setParadasRestantes(quantidadeParadasEmbarque(paradasRef.current));
            if (!paradasRef.current.length) {
                setDistanciaRestante(0); setEtaMinutos(0); setManobraAtual(null);
            }
            setFeedbackParada(`Parada concluída: ${ponto.nome}.`);
        } catch (error) {
            if (montadoRef.current && execucao === execucaoRef.current) setFeedbackParada(mensagemErroOperacao(error,'consulta'));
        } finally {
            confirmandoParadaRef.current = false;
            if (montadoRef.current) setConfirmandoParada(false);
        }
    }

    async function recalcularRotaAPartirDe(
        origemAtual: LatLng
    ) {
        if (recalculandoRef.current) return;

        const garagemAtual = garagemRef.current;
        const destinoAtual = destinoRef.current;

        if (!garagemAtual || !destinoAtual) return;

        recalculandoRef.current = true;

        if (montadoRef.current) {
            setRecalculandoRota(true);
        }

        try {
            const pendentes = rotaRef.current.filter(p => p.tipo !== 'ORIGEM' && !visitadosRef.current.has(p.chave));
            if (!pendentes.length) return;
            const execucao = execucaoRef.current;
            const assinatura = assinaturaRef.current;
            const pontosOrdenados = pontosParaDirecoes(origemAtual, pendentes);

            const {
                routeGeoJSON,
                coordenadas,
                manobras: manobrasCalculadas,
                indicesWaypoints,
            } = await buscarRotaMapbox(pontosOrdenados);

            if (!montadoRef.current) return;
            if (execucao !== execucaoRef.current || assinatura !== assinaturaRef.current ||
                JSON.stringify(pendentes.map(p => p.chave)) !== JSON.stringify(
                    rotaRef.current.filter(p => p.tipo !== 'ORIGEM' && !visitadosRef.current.has(p.chave)).map(p => p.chave))) return;

            const geoJsonValido = {
                type: 'FeatureCollection',
                features: [
                    {
                        type: 'Feature',
                        properties: {},
                        geometry: routeGeoJSON.geometry,
                    },
                ],
            };

            const paradas = pendentes.map((p, i) => ({
                chave: p.chave, nome: p.nome, ponto: { latitude: p.latitude, longitude: p.longitude },
                indiceRota: indicesWaypoints[i + 1],
            }));
            aplicarGeometria(geoJsonValido, coordenadas, manobrasCalculadas, paradas);
            if (execucao) await salvarCache(chaveCacheRoteiro('geometria', execucao), {
                geoJson: geoJsonValido, coordenadas, manobras: manobrasCalculadas,
                paradas, assinatura, pendentes: pendentes.map(p => p.chave),
            } as GeometriaSalva);

            primeiroTickForaRotaRef.current = null;

            setForaDaRota(false);
            setErroNavegacao(null);
            setErroRede(null);
        } catch (error) {
            if (montadoRef.current) {
                setErroNavegacao(errorMessage(error, 'Falha ao recalcular a rota automaticamente.'));
            }
        } finally {
            recalculandoRef.current = false;

            if (montadoRef.current) {
                setRecalculandoRota(false);
            }
        }
    }

    useEffect(() => {
        montadoRef.current = true;
        let ativo = true;

        let locationSubscription:
            | Location.LocationSubscription
            | null = null;

        const iniciarSistema = async () => {
            // Uma nova tentativa não mantém a geometria ou o progresso de uma consulta anterior.
            setGaragem(null);
            setDestino(null);
            setRota([]);
            rotaRef.current = [];
            visitadosRef.current = new Set();
            assinaturaRef.current = '';
            setGeometriaRota(null);
            setCoordenadasRota([]);
            coordenadasRotaRef.current = [];
            cancelarAnimacaoVisual();
            medidasRotaRef.current = null;
            alvoProgressoRef.current = null;
            quadroVisualRef.current = null;
            ultimaCameraRef.current = -Infinity;
            cancelarRetornoCamera();
            acompanhamentoCameraRef.current = true;
            retomadaCameraAteRef.current = -Infinity;
            ultimoQuadroCameraRef.current = null;
            posicaoApresentadaRef.current = null;
            setQuadroVisual(null);
            paradasRef.current = [];
            indiceParadaVisualRef.current = null;
            setProximaParada(null);
            setParadasRestantes(0);
            execucaoRef.current = null;
            chegadaRef.current = null; setChegada(null);
            setPainelOperacional(null); setFeedbackParada(''); setConclusaoManual(null);
            setErroNavegacao(null);
            let direcaoDefinitiva: Sentido =
                (sentido as Sentido) || 'ida';

            setLocalizacaoBloqueada(false);
            try {
                if (!await ensureNavigationLocation(() => ativo)) return;
            } catch (error) {
                if (!ativo) return;
                setLocalizacaoBloqueada(error instanceof NavigationLocationError && error.reason === 'blocked');
                setErroRede(errorMessage(error));
                await carregarGaragemERota(direcaoDefinitiva, null, () => ativo);
                return;
            }

            let posicaoInicial: LatLng | null = null;

            try {
                const locAtual =
                    await withDeadline(() => Location.getCurrentPositionAsync({
                        accuracy: Location.Accuracy.High,
                    }), { timeoutMs: 20000 });


                if (validCoordinates(locAtual.coords.latitude, locAtual.coords.longitude)) {
                    posicaoInicial = {
                        latitude: locAtual.coords.latitude,
                        longitude: locAtual.coords.longitude,
                    };

                    setLocalizacao(posicaoInicial);

                    publicarQuadro({ posicao: posicaoInicial, heading: headingRef.current, progresso: null });
                }
            } catch {
                const ultima = await withDeadline(() => Location.getLastKnownPositionAsync({ maxAge: 60000 }), { timeoutMs: 5000 }).catch(() => null);
                if (ultima && validCoordinates(ultima.coords.latitude, ultima.coords.longitude)) {
                    posicaoInicial = {
                        latitude: ultima.coords.latitude,
                        longitude: ultima.coords.longitude,
                    };
                    setLocalizacao(posicaoInicial);
                    publicarQuadro({ posicao: posicaoInicial, heading: headingRef.current, progresso: null });
                }
            }

            if (!posicaoInicial) {
                setErroRede('Não foi possível obter uma posição para iniciar a navegação. Confira se o GPS está ligado.');
                await carregarGaragemERota(direcaoDefinitiva, null, () => ativo);
                return;
            }

            await carregarGaragemERota(
                direcaoDefinitiva,
                posicaoInicial,
                () => ativo
            );

            if (!ativo) return;

            if (quadroVisualRef.current) seguirCamera(quadroVisualRef.current, true);

            locationSubscription =
                await Location.watchPositionAsync(
                    {
                        accuracy:
                            Location.Accuracy.BestForNavigation,
                        timeInterval: 2000,
                        distanceInterval: 1,
                    },
                    (loc) => {
                        if (!ativo) return;
                        if (!validCoordinates(loc.coords.latitude, loc.coords.longitude)) return;

                        const pontoBruto: LatLng = {
                            latitude: loc.coords.latitude,
                            longitude: loc.coords.longitude,
                        };

                        const velocidadeKmh =
                            loc.coords.speed &&
                                loc.coords.speed > 0
                                ? Number(
                                    (
                                        loc.coords.speed * 3.6
                                    ).toFixed(0)
                                )
                                : 0;

                        setLocalizacao(pontoBruto);
                        setVelocidadeAtual(velocidadeKmh);

                        let posicaoFinal = pontoBruto;

                        let projecao: Projecao | null = null;

                        const coords =
                            coordenadasRotaRef.current;

                        if (coords.length > 1 && paradasRef.current.length > 0) {
                            const parada = paradasRef.current[0];
                            const novaChegada = focadaRef.current ? atualizarChegada(chegadaRef.current, parada.chave,
                                distanciaMetros(pontoBruto, parada.ponto), loc.coords.accuracy ?? Infinity,
                                loc.coords.speed === null || loc.coords.speed === undefined ? Infinity : loc.coords.speed * 3.6,
                                loc.timestamp, Date.now()) : null;
                            chegadaRef.current = novaChegada;
                            setChegada(novaChegada);
                            // O GPS só indica chegada. Apenas a ação explícita pode remover o próximo ponto.

                            const limite = parada
                                ? Math.max(indiceMinimoRef.current, parada.indiceRota - 1)
                                : coords.length - 2;
                            projecao = encontrarProjecaoNaRota(
                                coords, pontoBruto, ultimoIndiceProjecaoRef.current,
                                indiceMinimoRef.current, limite
                            );

                            const medidas = medidasRotaRef.current;
                            const recuouDeVerdade = !!projecao && !!medidas && alvoProgressoRef.current !== null &&
                                metrosProjetados(medidas, projecao) < alvoProgressoRef.current - TOLERANCIA_RECUO_METROS;
                            if (projecao && projecao.distancia <= RAIO_DESVIO_ROTA_METROS && !recuouDeVerdade) {
                                ultimoIndiceProjecaoRef.current = projecao.indice;
                                posicaoFinal = projecao.ponto;
                                primeiroTickForaRotaRef.current = null;
                                setForaDaRota(false);
                                const restante = distanciaRestanteDesde(
                                    coords, projecao.indice, projecao.t
                                );
                                setDistanciaRestante(restante);
                                const velocidadeParaCalculo = velocidadeKmh > 5 ? velocidadeKmh : 25;
                                setEtaMinutos(Math.max(0, Math.ceil(
                                    (restante / 1000 / velocidadeParaCalculo) * 60
                                )));
                            } else {
                                projecao = null;
                                if (primeiroTickForaRotaRef.current === null) {
                                    primeiroTickForaRotaRef.current = Date.now();
                                }
                                if (Date.now() - primeiroTickForaRotaRef.current >= LIMIAR_TEMPO_FORA_ROTA_MS) {
                                    setForaDaRota(true);
                                    const agora = Date.now();
                                    if (!recalculandoRef.current &&
                                        (ultimaRecalculacaoRef.current === null ||
                                            agora - ultimaRecalculacaoRef.current > COOLDOWN_RECALCULO_MS)) {
                                        ultimaRecalculacaoRef.current = agora;
                                        void recalcularRotaAPartirDe(pontoBruto);
                                    }
                                }
                            }
                        }

                        const headingGPS = typeof loc.coords.heading === 'number' && loc.coords.heading >= 0 && velocidadeKmh > 3
                            ? loc.coords.heading : null;
                        animarParaNovaPosicao(posicaoFinal, projecao, headingGPS);

                        const manobrasAtuais =
                            manobrasRef.current;

                        if (
                            manobrasAtuais.length > 0 &&
                            projecao
                        ) {
                            const proxima =
                                manobrasAtuais.find(
                                    (m) =>
                                        m.indiceRota >=
                                        projecao!.indice
                                ) ||
                                manobrasAtuais[
                                manobrasAtuais.length - 1
                                ];

                            setManobraAtual(proxima);
                        }

                        // A proximidade do GPS não confirma embarque.
                        // A confirmação será implementada com persistência no backend.

                        enviarLocalizacao({ ...pontoBruto, precisao: loc.coords.accuracy ?? undefined, observadoEm: new Date(loc.timestamp).toISOString() })
                            .then(enviado => {
                                if (ativo && enviado) {
                                    setErroRede(null);
                                }
                            })
                            .catch(error => {
                                if (ativo) {
                                    setErroRede(
                                        `Não foi possível atualizar a localização. ${errorMessage(error)}`
                                    );
                                }
                            });
                    }
                );
            if (!ativo) locationSubscription.remove();
        };

        iniciarSistema().catch(error => {
            if (ativo) {
                setLocalizacaoBloqueada(error instanceof NavigationLocationError && error.reason === 'blocked');
                setErroRede(errorMessage(error));
                setLoading(false);
            }
        });

        return () => {
            ativo = false;
            montadoRef.current = false;
            cancelarRetornoCamera();
            publisherRef.current?.cancel();

            if (locationSubscription) {
                locationSubscription.remove();
            }

            if (animFrameRef.current) {
                cancelAnimationFrame(animFrameRef.current);
            }

            controladoresAtivosRef.current.forEach((c) =>
                c.abort()
            );

            controladoresAtivosRef.current.clear();
        };
    }, [tentativaInicial, turmaId, sentido, rotaId, viagemId, modalidade, user?.id]);

    async function carregarGaragemERota(
        direcaoUsada: Sentido,
        posicaoInicial: LatLng | null,
        vigente: () => boolean
    ) {
        let garagemCarregada: LatLng | null = null;
        let destinoCarregado: LatLng | null = null;

        let rotaCarregada: PontoNavegacao[] = [];
        let painelCarregado: PainelParadas | null = null;


        try {
            if (!user?.id) {
                throw new Error('Usuário não autenticado');
            }

            const resTurmas = await fetchComTimeout(
                `${API_URL}/turmas/motorista/${user.id}`,
                {
                    headers: HEADERS_PADRAO,
                }
            );

            if (!resTurmas.ok) {
                throw new Error(
                    'Erro ao buscar turmas do motorista'
                );
            }

            const turmas = await readApiJson<any>(resTurmas);

            if (!turmas || turmas.length === 0) {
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
            for (const turma of candidatas) {
                const resStatus = await fetchComTimeout(
                    `${API_URL}/rota/status-atual?turmaId=${turma.id}`,
                    { headers: HEADERS_PADRAO }, 6000
                );
                const status = await readApiJson<any>(resStatus);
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
                throw new Error('Não há viagem ativa confirmada para esta turma.');
            }
            if (viagemId && (!/^[1-9]\d*$/.test(viagemId) || Number(viagemId)!==viagemIdAtiva)) throw new Error('A viagem selecionada não está mais ativa. Volte à gestão e abra a execução atual.');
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

            const controller = new AbortController();
            controladoresAtivosRef.current.add(controller);
            try {
                rotaCarregada = await consultarRoteiroOperacional(viagemIdAtiva, controller.signal);
                const operacao = await apiRequest<PainelParadas>(
                    `/operacoes/VIAGEM/${viagemIdAtiva}`, { signal: controller.signal }
                );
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
            const execucao: ExecucaoRoteiro = {
                usuarioId: user.id, turmaId: Number(turmaAtual.id), viagemId: viagemIdAtiva,
                sentido: direcaoUsada.toUpperCase() as 'IDA' | 'VOLTA',
                rotaPublicaId: publicacaoAtiva, privadaConfirmada,
            };
            const assinatura = assinaturaRoteiro(execucao, rotaCarregada);
            const visitasSalvas = await lerCache(chaveCacheRoteiro('visitadas', execucao));
            if (!vigente()) return;
            execucaoRef.current = execucao;
            assinaturaRef.current = assinatura;
            if (!painelCarregado) throw new Error('Estado operacional indisponível.');
            visitadosRef.current = restaurarConclusoes(visitasSalvas, assinatura, rotaCarregada, painelCarregado,
                execucao.privadaConfirmada ? execucao.sentido : undefined);
        } catch (e) {
            if (!vigente()) return;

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
            Alert.alert(
                'Navegação indisponível',
                'Não foi possível confirmar os pontos desta viagem. Atualize a rota antes de navegar.'
            );

            setLoading(false);
            return;
        }

        setGaragem(garagemCarregada);
        garagemRef.current = garagemCarregada;

        setDestino(destinoCarregado);
        destinoRef.current = destinoCarregado;

        setRota(rotaCarregada);
        rotaRef.current = rotaCarregada;

        setDirecaoAtual(direcaoUsada);
        direcaoAtualRef.current = direcaoUsada;

        if (posicaoInicial) await carregarGeometriaRota(
            rotaCarregada.filter(p => p.tipo !== 'ORIGEM' && !visitadosRef.current.has(p.chave)),
            posicaoInicial
        );

        if (montadoRef.current && vigente()) {
            setLoading(false);
        }
    }

    async function carregarGeometriaRota(pendentes: PontoNavegacao[], posicaoAtual: LatLng) {
        const execucao = execucaoRef.current;
        const assinatura = assinaturaRef.current;
        if (!execucao || !pendentes.length) return;
        const vigente = () => montadoRef.current && execucao === execucaoRef.current &&
            assinatura === assinaturaRef.current && JSON.stringify(pendentes.map(p => p.chave)) === JSON.stringify(
                rotaRef.current.filter(p => p.tipo !== 'ORIGEM' && !visitadosRef.current.has(p.chave)).map(p => p.chave));
        try {
            const pontosOrdenados = pontosParaDirecoes(posicaoAtual, pendentes);
            const { routeGeoJSON, coordenadas, manobras: manobrasCalculadas, indicesWaypoints } =
                await buscarRotaMapbox(pontosOrdenados);
            if (!vigente()) return;
            const geoJsonValido = { type: 'FeatureCollection', features: [routeGeoJSON] };
            // A chegada usa o ponto original do snapshot, nunca o snap da rua do Mapbox.
            const paradas = pendentes.map((p, i) => ({
                chave: p.chave, nome: p.nome, ponto: { latitude: p.latitude, longitude: p.longitude },
                indiceRota: indicesWaypoints[i + 1],
            }));
            aplicarGeometria(geoJsonValido, coordenadas, manobrasCalculadas, paradas);
            setErroNavegacao(null);
            await salvarCache(chaveCacheRoteiro('geometria', execucao), {
                geoJson: geoJsonValido, coordenadas, manobras: manobrasCalculadas,
                paradas, assinatura, pendentes: pendentes.map(p => p.chave),
            } as GeometriaSalva);
        } catch (error) {
            const cache = await lerCache<GeometriaSalva>(chaveCacheRoteiro('geometria', execucao));
            if (!vigente()) return;
            if (cache && geometriaCompativel(cache, assinatura, pendentes)) {
                aplicarGeometria(cache.geoJson, cache.coordenadas, cache.manobras, cache.paradas);
                setErroNavegacao('Navegação offline com geometria salva para este snapshot.');
            } else {
                setErroNavegacao(errorMessage(error, 'Não foi possível montar a rota. Cache incompatível ou indisponível.'));
            }
        }
    }

    async function efetivarEncerramento(execucao: ExecucaoRoteiro, motivo?: string) {
        if (encerrandoRef.current || confirmandoParadaRef.current || !onlineRef.current ||
            !montadoRef.current || !focadaRef.current || execucao !== execucaoRef.current) return;
        const turmaIdParam = turmaIdRef.current, motoristaIdParam = user?.id;
        if (!turmaIdParam || !motoristaIdParam) {
            Alert.alert('Erro', 'Turma ou motorista não identificado.');
            return;
        }
        encerrandoRef.current = true;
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
                await concluirIdaConferida(turmaIdParam, execucao.viagemId, motivo);
            } else {
                await encerrarViagemConferida(turmaIdParam, execucao.viagemId);
            }
            publisherRef.current?.cancel();
            viagemAtivaRef.current = false;
            if (montadoRef.current) {
                setViagemAtiva(false);
                setConclusaoManual(null);
            }
            await AsyncStorage.multiRemove(['@vanbora:viagem_ativa', '@vanbora:viagem_ativa_' + motoristaIdParam]).catch(() => {});
            if (montadoRef.current && focadaRef.current) router.replace('/(tabs)/home');
        } catch (error) {
            if (montadoRef.current && focadaRef.current) {
                setConclusaoManual(null);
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
        if (!execucao || consultandoConclusaoRef.current || encerrandoRef.current || confirmandoParadaRef.current ||
            !montadoRef.current || !focadaRef.current) return;
        if (execucao.privadaConfirmada && execucao.sentido === 'IDA') {
            consultandoConclusaoRef.current = true;
            setFinalizando(true);
            try {
                // A distância é calculada pelo servidor a partir da última amostra GPS,
                // nunca da seta interpolada ou da conclusão visual da parada.
                const situacao = await apiRequest<{ perto: boolean; distanciaMetros: number | null; aguardando: number; naVan: number }>(
                    `/operacoes/VIAGEM/${execucao.viagemId}/concluir-ida`);
                if (!montadoRef.current || !focadaRef.current || execucao !== execucaoRef.current) return;
                if (!situacao || typeof situacao.perto !== 'boolean' ||
                    !Number.isSafeInteger(situacao.aguardando) || situacao.aguardando < 0 ||
                    !Number.isSafeInteger(situacao.naVan) || situacao.naVan < 0 ||
                    (situacao.distanciaMetros !== null && (!Number.isFinite(situacao.distanciaMetros) || situacao.distanciaMetros < 0)) ||
                    situacao.perto !== (situacao.distanciaMetros !== null && situacao.distanciaMetros <= 200))
                    throw new Error('Não foi possível verificar a chegada. Atualize e tente novamente.');
                if (situacao.aguardando > 0 || (!situacao.perto && situacao.naVan > 0)) {
                    return Alert.alert('Resolva os passageiros pendentes',
                        situacao.aguardando > 0 ? 'Existem passageiros aguardando. Registre o que aconteceu com cada um antes de encerrar.'
                            : 'Você está fora da área de chegada ou o GPS está indisponível. Confirme os desembarques reais antes de encerrar manualmente.',
                        [{ text: 'Voltar', style: 'cancel' }, { text: 'Ver passageiros', onPress: () => {
                            if (execucaoRef.current === execucao && focadaRef.current) abrirConfiguracoesPassageiros();
                        } }]);
                }
                if (!situacao.perto) {
                    setMotivoConclusao('');
                    setConclusaoManual({ viagemId: execucao.viagemId, distanciaMetros: situacao.distanciaMetros });
                    return;
                }
                // O botão explicita o desembarque coletivo. Na chegada validada pelo
                // servidor, esse único toque confirma a saída dos embarcados e encerra.
                // O POST valida novamente GPS, pendências e identidade da execução.
                await efetivarEncerramento(execucao);
            } catch (error) {
                if (montadoRef.current && focadaRef.current) Alert.alert('Não foi possível verificar a chegada', errorMessage(error));
            } finally {
                consultandoConclusaoRef.current = false;
                if (montadoRef.current) setFinalizando(false);
            }
            return;
        }
        Alert.alert('Encerrar Viagem', 'Você tem certeza de que deseja encerrar a rota atual?',
            [{ text: 'Voltar', style: 'cancel' }, { text: 'Sim, encerrar', style: 'destructive', onPress: () => efetivarEncerramento(execucao) }]);
    }

    function confirmarConclusaoManual() {
        const execucao = execucaoRef.current;
        const motivo = motivoConclusao.trim();
        if (!conclusaoManual || !execucao || execucao.viagemId !== conclusaoManual.viagemId || !motivo || motivo.length > 500) return;
        void efetivarEncerramento(execucao, motivo);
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
        [rota, paradasRestantes]
    );

    const centroInicialCamera = useMemo<Coordenada | undefined>(() => garagem
        ? [garagem.longitude, garagem.latitude] : undefined, [garagem]);
    const configuracaoInicialCamera = useMemo(() => ({ zoomLevel: 18, pitch: 65, centerCoordinate: centroInicialCamera }), [centroInicialCamera]);
    const limiteVisual = paradasRef.current[0]?.indiceRota ?? indiceParadaVisualRef.current;
    const rotaFuturaGeoJSON = useMemo(() => linhaNavegacao(
        limiteVisual === null ? [] : coordenadasRota.slice(limiteVisual), 'rota-futura'
    ), [coordenadasRota, limiteVisual]);

    const navegacaoGeoJSON = useMemo(() => {
        const progresso = quadroVisual?.progresso ?? null;
        const linha = linhaNavegacao(coordenadasRestantesDoTrecho(coordenadasRota, progresso, limiteVisual), 'rota-atual');
        const posicao = quadroVisual?.posicao ?? localizacao;
        const van = posicao ? [{
            type: 'Feature' as const, properties: { tipo: 'van', heading: quadroVisual?.heading ?? 0 },
            geometry: { type: 'Point' as const, coordinates: [posicao.longitude, posicao.latitude] },
        }] : [];
        return { type: 'FeatureCollection' as const, features: [...linha.features, ...van] };
    }, [coordenadasRota, limiteVisual, quadroVisual, localizacao]);

    const modalEncerramento = conclusaoManual && <AppModal visible transparent animationType="fade" onRequestClose={() => { if (!finalizando) setConclusaoManual(null); }}>
                <View style={styles.conclusaoOverlay}>
                    <View style={styles.conclusaoCard}>
                        <Text style={styles.conclusaoTitulo}>Encerrar fora da área de chegada</Text>
                        <Text style={styles.conclusaoTexto}>{conclusaoManual.distanciaMetros === null
                            ? 'O GPS não conseguiu confirmar sua proximidade com a faculdade.'
                            : `Você está a aproximadamente ${Math.round(conclusaoManual.distanciaMetros)} m da faculdade, fora do raio de 200 m.`}</Text>
                        <Text style={styles.conclusaoTexto}>Todos os passageiros já foram resolvidos. Informe onde ou por que a viagem terminou. O motivo e a localização disponível ficarão registrados.</Text>
                        <TextInput style={styles.conclusaoInput} accessibilityLabel="Motivo do encerramento" placeholder="Ex.: desembarque na entrada lateral"
                            placeholderTextColor="#94A3B8" multiline maxLength={500} value={motivoConclusao} onChangeText={setMotivoConclusao} editable={!finalizando} />
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Confirmar encerramento manual" disabled={finalizando || !motivoConclusao.trim()}
                            style={[styles.conclusaoBotao, (finalizando || !motivoConclusao.trim()) && styles.paradaDesabilitado]} onPress={confirmarConclusaoManual}>
                            <Text style={styles.conclusaoBotaoTexto}>{finalizando ? 'Encerrando…' : 'Encerrar viagem'}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity accessibilityRole="button" disabled={finalizando} onPress={() => setConclusaoManual(null)} style={styles.conclusaoVoltar}>
                            <Text style={styles.conclusaoTexto}>Voltar</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </AppModal>;

    if (loading) {
        return (
            <View style={styles.loadingContainer}>
                <AsyncState loading appearance="map" title="Carregando navegação..." message="Buscando sua localização e os dados da rota." />
            </View>
        );
    }

    if (!garagem || !destino || (!geometriaRota && rota.some(p => p.tipo !== 'ORIGEM' && !visitadosRef.current.has(p.chave)))) {
        return (
            <View style={styles.loadingContainer}>
                <AsyncState appearance="map" title="Navegação indisponível" message={erroNavegacao || erroRede || 'Não foi possível carregar a origem e o destino da rota.'}
                    onRetry={() => { setErroRede(null); setLoading(true); setTentativaInicial(value => value + 1); }} />
                {localizacaoBloqueada && <TouchableOpacity accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center' }}
                    onPress={() => { void Linking.openSettings().catch(error => Alert.alert('Erro', errorMessage(error))); }}>
                    <Text style={{ color: theme.colors.map.text }}>Abrir configurações de localização</Text>
                </TouchableOpacity>}
                {viagemAtiva && execucaoRef.current && (
                    <View style={styles.conclusaoCard}>
                        <Text style={styles.conclusaoTitulo}>Controle da viagem</Text>
                        <Text style={styles.conclusaoTexto}>A navegação está indisponível, mas você pode conferir os passageiros e encerrar pela API.</Text>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Ver passageiros" style={styles.conclusaoVoltar} onPress={abrirConfiguracoesPassageiros}>
                            <Text style={styles.conclusaoTexto}>Ver passageiros</Text>
                        </TouchableOpacity>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Encerrar viagem sem navegação" disabled={finalizando} style={styles.conclusaoBotao} onPress={handleEncerrarViagem}>
                            <Text style={styles.conclusaoBotaoTexto}>{finalizando ? 'Encerrando…' : execucaoRef.current?.privadaConfirmada && execucaoRef.current.sentido === 'IDA'
                                ? 'Encerrar e confirmar desembarques' : 'Encerrar viagem'}</Text>
                        </TouchableOpacity>
                    </View>
                )}
                {modalEncerramento}
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Voltar ao início" style={{ minHeight: 48, justifyContent: 'center' }}
                    onPress={() => router.replace('/(tabs)/home')}>
                    <Text style={{ color: theme.colors.map.text }}>Voltar ao início</Text>
                </TouchableOpacity>
            </View>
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
    const impedimento = destinoIda
        ? (!painelOperacional ? 'Atualize o estado operacional.' :
            painelOperacional.registros.some(r => r.estado === 'AGUARDANDO')
                ? 'Resolva passageiros aguardando antes de encerrar.'
                : null)
        : proximoPonto ? impedimentoConclusao(proximoPonto, painelOperacional,
            privada ? execucaoRef.current?.sentido : undefined) : null;
    const podeConcluir = !!proximoPonto && chegadaAtual(chegada, proximoPonto.chave, Date.now()) && !impedimento && online;

    return (
        <View style={styles.fullScreenContainer}>
            <StatusBar
                barStyle="light-content"
                backgroundColor="transparent"
                translucent
            />

            <CabecalhoMapa
                onBack={() =>
                    router.replace('/(tabs)/home')
                }
                online={online}
                direcaoAtual={direcaoAtual}
                horarioAtual={horarioAtual}
            />

            <PainelManobra
                manobraAtual={manobraAtual}
                velocidadeAtual={velocidadeAtual}
            >
                {(proximaParada || feedbackParada) && (
                    <View style={styles.paradaContainer}>
                        <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={painelAberto ? 'Recolher detalhes da parada' : 'Expandir detalhes da parada'}
                            accessibilityState={{ expanded: painelAberto }}
                            onPress={() => setPainelAberto(valor => !valor)}
                            activeOpacity={0.8}
                            style={styles.paradaCabecalho}
                        >
                            <View style={styles.paradaIdentidade}>
                                <Text style={styles.paradaRotulo}>{proximoPonto?.tipo === 'DESTINO' ? 'DESTINO FINAL' : 'PRÓXIMA PARADA'}</Text>
                                <Text style={styles.paradaTitulo} numberOfLines={2}>
                                    {proximaParada || 'Rota atualizada'}
                                </Text>
                            </View>
                            {paradasRestantes > 0 && <Text style={styles.paradaContagem}>{paradasRestantes} {paradasRestantes === 1 ? 'restante' : 'restantes'}</Text>}
                            <Ionicons name={painelAberto ? 'chevron-up' : 'chevron-down'} size={18} color="#94A3B8" />
                        </TouchableOpacity>

                        {painelAberto && <ScrollView style={{ maxHeight: 148 }} contentContainerStyle={styles.paradaConteudo} nestedScrollEnabled>
                            {proximoPonto && <>
                                {proximoPonto.passageiros.length > 1 && (
                                    <Text style={styles.paradaSecundario}>{proximoPonto.passageiros.length} passageiros</Text>
                                )}
                                {(!privada || !proximoPonto.passageiros.length) &&
                                    chegada?.chave === proximoPonto.chave &&
                                    chegadaAtual(chegada, proximoPonto.chave, Date.now()) && (
                                    <Text style={[styles.paradaSecundario, { color: '#34D399' }]} accessibilityLiveRegion="polite">Chegou ao ponto</Text>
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
                                            <Text style={[styles.paradaSecundario, resolvido && { color: '#34D399' }]}>{rotuloRegistro(registro)}</Text>
                                        </View>}
                                        {privada && <View style={styles.paradaAcoes}>
                                            {acaoDisponivel && <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${acao}: ${p.nome}`}
                                                disabled={!online || confirmandoParada} activeOpacity={0.85}
                                                style={[styles.paradaPrimario, { flex: 1 }, (!online || confirmandoParada) && styles.paradaDesabilitado]}
                                                onPress={() => void confirmarPessoaNoMapa(proximoPonto.chave, p.id)}>
                                                <Text style={styles.paradaPrimarioTexto}>{confirmandoParada ? 'Confirmando…' : acao}</Text>
                                            </TouchableOpacity>}
                                            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Configurações: ${p.nome}`}
                                                disabled={confirmandoParada} style={styles.paradaIconeBotao} onPress={abrirConfiguracoesPassageiros}>
                                                <Ionicons name="settings-outline" size={20} color="#CBD5E1" />
                                            </TouchableOpacity>
                                        </View>}
                                    </View>;
                                })}

                                {!proximoPonto.passageiros.length && <Text style={styles.paradaSecundario}>
                                    {proximoPonto.tipo === 'DESTINO' ? 'Último ponto do itinerário' : 'Sem passageiros neste ponto'}
                                </Text>}
                                {destinoIda && !impedimento && <Text style={styles.paradaSecundario}>Quando todos tiverem saído da van na faculdade, toque em Encerrar viagem para confirmar os desembarques de uma vez.</Text>}
                                {!!impedimento && (!privada || !proximoPonto.passageiros.length || !painelOperacional) &&
                                    <Text style={styles.paradaAviso}>{impedimento}</Text>}

                                {((!privada && proximoPonto.passageiros.length > 0) || proximoPonto.tipo === 'DESTINO' ||
                                    (!destinoIda && (!privada || !proximoPonto.passageiros.length))) && (
                                    <View style={styles.paradaAcoes}>
                                        {((!privada && proximoPonto.passageiros.length > 0) || proximoPonto.tipo === 'DESTINO') &&
                                            <TouchableOpacity accessibilityRole="button" accessibilityLabel={privada ? 'Configurações de passageiros' : 'Controle de embarque'}
                                                disabled={confirmandoParada} style={[styles.paradaSecundarioBotao, { flex: 1 }]} onPress={abrirConfiguracoesPassageiros}>
                                                <Ionicons name="settings-outline" size={18} color="#CBD5E1" />
                                                <Text style={styles.paradaSecundarioTexto}>{privada ? 'Configurações' : 'Embarques'}</Text>
                                            </TouchableOpacity>}
                                        {!destinoIda && (!privada || !proximoPonto.passageiros.length || proximoPonto.tipo === 'DESTINO') &&
                                            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Concluir parada"
                                                accessibilityState={{ disabled: !podeConcluir || confirmandoParada, busy: confirmandoParada }}
                                                disabled={!podeConcluir || confirmandoParada}
                                                style={[styles.paradaPrimario, { flex: 1 }, (!podeConcluir || confirmandoParada) && styles.paradaDesabilitado]}
                                                onPress={() => void registrarParadaVisitada(proximoPonto.chave)}>
                                                <Text style={styles.paradaPrimarioTexto}>{confirmandoParada ? 'Conferindo…' : 'Concluir'}</Text>
                                            </TouchableOpacity>}
                                    </View>
                                )}
                            </>}
                            {!!feedbackParada && <Text style={styles.paradaSecundario} accessibilityLiveRegion="polite">{feedbackParada}</Text>}
                        </ScrollView>}
                    </View>
                )}
                {(recalculandoRota || foraDaRota || erroNavegacao || erroRede) && (
                    <View style={styles.avisoInline}>
                        {recalculandoRota && <ActivityIndicator size="small" color="#38BDF8" />}
                        <Text style={styles.paradaAviso} accessibilityLiveRegion="polite">
                            {recalculandoRota ? 'Recalculando rota...' : foraDaRota ? 'Fora da rota planejada. Recalculando automaticamente...' : erroNavegacao || erroRede}
                        </Text>
                    </View>
                )}
            </PainelManobra>

            <MapboxGL.MapView
                style={styles.mapa}
                styleURL={MapboxGL.StyleURL.Dark}
                logoEnabled={false}
                attributionEnabled={false}
                compassEnabled={false}
                onCameraChanged={estado => {
                    if (estado.gestures.isGestureActive) {
                        cancelarRetornoCamera();
                        acompanhamentoCameraRef.current = false;
                        retomadaCameraAteRef.current = -Infinity;
                    } else {
                        agendarRetornoCamera();
                    }
                }}
                onMapIdle={estado => {
                    if (!estado.gestures.isGestureActive) agendarRetornoCamera();
                }}
                onDidFinishLoadingMap={() => {
                    if (quadroVisualRef.current) seguirCamera(quadroVisualRef.current, true);
                }}
            >
                <MapboxGL.Camera
                    ref={cameraRef}
                    defaultSettings={configuracaoInicialCamera}
                />

                <MapboxGL.Images images={IMAGENS_NAVEGACAO} />
                <MapboxGL.ShapeSource id="rotaFuturaSource" shape={rotaFuturaGeoJSON}>
                    <MapboxGL.LineLayer id="rotaFuturaLine" style={{
                        lineColor: '#94A3B8', lineWidth: 5, lineCap: 'round',
                        lineJoin: 'round', lineOpacity: 0.75,
                    }} />
                </MapboxGL.ShapeSource>

                <MapboxGL.PointAnnotation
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
                </MapboxGL.PointAnnotation>

                <MapboxGL.PointAnnotation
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
                </MapboxGL.PointAnnotation>

                <MapboxGL.ShapeSource
                    id="pontosOperacionaisSource"
                    shape={pontosOperacionaisGeoJSON}
                >
                    <MapboxGL.CircleLayer
                        id="pontosOperacionaisCirculo"
                        style={{
                            circleRadius: 14,
                            circleColor: ['get', 'cor'],
                            circleStrokeWidth: 2,
                            circleStrokeColor: '#0F172A',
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
                            lineColor: '#075985', lineWidth: 10, lineCap: 'round',
                            lineJoin: 'round', lineOpacity: 0.45,
                        }} />
                    <MapboxGL.LineLayer id="rotaAtualLine" belowLayerID="pontosOperacionaisCirculo"
                        filter={FILTRO_ROTA_ATUAL as any} style={{
                            lineColor: '#00D2FF', lineWidth: 6, lineCap: 'round', lineJoin: 'round',
                        }} />
                    <MapboxGL.SymbolLayer id="vanNavegacaoLayer" filter={FILTRO_VAN as any} style={{
                        iconImage: 'bevansSeta', iconSize: 0.5, iconAnchor: 'center',
                        iconRotate: ['get', 'heading'], iconRotationAlignment: 'map',
                        iconPitchAlignment: 'viewport', iconAllowOverlap: true,
                        iconIgnorePlacement: true, iconPadding: 0,
                    }} />
                </MapboxGL.ShapeSource>
            </MapboxGL.MapView>

            {modalEncerramento}
            <ControlesViagem
                distanciaRestante={distanciaRestante}
                etaMinutos={etaMinutos}
                viagemAtiva={viagemAtiva}
                onIniciarViagem={() => { }}
                onEncerrarViagem={handleEncerrarViagem}
                encerrando={finalizando}
                desembarqueColetivo={idaPrivada}
                onCentralizar={centralizarNaVan}
            />
        </View>
    );
}

const styles = themedStyles(() => StyleSheet.create({
    conclusaoOverlay: { flex: 1, padding: 20, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.65)' },
    conclusaoCard: { padding: 18, borderRadius: 16, gap: 12, backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#334155' },
    conclusaoTitulo: { color: '#F8FAFC', fontSize: 19, fontWeight: '700' },
    conclusaoTexto: { color: '#CBD5E1', fontSize: 14, lineHeight: 20 },
    conclusaoInput: { color: '#F8FAFC', backgroundColor: '#0F172A', borderRadius: 10, borderWidth: 1, borderColor: '#475569', padding: 12, minHeight: 82, textAlignVertical: 'top' },
    conclusaoBotao: { minHeight: 48, borderRadius: 10, backgroundColor: '#DC2626', alignItems: 'center', justifyContent: 'center' },
    conclusaoBotaoTexto: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
    conclusaoVoltar: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    fullScreenContainer: {
        flex: 1,
        backgroundColor: '#0F172A',
        padding: 0,
        margin: 0,
    },

    mapa: {
        flex: 1,
    },

    loadingContainer: {
        flex: 1,
        backgroundColor: '#0F172A',
        justifyContent: 'center',
        alignItems: 'center',
    },

    loadingText: {
        color: '#94A3B8',
        marginTop: theme.spacing.sm,
        fontSize: theme.typography.size.small,
        fontWeight: '600',
    },

    markerPontoBox: {
        backgroundColor: '#1E293B',
        padding: 8,
        borderRadius: theme.borderRadius.pill,
        borderColor: '#00D2FF',
        borderWidth: 2,
    },

    markerDestino: {
        backgroundColor: '#EF4444',
        borderColor: '#FFFFFF',
    },

    markerEmoji: {
        fontSize: 14,
    },

    paradaContainer: { gap: 4 },
    paradaCabecalho: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
    paradaIdentidade: { flex: 1, gap: 2 },
    paradaRotulo: { color: '#94A3B8', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
    paradaTitulo: { color: '#F8FAFC', fontSize: 16, fontWeight: '800', lineHeight: 20 },
    paradaContagem: { color: '#94A3B8', fontSize: 11, fontWeight: '600' },
    paradaConteudo: { gap: 6, paddingBottom: 1 },
    paradaSecundario: { fontSize: 12, lineHeight: 16, color: '#A5B4C7', fontWeight: '500' },
    passageiroBloco: { gap: 4 },
    passageiroLinha: { flexDirection: 'row', alignItems: 'center', gap: 9 },
    passageiroNome: { color: '#F8FAFC', fontSize: 15, fontWeight: '700' },
    paradaIconeBotao: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#26374B' },
    paradaPrimario: { backgroundColor: '#00D2FF', minHeight: 44, borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
    paradaPrimarioTexto: { color: '#082F49', fontSize: 14, fontWeight: '800', textAlign: 'center' },
    paradaDesabilitado: { opacity: 0.45 },
    paradaAcoes: { flexDirection: 'row', gap: 8 },
    paradaSecundarioBotao: { minHeight: 46, paddingHorizontal: 8, gap: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#26374B', borderRadius: 12 },
    paradaSecundarioTexto: { color: '#E2E8F0', fontSize: 12, fontWeight: '700' },
    paradaAviso: { flexShrink: 1, color: '#FBBF24', fontSize: 12, lineHeight: 16, fontWeight: '600' },
    avisoInline: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 6 },
}));
