import { distanciaMetros, projetarNoSegmento, type Coordenada, type LatLng } from '../maps/index.ts';
import { validarRespostaDirecoes } from './roteiro.ts';

export type Manobra = {
    instrucao: string;
    tipo: string;
    coordenada: Coordenada;
    indiceRota: number;
};

export type OrigemEfetivaDirecoes = LatLng & { precisao: number; heading?: number | null };
export type Direcoes = {
    coordenadas: Coordenada[];
    manobras: Manobra[];
    indicesWaypoints: number[];
    duracoes: (number | null)[];
    origemEfetiva?: OrigemEfetivaDirecoes;
};

export type OrigemDirecoes = { rumo: number | null; precisao: number; conexao?: boolean };

export type EtapaDirecoes = 'rumo-e-raio' | 'raio' | 'padrao';
export type CodigoDirecoes = 'Ok' | 'NoRoute' | 'NoSegment' | 'InvalidInput' | 'SemAcesso' |
    'Limite' | 'Servidor' | 'RespostaInvalida' | 'Rede' | 'Orcamento' | 'OrcamentoGlobal' | 'Cancelada' | 'EmCurso' | 'SemGps' | 'Desativado' | 'ContadorIndisponivel' | 'ReplayIndisponivel' | 'RequestIdConflitante' | 'Revisao' | 'TrechoLocal';
export type PoliticaDirecoes = 'sucesso' | 'alternativa' | 'novo-intento' | 'aguardar' | 'contexto' | 'configuracao' | 'revisao' | 'fim';
export function politicaDirecoes(codigo: CodigoDirecoes): PoliticaDirecoes {
    switch(codigo) {
        case 'Ok': return 'sucesso';
        case 'NoRoute': case 'NoSegment': return 'alternativa';
        case 'Rede': case 'Servidor': case 'RespostaInvalida': case 'ReplayIndisponivel':
        case 'RequestIdConflitante': case 'ContadorIndisponivel': case 'Cancelada': return 'novo-intento';
        case 'EmCurso': case 'Limite': case 'OrcamentoGlobal': case 'SemGps': return 'aguardar';
        case 'InvalidInput': case 'TrechoLocal': return 'contexto';
        case 'SemAcesso': case 'Desativado': return 'configuracao';
        case 'Revisao': return 'revisao';
        case 'Orcamento': return 'fim';
    }
}
export type TentativaDirecoes = { etapa: EtapaDirecoes; codigo: CodigoDirecoes; http?: number; raio?: number; ms: number };
type RegistrarTentativa = (tentativa: TentativaDirecoes) => void;

export class ErroDirecoes extends Error {
    readonly codigo: Exclude<CodigoDirecoes, 'Ok' | 'Cancelada'>;
    readonly tentarAposMs: number;
    readonly status?: number;
    constructor(codigo: Exclude<CodigoDirecoes, 'Ok' | 'Cancelada'>, tentarAposMs = 0, status?: number) {
        const mensagens = {
            NoRoute: 'O Mapbox não encontrou um caminho viário entre os pontos do roteiro.',
            NoSegment: 'O Mapbox não encontrou via roteável para um ou mais pontos do roteiro.',
            InvalidInput: 'O Mapbox recusou os parâmetros do roteiro.',
            SemAcesso: 'O acesso ao serviço de direções do Mapbox foi recusado.',
            Limite: 'Limite de consultas do Mapbox atingido. Aguardando para tentar novamente.',
            Servidor: 'Serviço de direções temporariamente indisponível.',
            RespostaInvalida: 'O Mapbox retornou uma geometria ou sequência de paradas incompleta.',
            Rede: 'Falha de conexão com o serviço de direções.',
            EmCurso: 'Aguarde o intervalo de roteamento do servidor.',
            SemGps: 'Aguardando uma posição GPS validada pelo servidor.',
            Desativado: 'Roteamento viário indisponível. Continue com os pontos oficiais.',
            ContadorIndisponivel: 'Roteamento temporariamente indisponível.',
            RequestIdConflitante: 'Identidade da consulta incompatível. Atualizando a partir do GPS.',
            ReplayIndisponivel: 'Resultado anterior indisponível nesta instância. Atualizando a partir do GPS.',
            TrechoLocal: 'Trecho fora do limite do gateway. Continue com as paradas oficiais.',
            Revisao: 'Roteiro alterado. Atualize os pontos oficiais.',
            OrcamentoGlobal: 'Orçamento compartilhado de rotas temporariamente indisponível. Continue com os pontos oficiais.',
            Orcamento: 'Limite de consultas desta viagem atingido. Continue com os pontos oficiais e a orientação local.',
        };
        super(mensagens[codigo]);
        this.codigo = codigo;
        this.tentarAposMs = tentarAposMs;
        this.status = status;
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

export type OrigemGateway = { latitude: number; longitude: number; accuracy: number; heading: number | null; speed: number | null; observadoEm: string };
export type PedidoGateway = { viagemId: number; revisao: number; inicio: number; fim: number; tentativa: 'RAIO' | 'PADRAO';
    requestId?: string; origem?: OrigemGateway };

// Chave de idempotência, não segredo: Math.random é suficiente se o runtime não oferecer crypto.
function novoRequestId() {
    const g = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
    const b = new Uint8Array(16);
    if (g?.getRandomValues) g.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
function origemValida(o?: OrigemGateway | null): OrigemGateway | undefined {
    if (!o || !Number.isFinite(o.latitude) || !Number.isFinite(o.longitude) || Math.abs(o.latitude) > 90 || Math.abs(o.longitude) > 180 ||
        !Number.isFinite(o.accuracy) || o.accuracy <= 0 || o.accuracy > 55 || typeof o.observadoEm !== 'string' || !Number.isFinite(Date.parse(o.observadoEm))) return undefined;
    const rumo = o.heading !== null && Number.isFinite(o.heading) && o.heading >= 0 && o.heading < 360 ? o.heading : null;
    const vel = o.speed !== null && Number.isFinite(o.speed) && o.speed >= 0 && o.speed <= 45 ? o.speed : null;
    return { latitude: o.latitude, longitude: o.longitude, accuracy: o.accuracy, heading: rumo, speed: vel, observadoEm: o.observadoEm };
}
type Requisitar = (path: string, options: RequestInit & { timeoutMs?: number; affectsData?: boolean }) => Promise<Response>;
type Step = { geometry?: { coordinates?: Coordenada[] }; maneuver?: {
    location?: Coordenada; instruction?: string; type?: string; modifier?: string;
} };
type Leg = { steps?: Step[]; duration?: number };

export function pedidoGateway(viagemId: number, revisao: number, indices: number[], tentativa: PedidoGateway['tentativa'], origem?: OrigemGateway | null): PedidoGateway {
    if (!Number.isSafeInteger(viagemId) || viagemId <= 0 || !Number.isSafeInteger(revisao) || revisao < 0 ||
        !indices.length || indices.some((n,i) => !Number.isSafeInteger(n) || n < 1 || (i > 0 && n !== indices[i-1]+1)))
        throw new ErroDirecoes('TrechoLocal',15000);
    // Não omite pontos nem tenta montar chunks concorrentes: servidor limita 24 destinos
    // por envio e impõe cooldown persistente. Roteiro maior permanece local.
    if(indices.length>24)throw new ErroDirecoes('TrechoLocal',15000);
    const o = origemValida(origem);
    return { viagemId,revisao,inicio:indices[0],fim:indices[indices.length-1],tentativa,requestId:novoRequestId(),...(o?{origem:o}:{}) };
}
// O UUID identifica um payload imutável. Uma retentativa com outro fix,
// revisão, janela ou tentativa deve ter uma identidade própria, mesmo se o
// servidor anterior tolerava reutilização. Não persistir coordenadas fora da sessão.
export function identidadeRetentativa(pedido: PedidoGateway, anterior?: PedidoGateway): PedidoGateway {
    const assinatura = (p: PedidoGateway) => JSON.stringify([
        p.viagemId, p.revisao, p.inicio, p.fim, p.tentativa, p.origem ?? null,
    ]);
    return anterior?.requestId && assinatura(pedido) === assinatura(anterior)
        ? { ...pedido, requestId: anterior.requestId } : pedido;
}

export async function buscarDirecoes(pedido: PedidoGateway, requisitar: Requisitar, signal: AbortSignal,
    registrar?: RegistrarTentativa, antesEnviar?: () => boolean, atualizarContador?: (n:number)=>void): Promise<Direcoes> {
    const {viagemId,...body}=pedido;
    return buscarDirecoesNoCaminho(`/viagens/${viagemId}/directions`,body,requisitar,signal,registrar,antesEnviar,atualizarContador);
}

export type PedidoGatewayExcursao = Omit<PedidoGateway,'viagemId'|'origem'> & {excursaoId:number;execucaoId:number};
export function pedidoGatewayExcursao(excursaoId:number,execucaoId:number,revisao:number,indices:number[],tentativa:PedidoGateway['tentativa']):PedidoGatewayExcursao {
    if(!Number.isSafeInteger(excursaoId)||excursaoId<=0||!Number.isSafeInteger(execucaoId)||execucaoId<=0||
        !Number.isSafeInteger(revisao)||revisao<0||!indices.length||indices.length>24||
        indices.some((n,i)=>!Number.isSafeInteger(n)||n<0||(i>0&&n!==indices[i-1]+1)))throw new ErroDirecoes('TrechoLocal',15000);
    return {excursaoId,execucaoId,revisao,inicio:indices[0],fim:indices[indices.length-1],tentativa,requestId:novoRequestId()};
}
export function buscarDirecoesExcursao(pedido:PedidoGatewayExcursao,requisitar:Requisitar,signal:AbortSignal):Promise<Direcoes>{
    const {excursaoId,execucaoId,...body}=pedido;
    return buscarDirecoesNoCaminho(`/excursoes/${excursaoId}/execucoes/${execucaoId}/directions`,body,requisitar,signal);
}
async function buscarDirecoesNoCaminho(caminho:string,pedido:Omit<PedidoGateway,'viagemId'>,requisitar:Requisitar,signal:AbortSignal,
    registrar?:RegistrarTentativa,antesEnviar?:()=>boolean,atualizarContador?:(n:number)=>void):Promise<Direcoes>{
    if(signal.aborted)throw new Error('Consulta cancelada.');
    if(antesEnviar&&!antesEnviar())throw new ErroDirecoes('EmCurso');
    const inicio=Date.now(), etapa=pedido.tentativa==='RAIO'?'raio':'padrao';
    let resposta:Response;
    try{
        resposta=await requisitar(caminho,{method:'POST',signal,timeoutMs:15000,affectsData:false,
            headers:{'Content-Type':'application/json','Cache-Control':'no-store'},body:JSON.stringify(pedido)});
    }catch{
        registrar?.({etapa,codigo:signal.aborted?'Cancelada':'Rede',ms:Date.now()-inicio});
        if(signal.aborted)throw new Error('Consulta cancelada.');
        throw new ErroDirecoes('Rede',15000);
    }
    if(signal.aborted)throw new Error('Consulta cancelada.');
    const http=resposta.status;
    const reportar=(codigo:CodigoDirecoes)=>registrar?.({etapa,codigo,http,ms:Date.now()-inicio});
    const header=resposta.headers.get('Retry-After')?.trim()??'';
    const h=/^\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now();
    const espera=Number.isFinite(h)?Math.max(0,h):0;
    const falha=http===429?'Limite':http===401||http===403?'SemAcesso':http===409?'Revisao':http===404?'Desativado':http>=500?'Servidor':null;
    if(falha){reportar(falha);throw new ErroDirecoes(falha,Math.max(15000,espera),http);}
    const envelope=await resposta.json().catch(()=>null);
    if(signal.aborted)throw new Error('Consulta cancelada.');
    if(!resposta.ok||!envelope||!Number.isSafeInteger(envelope.revisao)){reportar('RespostaInvalida');throw new ErroDirecoes('RespostaInvalida',15000);}
    if(envelope.revisao!==pedido.revisao){reportar('Revisao');throw new ErroDirecoes('Revisao',15000);}
    if(Number.isSafeInteger(envelope.consultasDirections)&&envelope.consultasDirections>=0)
        atualizarContador?.(envelope.consultasDirections);
    const servidorMs=Number.isFinite(envelope.retryAfterSegundos)?envelope.retryAfterSegundos*1000:0;
    // EmCurso é o bucket do servidor: a espera exata vale (sem piso de 15 s). Demais códigos mantêm o piso.
    const prazo=envelope.estado==='LOCAL'&&envelope.codigo==='EmCurso'?Math.max(espera,servidorMs):Math.max(15000,espera,servidorMs);
    if(envelope.estado==='LOCAL'){
        const conhecidos=['NoRoute','NoSegment','InvalidInput','SemAcesso','Limite','Servidor','RespostaInvalida','Rede','Orcamento','OrcamentoGlobal','EmCurso','SemGps','Desativado','ContadorIndisponivel','ReplayIndisponivel','RequestIdConflitante','Revisao','TrechoLocal'];
        const codigo=(envelope.codigo==='Cancelada'?'Rede':conhecidos.includes(envelope.codigo)?envelope.codigo:'RespostaInvalida') as Exclude<CodigoDirecoes,'Ok'|'Cancelada'>;
        reportar(codigo);throw new ErroDirecoes(codigo,prazo);
    }
    try{
        if(envelope.estado!=='VIARIA'||envelope.codigo!=='Ok')throw new Error();
        validarRespostaDirecoes(envelope.dados,pedido.fim-pedido.inicio+2);
        const resultado=interpretarGeometria(envelope.dados);
        const efetiva = envelope.origemEfetiva;
        if (efetiva != null) {
            if (!coordenadaValida([efetiva.longitude, efetiva.latitude]) || !Number.isFinite(efetiva.precisao) ||
                efetiva.precisao < 0 || efetiva.precisao > 55 || (efetiva.heading != null &&
                    (!Number.isFinite(efetiva.heading) || efetiva.heading < 0 || efetiva.heading >= 360))) throw new Error();
            resultado.origemEfetiva = { latitude: efetiva.latitude, longitude: efetiva.longitude,
                precisao: efetiva.precisao, heading: efetiva.heading ?? null };
        }
        reportar('Ok');return resultado;
    }catch{reportar('RespostaInvalida');throw new ErroDirecoes('RespostaInvalida',30000);}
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
    const limite = Math.max(0, metrosPercorridos) * 2 + 30;
    for (let i = 0; i < coordenadas.length - 1 && distancia <= limite; i++) {
        const [lngA, latA] = coordenadas[i], [lngB, latB] = coordenadas[i + 1];
        const inicio = { longitude: lngA, latitude: latA }, fim = { longitude: lngB, latitude: latB };
        const comprimento = distanciaMetros(inicio, fim);
        // A primeira aresta também pode ser quilométrica. Limitar o ponto
        // projetável ao prefixo fisicamente alcançável, não só seu índice.
        const t = comprimento > 0 ? Math.min(1, Math.max(0, (limite - distancia) / comprimento)) : 1;
        const fimAlcancavel = { latitude: inicio.latitude + (fim.latitude - inicio.latitude) * t,
            longitude: inicio.longitude + (fim.longitude - inicio.longitude) * t };
        const projecao = projetarNoSegmento(posicao, inicio, fimAlcancavel);
        if (projecao.distancia <= raio) return true;
        distancia += comprimento;
    }
    return false;
}

/** Compatibilidade de fallback/cache com o pedido e o prefixo alcançável. */
export function origemEfetivaCompativel(coordenadas: Coordenada[], efetiva: OrigemEfetivaDirecoes | undefined,
    solicitada: { ponto: LatLng; precisao: number }, atual: { ponto: LatLng; precisao: number }) {
    if (!efetiva) return true; // backend anterior: manter guardas existentes e watchdog
    const divergencia = distanciaMetros(efetiva, solicitada.ponto);
    const tolerancia = Math.max(20, Math.min(55, solicitada.precisao + efetiva.precisao));
    if (divergencia <= tolerancia) return true;
    const deslocamento = distanciaMetros(solicitada.ponto, atual.ponto);
    return posicaoPertoDoInicio(coordenadas, atual.ponto, deslocamento, Math.max(14, Math.min(32, atual.precisao)));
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

/** Seleção por progresso físico, restrita à perna oficial atual. */
export function selecionarManobra(manobras: Manobra[], acumuladas: number[], inicio: number, fim: number, metros: number): Manobra | null {
    return manobras.find(m => m.indiceRota >= inicio && m.indiceRota <= fim &&
        (!m.tipo.startsWith('arrive') || m.indiceRota !== inicio || inicio === fim) &&
        acumuladas[m.indiceRota] >= metros - 5) ?? null;
}
