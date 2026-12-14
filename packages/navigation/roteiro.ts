import { coordenadaValida } from '../maps/index.ts';
export type CoordenadaRoteiro = { latitude: number; longitude: number };
export type PassageiroRoteiro = CoordenadaRoteiro & { id: number; nome: string };
export type PontoOperacional = CoordenadaRoteiro & {
    tipo: 'ORIGEM' | 'DESTINO' | 'PARADA' | 'INDIVIDUAL' | 'EXCEPCIONAL';
    paradaId: number | null;
    nome: string;
    passageiros: PassageiroRoteiro[];
};
// A posição no snapshot distingue inclusive pontos coincidentes e IDs de domínios diferentes.
export type PontoNavegacao = PontoOperacional & { chave: string };
export type ExecucaoRoteiro = { usuarioId: string; turmaId: number; viagemId: number; sentido: 'IDA' | 'VOLTA'; rotaPublicaId?: number; privadaConfirmada?: boolean };
export type PainelRoteiro = {
    referenciaId: number; tipo: string; sentido: string;
    contadores: { esperados: number }; registros: { alunoId: number; paradaId: number | null; ordem: number }[];
};

const falha = () => new Error('O roteiro operacional está incompleto ou inválido. Nenhum ponto obrigatório pode ser omitido. Atualize antes de navegar.');
const idValido = (id: unknown) => Number.isSafeInteger(id) && (id as number) > 0;

export function validarPontoRoteiro(p: CoordenadaRoteiro): void {
    if (!coordenadaValida(p)) throw falha();
}

export function validarRoteiroOperacional(dados: unknown): PontoNavegacao[] {
    if (!Array.isArray(dados) || dados.length < 2) throw falha();
    const passageiros = new Set<number>();
    return dados.map((p: PontoOperacional, indice) => {
        if (!p || !['ORIGEM', 'DESTINO', 'PARADA', 'INDIVIDUAL', 'EXCEPCIONAL'].includes(p.tipo) ||
            (indice === 0 ? p.tipo !== 'ORIGEM' : indice === dados.length - 1 ? p.tipo !== 'DESTINO' : ['ORIGEM', 'DESTINO'].includes(p.tipo)) ||
            !(p.paradaId === null || idValido(p.paradaId)) || (p.tipo === 'PARADA' && p.paradaId === null) ||
            typeof p.nome !== 'string' || !p.nome.trim() || !Array.isArray(p.passageiros)) throw falha();
        validarPontoRoteiro(p);
        for (const passageiro of p.passageiros) {
            if (!passageiro || !idValido(passageiro.id) || passageiros.has(passageiro.id) ||
                typeof passageiro.nome !== 'string' || !passageiro.nome.trim()) throw falha();
            validarPontoRoteiro(passageiro);
            passageiros.add(passageiro.id);
        }
        return { ...p, passageiros: p.passageiros.map(a => ({ ...a })), chave: `${indice}:${p.tipo}:${p.paradaId ?? ''}` };
    });
}

export function conferirSnapshotRoteiro(pontos: PontoNavegacao[], operacao: PainelRoteiro | null, viagemId: number, sentido: string): void {
    const passageiros = pontos.flatMap((p, ordem) => p.passageiros.map(a => ({ ...a, ordem, paradaId: p.paradaId })));
    if (!idValido(viagemId) || !['IDA', 'VOLTA'].includes(sentido) || !operacao || operacao.referenciaId !== viagemId || operacao.tipo !== 'VIAGEM' || operacao.sentido !== sentido ||
        !Array.isArray(operacao.registros) || operacao.contadores?.esperados !== passageiros.length ||
        operacao.registros.length !== passageiros.length ||
        new Set(operacao.registros.map(r => r.alunoId)).size !== passageiros.length ||
        passageiros.some(p => !operacao.registros.some(r => r.alunoId === p.id && r.paradaId === p.paradaId && r.ordem === p.ordem))) {
        throw new Error('Os passageiros e paradas do roteiro não correspondem à operação desta viagem. Atualize antes de navegar.');
    }
}

export function assinaturaRoteiro(execucao: ExecucaoRoteiro, pontos: PontoNavegacao[]): string {
    const identidade = [execucao.usuarioId, execucao.turmaId, execucao.viagemId, execucao.sentido];
    if (execucao.rotaPublicaId !== undefined) identidade.push('PUBLICA', execucao.rotaPublicaId);
    return resumoRoteiro(JSON.stringify([...identidade, pontos]));
}

// Identificador compacto para detectar mudanças. O cache não grava nomes ou
// coordenadas e não substitui a validação do painel autenticado.
function resumoRoteiro(texto: string): string {
    let a = 2166136261, b = 0x9e3779b9;
    for (let i = 0; i < texto.length; i++) {
        const unidade = texto.charCodeAt(i);
        a = Math.imul(a ^ unidade, 16777619);
        b = Math.imul(b ^ unidade, 2246822519);
    }
    return `v6:${(a >>> 0).toString(16)}:${(b >>> 0).toString(16)}`;
}

export function chaveCacheRoteiro(tipo: 'visitadas', execucao: ExecucaoRoteiro): string {
    const modalidade = execucao.rotaPublicaId === undefined ? '' : `:PUBLICA:${execucao.rotaPublicaId}`;
    return `@bevans:roteiro:v5:${tipo}:${encodeURIComponent(execucao.usuarioId)}:${execucao.turmaId}:${execucao.viagemId}:${execucao.sentido}${modalidade}`;
}

// Só aceita progresso contíguo do mesmo snapshot. Cache desconhecido nunca elimina pontos.
export function restaurarVisitadas(dados: unknown, assinatura: string, pontos: PontoNavegacao[]): Set<string> {
    const cache = dados as { assinatura?: string; chaves?: unknown[] } | null;
    const antiga = typeof cache?.assinatura === 'string' && cache.assinatura.startsWith('[')
        ? resumoRoteiro(cache.assinatura) : null;
    if (!cache || (cache.assinatura !== assinatura && antiga !== assinatura) || !Array.isArray(cache.chaves) ||
        cache.chaves.length > pontos.length || cache.chaves.some((chave, i) => chave !== pontos[i].chave)) return new Set();
    return new Set(cache.chaves as string[]);
}

export const LIMITE_WAYPOINTS_MAPBOX = 25;
export const LIMITE_DESTINOS_GATEWAY = LIMITE_WAYPOINTS_MAPBOX - 1;

// A fila pertence ao roteiro oficial; a janela nunca altera a fila, não
// reordena destinos e não remove pontos coincidentes. O próximo lote só
// deve ser escolhido a partir de conclusões reconhecidas pelo backend.
export function selecionarJanelaDirecoes<T>(pendentes: readonly T[]): T[] {
    return pendentes.slice(0, LIMITE_DESTINOS_GATEWAY);
}
// Identidade do pedido: assinatura da execução, revisão e fila oficial ordenada.
export function seloConsultaOperacional(assinatura: string, revisao: number, chavesPendentes: readonly string[]): string {
    return JSON.stringify([assinatura, revisao, chavesPendentes]);
}

// Reconciliar somente o sufixo oficial. Pontos fora da janela carregam
// indiceRota -1; nunca avançar a geometria para uma parada sem mapeamento.
export function reconciliarFilaDirecoes<T extends { chave: string; ponto: CoordenadaRoteiro; indiceRota: number }>(
    antes: readonly T[], pendentes: readonly PontoNavegacao[], inicioAnterior = 0) {
    const deslocamento = antes.length - pendentes.length;
    const restante = antes.slice(Math.max(0, deslocamento));
    const mesmoSufixo = deslocamento >= 0 && restante.length === pendentes.length &&
        (!restante.length || restante[0].indiceRota >= 0) &&
        restante.every((p, i) => p.chave === pendentes[i].chave &&
            p.ponto.latitude === pendentes[i].latitude && p.ponto.longitude === pendentes[i].longitude);
    return { deslocamento, restante, mesmoSufixo,
        inicioRestante: deslocamento > 0 ? antes[deslocamento - 1]?.indiceRota : inicioAnterior,
        proxima: restante[0] ?? null };
}

export function pontosParaDirecoes(posicao: CoordenadaRoteiro, pendentes: PontoNavegacao[]): CoordenadaRoteiro[] {
    validarPontoRoteiro(posicao);
    pendentes.forEach(validarPontoRoteiro);
    return [posicao, ...pendentes];
}

// Compartilha somente o último ponto de cada trecho com o início do seguinte.
export function dividirPontosParaDirecoes(pontos: CoordenadaRoteiro[]): CoordenadaRoteiro[][] {
    if (pontos.length < 2) throw new Error('São necessários dois pontos para navegar.');
    pontos.forEach(validarPontoRoteiro);
    const trechos: CoordenadaRoteiro[][] = [];
    for (let inicio=0; inicio<pontos.length-1; inicio+=LIMITE_WAYPOINTS_MAPBOX-1)
        trechos.push(pontos.slice(inicio,inicio+LIMITE_WAYPOINTS_MAPBOX));
    return trechos;
}

export function validarRespostaDirecoes(dados: any, quantidade: number): void {
    if (dados?.code !== 'Ok' || !dados.routes?.length) throw new Error(dados?.message || 'Mapbox não retornou uma rota válida.');
    const rota = dados.routes[0];
    const coordenadaValida = (c: unknown) => Array.isArray(c) && c.length === 2 &&
        Number.isFinite(c[0]) && Math.abs(c[0]) <= 180 && Number.isFinite(c[1]) && Math.abs(c[1]) <= 90;
    if (rota.geometry?.type !== 'LineString' || !Array.isArray(rota.geometry.coordinates) || rota.geometry.coordinates.length < 2 ||
        !rota.geometry.coordinates.every(coordenadaValida) || !Array.isArray(rota.legs) || rota.legs.length !== quantidade - 1 ||
        !Array.isArray(dados.waypoints) || dados.waypoints.length !== quantidade ||
        !dados.waypoints.every((w: any) => coordenadaValida(w?.location))) {
        throw new Error('Mapbox não retornou todos os pontos obrigatórios ou a geometria completa.');
    }
}

export function filtrarGeometriasLegadas(chaves: readonly string[]) {
    return chaves.filter(chave => /^@bevans:roteiro:v[45]:geometria:/.test(chave));
}

type LinhaGeoJson = { type: 'FeatureCollection'; features: [{
    type: 'Feature'; properties: Record<string, never>;
    geometry: { type: 'LineString'; coordinates: [number, number][] };
}] };
export type TrechosRoteiro = { percorrido: LinhaGeoJson | null; atual: LinhaGeoJson | null; futuro: LinhaGeoJson | null };

const linha = (coordenadas: [number, number][]): LinhaGeoJson | null => coordenadas.length < 2 ? null : ({
    type: 'FeatureCollection', features: [{
        type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coordenadas },
    }],
});

// Recorta exclusivamente a geometria viária devolvida pelo Mapbox. O índice da
// próxima parada vem dos waypoints reconciliados e nunca de proximidade GPS.
export function separarTrechosRoteiro(
    coordenadas: [number, number][], indiceProjecao: number | null, indiceProximaParada: number | null
): TrechosRoteiro {
    const vazio = { percorrido: null, atual: null, futuro: null };
    if (!Array.isArray(coordenadas) || coordenadas.length < 2 ||
        !coordenadas.every(c => Array.isArray(c) && c.length === 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])) ||
        !Number.isInteger(indiceProximaParada) || indiceProximaParada! < 0 || indiceProximaParada! >= coordenadas.length) return vazio;
    const inicio = indiceProjecao === null ? 0 : Math.max(0, Math.min(indiceProximaParada! - 1, indiceProjecao));
    if (indiceProjecao !== null && (!Number.isInteger(indiceProjecao) || indiceProjecao < 0 || indiceProjecao >= coordenadas.length - 1)) return vazio;
    return {
        percorrido: linha(coordenadas.slice(0, inicio + 1)),
        atual: linha(coordenadas.slice(inicio, indiceProximaParada! + 1)),
        futuro: linha(coordenadas.slice(indiceProximaParada!)),
    };
}
