export {filtrosCatalogoIniciais,normalizarFiltrosCatalogo} from '../../../../packages/operations/rotas/catalogo.ts';
export function lerPaginaCatalogo(resposta){
 if(!resposta||!Array.isArray(resposta.itens)||!Number.isSafeInteger(resposta.total)
    ||resposta.total<0||!Number.isSafeInteger(resposta.pagina)||resposta.pagina<0
    ||!Number.isSafeInteger(resposta.totalPaginas)||resposta.totalPaginas<0)
  throw new Error('A API retornou uma página de rotas inválida.');
 return resposta;
}
