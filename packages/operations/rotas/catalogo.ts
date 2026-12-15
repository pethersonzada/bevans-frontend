import {idSeguro as recursoId,paginaValida} from '../../types/validation.ts';
import type {Pagina} from '../../types/index.ts';
// Contrato paginado do catálogo público autenticado. Não inclua dados de turmas privadas.
const camposTexto=['q','cidade','destino','turno','campus','regiao'] as const;

export const filtrosCatalogoIniciais=Object.freeze({
 q:'',cidade:'',destino:'',turno:'',categoria:'',dia:'',campus:'',regiao:'',somenteComVagas:false,somenteFavoritas:false,
});

export function normalizarFiltrosCatalogo(filtros:Partial<FiltrosCatalogo>={},cursor=false){
 const result:Record<string,string>={};
 for(const campo of cursor?[...camposTexto,'origem'] as const:camposTexto){
  const value=String(filtros[campo]??'').trim();
  if(value.length>160)throw new Error('Os filtros de texto aceitam até 160 caracteres.');
  if(value)result[campo]=value;
 }
 if(filtros.categoria){
  if(!['ESCOLAR','UNIVERSITARIA','OUTROS'].includes(filtros.categoria))throw new Error('Categoria inválida.');
  result.categoria=filtros.categoria;
 }
 if(filtros.dia){
  if(!['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'].includes(filtros.dia))
   throw new Error('Dia de operação inválido.');
  result.dia=filtros.dia;
 }
 if(cursor&&filtros.modo){if(!['FIXA','FLEXIVEL'].includes(filtros.modo))throw Error('Modo inválido.');result.modo=filtros.modo;}
 if(cursor&&filtros.data){if(!/^\d{4}-\d{2}-\d{2}$/.test(filtros.data)||Number.isNaN(Date.parse(filtros.data))||new Date(filtros.data).toISOString().slice(0,10)!==filtros.data)throw Error('Data inválida.');result.data=filtros.data;}
 if(filtros.somenteComVagas)result.somenteComVagas='true';
 if(filtros.somenteFavoritas)result.somenteFavoritas='true';
 return result;
}

export type ResumoRota = { id: number; nome: string; cidade: string; destino: string; motoristaNome: string;
    categoria: string; modo: string; favorita: boolean; horarioIda: string | null; horarioVolta: string | null;
    vagas: { capacidade: number | null; ocupados: number; disponiveis: number | null } };
export type FiltrosCatalogo = { cidade: string; destino: string; categoria: string; somenteFavoritas: boolean;
    origem?: string; campus?: string; regiao?: string; q?: string; dia?: string; data?: string; turno?: string; modo?: string; somenteComVagas?: boolean };
export type ResumoRotaCursor = ResumoRota & { origem: string; dias: string[]; campus?: string | null; turno?: string | null; regiao?: string | null };
export type PaginaCursor = { itens: ResumoRotaCursor[]; proximoCursor: number | null };

export function criarCatalogo(apiRequest:<T>(path:string,options?:RequestInit)=>Promise<T|null>,write:(path:string,options?:RequestInit)=>Promise<unknown>=apiRequest){
async function consultarCatalogo(filtros: FiltrosCatalogo, pagina: number, signal?: AbortSignal) {
    const params = new URLSearchParams({ pagina: String(pagina), tamanho: '20' });
    for (const [key,value] of Object.entries(normalizarFiltrosCatalogo(filtros))) params.set(key,value);
    const result = paginaValida(await apiRequest<Pagina<ResumoRota>>(`/rotas-publicas/catalogo?${params}`, { signal }));
    if (result.itens.some(r => !r || !Number.isSafeInteger(r.id) || r.id <= 0 || typeof r.nome !== 'string'
        || typeof r.favorita !== 'boolean' || !r.vagas)) throw new Error('Resposta de catálogo inválida.');
    return result;
}
async function alterarFavorito(id: number, favorito: boolean) {
    await write(`/rotas-publicas/${recursoId(id)}/favorito`, { method: favorito ? 'PUT' : 'DELETE' });
}

async function consultarCatalogoCursor(filtros: FiltrosCatalogo, cursor: number | null, signal?: AbortSignal): Promise<PaginaCursor> {
    const params = new URLSearchParams({ tamanho: '20' });
    if (cursor !== null) params.set('cursor', String(recursoId(cursor)));
    for (const [key,value] of Object.entries(normalizarFiltrosCatalogo(filtros,true))) params.set(key,value);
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

 async function solicitarVagaRota(id:number){const r=await apiRequest<{id:number;status:string;turmaId?:number}>(`/rotas-publicas/${recursoId(id)}/solicitacoes`,{method:'POST'});if(!r||recursoId(r.id)!==r.id||!['PENDENTE','APROVADO'].includes(r.status))throw new Error('A solicitação de vínculo não foi confirmada. Consulte suas solicitações.');return r;}
 return {consultarCatalogo,consultarCatalogoCursor,alterarFavorito,solicitarVagaRota};
}
