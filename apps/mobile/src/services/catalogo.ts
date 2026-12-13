import { apiRequest, apiFetch, readApiError } from '../config/api';

export type Pagina<T> = { itens: T[]; pagina: number; totalPaginas: number; total: number };
export type ResumoRota = { id: number; nome: string; cidade: string; destino: string; motoristaNome: string;
    categoria: string; modo: string; favorita: boolean; horarioIda: string | null; horarioVolta: string | null;
    vagas: { capacidade: number | null; ocupados: number; disponiveis: number | null } };
export type FiltrosCatalogo = { cidade: string; destino: string; categoria: string; somenteFavoritas: boolean;
    origem?: string; campus?: string; data?: string; turno?: string; modo?: string; somenteComVagas?: boolean };
export function recursoId(value: number | string): number {
    if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw new Error('Identificador inválido.');
    return Number(value);
}
export function paginaValida<T>(value: Pagina<T> | null): Pagina<T> {
    if (!value || !Array.isArray(value.itens) || !Number.isInteger(value.pagina) || value.pagina < 0
        || !Number.isInteger(value.totalPaginas) || value.totalPaginas < 0 || !Number.isInteger(value.total) || value.total < 0)
        throw new Error('O servidor retornou uma página inválida.');
    return value;
}
export async function consultarCatalogo(filtros: FiltrosCatalogo, pagina: number, signal?: AbortSignal) {
    const params = new URLSearchParams({ pagina: String(pagina), tamanho: '20' });
    for (const key of ['cidade', 'destino', 'categoria'] as const) if (filtros[key].trim()) params.set(key, filtros[key].trim());
    if (filtros.somenteFavoritas) params.set('somenteFavoritas', 'true');
    const result = paginaValida(await apiRequest<Pagina<ResumoRota>>(`/rotas-publicas/catalogo?${params}`, { signal }));
    if (result.itens.some(r => !r || !Number.isSafeInteger(r.id) || r.id <= 0 || typeof r.nome !== 'string'
        || typeof r.favorita !== 'boolean' || !r.vagas)) throw new Error('Resposta de catálogo inválida.');
    return result;
}
export async function alterarFavorito(id: number, favorito: boolean) {
    const response = await apiFetch(`/rotas-publicas/${recursoId(id)}/favorito`, { method: favorito ? 'PUT' : 'DELETE' });
    if (!response.ok) throw await readApiError(response);
}

export type ResumoRotaCursor = ResumoRota & { origem: string; dias: string[]; campus?: string | null; turno?: string | null; regiao?: string | null };
export type PaginaCursor = { itens: ResumoRotaCursor[]; proximoCursor: number | null };

export async function consultarCatalogoCursor(filtros: FiltrosCatalogo, cursor: number | null, signal?: AbortSignal): Promise<PaginaCursor> {
    const params = new URLSearchParams({ tamanho: '20' });
    if (cursor !== null) params.set('cursor', String(recursoId(cursor)));
    for (const key of ['cidade', 'origem', 'destino', 'campus', 'categoria', 'data', 'turno', 'modo'] as const) {
        const value = filtros[key]?.trim();
        if (value) params.set(key, value);
    }
    if (filtros.somenteFavoritas) params.set('somenteFavoritas', 'true');
    if (filtros.somenteComVagas) params.set('somenteComVagas', 'true');
    const result = await apiRequest<PaginaCursor>(`/rotas-publicas/catalogo/cursor?${params}`, { signal });
    const invalida = () => new Error('Resposta de catálogo por cursor inválida.');
    if (!result || !Array.isArray(result.itens) || result.itens.length > 20) throw invalida();
    let anterior = cursor ?? 0;
    for (const rota of result.itens) {
        if (!rota || !Number.isSafeInteger(rota.id) || rota.id <= anterior || typeof rota.nome !== 'string'
            || typeof rota.origem !== 'string' || typeof rota.favorita !== 'boolean' || !rota.vagas || !Array.isArray(rota.dias)) throw invalida();
        anterior = rota.id;
    }
    if (result.proximoCursor !== null && (!result.itens.length || !Number.isSafeInteger(result.proximoCursor) || result.proximoCursor !== anterior)) throw invalida();
    return result;
}
