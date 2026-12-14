import {apiRequest,apiFetch,readApiError} from '../config/api';
export {idSeguro as recursoId,paginaValida} from '../../../../packages/types/validation.ts';
export type {Pagina} from '../../../../packages/types/index.ts';
export type {ResumoRota,FiltrosCatalogo,ResumoRotaCursor,PaginaCursor} from '../../../../packages/operations/rotas/catalogo.ts';
import {criarCatalogo} from '../../../../packages/operations/rotas/catalogo.ts';
export const {consultarCatalogo,consultarCatalogoCursor,alterarFavorito,solicitarVagaRota}=criarCatalogo(apiRequest,async(path,options)=>{const response=await apiFetch(path,options);if(!response.ok)throw await readApiError(response);});
