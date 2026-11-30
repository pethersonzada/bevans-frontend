import { distanciaMetros, projetarNoSegmento, type Coordenada, type LatLng } from './geometriaNavegacao';
import { dividirPontosParaDirecoes, validarRespostaDirecoes } from './roteiroNavegacao';

export type Manobra = {
    instrucao: string;
    tipo: string;
    coordenada: Coordenada;
    indiceRota: number;
};

export type Direcoes = {
    coordenadas: Coordenada[];
    manobras: Manobra[];
    indicesWaypoints: number[];
    duracoes: (number | null)[];
};

export type OrigemDirecoes = { rumo: number | null; precisao: number };

function indiceSequencial(coordenadas: Coordenada[], alvo: Coordenada, inicio: number, fim: number) {
    let melhor = inicio;
    let distancia = Infinity;
    for (let i = inicio; i <= fim; i++) {
        const d = distanciaMetros({ longitude: alvo[0], latitude: alvo[1] },
            { longitude: coordenadas[i][0], latitude: coordenadas[i][1] });
        if (d < distancia) {
            distancia = d;
            melhor = i;
            if (d === 0) break;
        }
    }
    return melhor;
}

export async function buscarDirecoes(
    pontos: LatLng[], token: string, signal: AbortSignal, origem?: OrigemDirecoes,
): Promise<Direcoes> {
    if (!token) throw new Error('Token do Mapbox ausente.');
    const coordenadas: Coordenada[] = [], manobras: Manobra[] = [], indicesWaypoints: number[] = [];
    const duracoes: Direcoes['duracoes'] = [];
    for (const trecho of dividirPontosParaDirecoes(pontos)) {
        if (signal.aborted) throw new Error('Consulta de direções cancelada.');
        const ultimo = coordenadas.at(-1);
        const entrada = ultimo ? [{ longitude: ultimo[0], latitude: ultimo[1] }, ...trecho.slice(1)] : trecho;
        const restricao = ultimo ? { rumo: null, precisao: 3 } : origem;
        const parte = await buscarTrecho(entrada, token, signal, restricao);
        if (signal.aborted) throw new Error('Consulta de direções cancelada.');
        const primeiro = parte.coordenadas[0];
        if (ultimo && distanciaMetros({ longitude: ultimo[0], latitude: ultimo[1] },
            { longitude: primeiro[0], latitude: primeiro[1] }) > 1) {
            throw new Error('Mapbox retornou trechos desconectados. Atualize a navegação.');
        }
        const deslocamento = ultimo ? coordenadas.length - 1 : 0;
        coordenadas.push(...parte.coordenadas.slice(ultimo ? 1 : 0));
        indicesWaypoints.push(...parte.indicesWaypoints.slice(ultimo ? 1 : 0).map(indice => indice + deslocamento));
        if (ultimo && manobras.at(-1)?.tipo === 'arrive') manobras.pop();
        manobras.push(...parte.manobras.map(manobra => ({ ...manobra, indiceRota: manobra.indiceRota + deslocamento })));
        duracoes.push(...parte.duracoes);
    }
    if (indicesWaypoints.length !== pontos.length) throw new Error('O roteiro dividido perdeu pontos obrigatórios.');
    return { coordenadas, manobras, indicesWaypoints, duracoes };
}

type Step = { geometry?: { coordinates?: Coordenada[] }; maneuver?: {
    location?: Coordenada; instruction?: string; type?: string; modifier?: string;
} };
type Leg = { steps?: Step[]; duration?: number };

async function buscarTrecho(pontos: LatLng[], token: string, signal: AbortSignal, origem?: OrigemDirecoes): Promise<Direcoes> {
    const waypoints = pontos.map(p => `${p.longitude},${p.latitude}`).join(';');
    const lacunas = ';'.repeat(pontos.length - 1);
    const raio = origem ? `&radiuses=${Math.max(6, Math.min(30, Math.ceil(origem.precisao * 1.8)))}${lacunas}` : '';
    const rumo = origem?.rumo != null ? `&bearings=${Math.round(origem.rumo) % 360},45${lacunas}` : '';
    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${waypoints}` +
        `?geometries=geojson&overview=full&steps=true&language=pt-BR&access_token=${encodeURIComponent(token)}`;
    async function consultar(restricaoRumo: string) {
        const resposta = await fetch(url + raio + restricaoRumo, { signal });
        // Não exponha URL, token nem coordenadas em mensagens de erro.
        if (!resposta.ok && resposta.status !== 422) throw new Error(`Direções indisponíveis (HTTP ${resposta.status}).`);
        return resposta.json();
    }
    let dados = await consultar(rumo);
    if (rumo && ['NoSegment', 'NoRoute'].includes(dados?.code)) dados = await consultar('');
    if (dados?.code !== 'Ok') throw new Error('O Mapbox não encontrou um trajeto viário para a posição atual e as paradas.');
    validarRespostaDirecoes(dados, pontos.length);
    const coordenadas: Coordenada[] = dados.routes[0].geometry.coordinates;
    const legs: Leg[] = dados.routes[0].legs;
    const manobras: Manobra[] = [], duracoes: Direcoes['duracoes'] = [], indicesWaypoints = [0];
    const ultimo = coordenadas.length - 1;
    let cursor = 0;
    for (let i = 0; i < legs.length; i++) {
        const { steps, duration } = legs[i];
        for (const passo of steps ?? []) {
            const m = passo.maneuver;
            const local = m?.location;
            if (m && Array.isArray(local) && local.length === 2 && local.every(Number.isFinite) && typeof m.instruction === 'string') {
                cursor = indiceSequencial(coordenadas, local, cursor, ultimo);
                if (m.type !== 'depart' && (m.type !== 'arrive' || i === legs.length - 1)) {
                    manobras.push({ instrucao: m.instruction, tipo: m.type + (m.modifier ? '_' + m.modifier : ''),
                        coordenada: local, indiceRota: cursor });
                }
            }
            // Quando a rota repassa pela mesma rua, avance na sequência dos vértices
            // de cada instrução. O próximo ponto pode ter coordenadas iguais.
            for (const vertice of passo.geometry?.coordinates?.slice(1) ?? []) {
                const seguinte = coordenadas[cursor + 1];
                if (seguinte?.[0] === vertice[0] && seguinte[1] === vertice[1]) cursor++;
            }
        }
        cursor = i === legs.length - 1 ? ultimo
            : indiceSequencial(coordenadas, dados.waypoints[i + 1].location, cursor, ultimo);
        indicesWaypoints.push(cursor);
        duracoes.push(typeof duration === 'number' && Number.isFinite(duration) && duration >= 0 ? duration : null);
    }
    return { coordenadas, manobras, indicesWaypoints, duracoes };
}

export function posicaoPertoDoInicio(coordenadas: Coordenada[], posicao: LatLng, metrosPercorridos: number, raio: number) {
    let distancia = 0;
    for (let i = 0; i < coordenadas.length - 1 && distancia <= metrosPercorridos * 2 + 30; i++) {
        const [lngA, latA] = coordenadas[i], [lngB, latB] = coordenadas[i + 1];
        const inicio = { longitude: lngA, latitude: latA }, fim = { longitude: lngB, latitude: latB };
        const projecao = projetarNoSegmento(posicao, inicio, fim);
        if (projecao.distancia <= raio) return true;
        distancia += distanciaMetros(inicio, fim);
    }
    return false;
}

export function estimarSegundosRestantes(duracoes: (number | null)[], limites: number[], acumuladas: number[], metros: number) {
    if (duracoes.length !== limites.length || duracoes.some(d => d === null)) return null;
    let segundos = 0;
    for (let i = 0; i < limites.length; i++) {
        const inicio = acumuladas[i === 0 ? 0 : limites[i - 1]], fim = acumuladas[limites[i]];
        if (fim <= metros || fim <= inicio) continue;
        segundos += duracoes[i]! * (fim - Math.max(metros, inicio)) / (fim - inicio);
    }
    return segundos;
}
