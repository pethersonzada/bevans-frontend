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

export type OrigemDirecoes = { rumo: number | null; precisao: number; conexao?: boolean };

export type EtapaDirecoes = 'rumo-e-raio' | 'raio' | 'padrao';
export type CodigoDirecoes = 'Ok' | 'NoRoute' | 'NoSegment' | 'InvalidInput' | 'SemAcesso' |
    'Limite' | 'Servidor' | 'RespostaInvalida' | 'Rede' | 'Orcamento' | 'Cancelada';
export type TentativaDirecoes = { etapa: EtapaDirecoes; codigo: CodigoDirecoes; http?: number; raio?: number; ms: number };
type RegistrarTentativa = (tentativa: TentativaDirecoes) => void;

export class ErroDirecoes extends Error {
    constructor(public readonly codigo: Exclude<CodigoDirecoes, 'Ok' | 'Cancelada'>, public readonly tentarAposMs = 0) {
        const mensagens = {
            NoRoute: 'O Mapbox não encontrou um caminho viário entre os pontos do roteiro.',
            NoSegment: 'O Mapbox não encontrou via roteável para um ou mais pontos do roteiro.',
            InvalidInput: 'O Mapbox recusou os parâmetros do roteiro.',
            SemAcesso: 'O acesso ao serviço de direções do Mapbox foi recusado.',
            Limite: 'Limite de consultas do Mapbox atingido. Aguardando para tentar novamente.',
            Servidor: 'Serviço de direções temporariamente indisponível.',
            RespostaInvalida: 'O Mapbox retornou uma geometria ou sequência de paradas incompleta.',
            Rede: 'Falha de conexão com o serviço de direções.',
            Orcamento: 'Limite de consultas desta viagem atingido. Continue com os pontos oficiais e a orientação local.',
        };
        super(mensagens[codigo]);
    }
}

function pontoCoordenada(coordenada: Coordenada): LatLng {
    return { longitude: coordenada[0], latitude: coordenada[1] };
}

function coordenadaValida(c: unknown): c is Coordenada {
    return Array.isArray(c) && c.length === 2 && c.every(Number.isFinite) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;
}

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
    pontos: LatLng[], token: string, signal: AbortSignal, origem?: OrigemDirecoes, registrar?: RegistrarTentativa,
    antesEnviar?: () => boolean,
): Promise<Direcoes> {
    if (!token) throw new Error('Token do Mapbox ausente.');
    const coordenadas: Coordenada[] = [], manobras: Manobra[] = [], indicesWaypoints: number[] = [];
    const duracoes: Direcoes['duracoes'] = [];
    for (const trecho of dividirPontosParaDirecoes(pontos)) {
        if (signal.aborted) throw new Error('Consulta de direções cancelada.');
        const ultimo = coordenadas.at(-1);
        const entrada = ultimo ? [{ longitude: ultimo[0], latitude: ultimo[1] }, ...trecho.slice(1)] : trecho;
        const restricao = ultimo ? { rumo: null, precisao: 3, conexao: true } : origem;
        const parte = await buscarTrecho(entrada, token, signal, restricao, registrar, antesEnviar);
        if (signal.aborted) throw new Error('Consulta de direções cancelada.');
        const primeiro = parte.coordenadas[0];
        if (ultimo && distanciaMetros(pontoCoordenada(ultimo), pontoCoordenada(primeiro)) > 2) {
            throw new ErroDirecoes('RespostaInvalida');
        }
        const deslocamento = ultimo ? coordenadas.length - 1 : 0;
        coordenadas.push(...parte.coordenadas.slice(ultimo ? 1 : 0));
        indicesWaypoints.push(...parte.indicesWaypoints.slice(ultimo ? 1 : 0).map(indice => indice + deslocamento));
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

async function buscarTrecho(pontos: LatLng[], token: string, signal: AbortSignal, origem?: OrigemDirecoes,
    registrar?: RegistrarTentativa, antesEnviar?: () => boolean): Promise<Direcoes> {
    const waypoints = pontos.map(p => `${p.longitude},${p.latitude}`).join(';');
    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${waypoints}` +
        `?geometries=geojson&overview=full&steps=true&language=pt-BR&continue_straight=false&access_token=${encodeURIComponent(token)}`;
    const etapas: { etapa: EtapaDirecoes; params: string; raio?: number }[] = [];
    if (origem) {
        const raio = origem.conexao ? 6 : Math.max(25, Math.min(100, Math.ceil(origem.precisao * 2.2)));
        const radiuses = `&radiuses=${[raio, ...pontos.slice(1).map(() => 'unlimited')].join(';')}`;
        if (origem.rumo != null && Number.isFinite(origem.rumo)) {
            const bearing = ((Math.round(origem.rumo) % 360) + 360) % 360;
            etapas.push({ etapa: 'rumo-e-raio', params: `${radiuses}&bearings=${bearing},60${';'.repeat(pontos.length - 1)}`, raio });
        }
        etapas.push({ etapa: 'raio', params: radiuses, raio });
    }
    etapas.push({ etapa: 'padrao', params: '' });

    for (let i = 0; i < etapas.length; i++) {
        const { etapa, params, raio } = etapas[i];
        if (signal.aborted) throw new Error('Consulta de direções cancelada.');
        if (antesEnviar && !antesEnviar()) throw new ErroDirecoes('Orcamento');
        const inicio = Date.now();
        let resposta: Response;
        try {
            resposta = await fetch(url + params, { signal });
        } catch {
            registrar?.({ etapa, codigo: signal.aborted ? 'Cancelada' : 'Rede', raio, ms: Date.now() - inicio });
            if (signal.aborted) throw new Error('Consulta de direções cancelada.');
            throw new ErroDirecoes('Rede');
        }
        const http = resposta.status;
        // Limites e falhas de autenticação/servidor já são conhecidos pelo cabeçalho.
        // Um corpo lento ou inválido não deve esconder o período de espera.
        const falhaHttp = http === 429 ? 'Limite' : http === 401 || http === 403 ? 'SemAcesso' :
            http >= 500 ? 'Servidor' : null;
        const dados = falhaHttp ? null : await resposta.json().catch(() => null);
        const reportar = (codigo: CodigoDirecoes) => registrar?.({ etapa, codigo, http, raio, ms: Date.now() - inicio });
        if (signal.aborted) {
            reportar('Cancelada');
            throw new Error('Consulta de direções cancelada.');
        }
        const codigo: Exclude<CodigoDirecoes, 'Cancelada'> = falhaHttp ?? (dados?.code === 'NoRoute' || dados?.code === 'NoSegment' || dados?.code === 'InvalidInput'
            ? dados.code : resposta.ok && dados?.code === 'Ok' ? 'Ok' : 'RespostaInvalida');
        if (codigo === 'Ok') {
            try {
                validarRespostaDirecoes(dados, pontos.length);
                const resultado = interpretarGeometria(dados);
                reportar('Ok');
                return resultado;
            } catch {
                reportar('RespostaInvalida');
                throw new ErroDirecoes('RespostaInvalida', 30000);
            }
        }
        reportar(codigo);
        if ((codigo === 'NoRoute' || codigo === 'NoSegment') && i < etapas.length - 1) continue;
        // InvalidInput não é recuperável com segurança. Só NoRoute/NoSegment
        // justificam relaxar parâmetros; cancelamento nunca inicia outra etapa.
        const retryAfter = resposta.headers.get('Retry-After')?.trim() ?? '';
        const msEspera = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
        const esperaServidor = Number.isFinite(msEspera) ? msEspera : 0;
        const espera = codigo === 'Limite' ? Math.max(15000, esperaServidor) : codigo === 'Servidor' ? Math.max(0, esperaServidor) :
            codigo === 'SemAcesso' || codigo === 'InvalidInput' || codigo === 'RespostaInvalida' ? 30000 : 0;
        throw new ErroDirecoes(codigo, espera);
    }
    throw new ErroDirecoes('RespostaInvalida');
}

function lerManobra(passo: Step, indiceRota: number): Manobra | null {
    const m = passo.maneuver;
    if (!m || !coordenadaValida(m.location) || typeof m.instruction !== 'string' || !m.instruction ||
        typeof m.type !== 'string' || m.type === 'depart') return null;
    return { instrucao: m.instruction, tipo: m.type + (typeof m.modifier === 'string' ? '_' + m.modifier : ''),
        coordenada: m.location, indiceRota };
}

function montarPelosPassos(legs: Leg[], waypoints: Coordenada[], duracoes: Direcoes['duracoes']): Direcoes | null {
    if (!legs.every(leg => leg.steps?.length && leg.steps.every(step =>
        step.geometry?.coordinates?.length && step.geometry.coordinates.every(coordenadaValida)))) return null;
    const coordenadas: Coordenada[] = [legs[0].steps![0].geometry!.coordinates![0]], manobras: Manobra[] = [], indicesWaypoints = [0];
    if (distanciaMetros(pontoCoordenada(coordenadas[0]), pontoCoordenada(waypoints[0])) > 4) {
        throw new Error('Origem não corresponde à primeira perna.');
    }
    for (let i = 0; i < legs.length; i++) {
        for (const passo of legs[i].steps!) {
            const pontos = passo.geometry!.coordinates!;
            if (distanciaMetros(pontoCoordenada(coordenadas.at(-1)!), pontoCoordenada(pontos[0])) > 3) {
                throw new Error('Passos desconectados.');
            }
            const manobra = lerManobra(passo, coordenadas.length - 1);
            if (manobra) manobras.push(manobra);
            coordenadas.push(...pontos.slice(1));
        }
        if (distanciaMetros(pontoCoordenada(coordenadas.at(-1)!), pontoCoordenada(waypoints[i + 1])) > 4) {
            throw new Error('Perna termina fora da parada.');
        }
        indicesWaypoints.push(coordenadas.length - 1);
    }
    if (coordenadas.length === 1) coordenadas.push(coordenadas[0]);
    return { coordenadas, manobras, indicesWaypoints, duracoes };
}

function interpretarGeometria(dados: { routes: { geometry: { coordinates: Coordenada[] }; legs: Leg[] }[];
    waypoints: { location: Coordenada }[] }): Direcoes {
    const coordenadas: Coordenada[] = dados.routes[0].geometry.coordinates;
    const legs: Leg[] = dados.routes[0].legs;
    const duracoes = legs.map(({ duration }) => typeof duration === 'number' && Number.isFinite(duration) && duration >= 0 ? duration : null);
    const waypoints = dados.waypoints.map(w => w.location);
    const segmentada = montarPelosPassos(legs, waypoints, duracoes);
    if (segmentada) return segmentada;
    const manobras: Manobra[] = [], indicesWaypoints = [0];
    const ultimo = coordenadas.length - 1;
    let cursor = 0;
    for (let i = 0; i < legs.length; i++) {
        const limite = i === legs.length - 1 ? ultimo : indiceSequencial(coordenadas, waypoints[i + 1], cursor, ultimo);
        if (distanciaMetros(pontoCoordenada(coordenadas[limite]), pontoCoordenada(waypoints[i + 1])) > 8) {
            throw new Error('Parada não corresponde à geometria.');
        }
        for (const passo of legs[i].steps ?? []) {
            const local = passo.maneuver?.location;
            if (!coordenadaValida(local)) continue;
            cursor = indiceSequencial(coordenadas, local, cursor, limite);
            const manobra = lerManobra(passo, cursor);
            if (manobra) manobras.push(manobra);
        }
        cursor = limite;
        indicesWaypoints.push(limite);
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
    if (duracoes.length !== limites.length || !Number.isFinite(metros)) return null;
    let segundos = 0;
    for (let i = 0; i < limites.length; i++) {
        const inicio = acumuladas[i === 0 ? 0 : limites[i - 1]], fim = acumuladas[limites[i]];
        if (!Number.isFinite(inicio) || !Number.isFinite(fim) || fim < inicio) return null;
        if (fim <= metros || fim === inicio) continue;
        const duracao = duracoes[i];
        if (duracao === null || !Number.isFinite(duracao) || duracao < 0) return null;
        segundos += duracao * (fim - Math.max(metros, inicio)) / (fim - inicio);
    }
    return segundos;
}
