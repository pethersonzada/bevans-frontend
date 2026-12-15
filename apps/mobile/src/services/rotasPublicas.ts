import {apiRequest} from '../config/api';
import {criarServicosRotas} from '../../../../packages/operations/rotas/index.ts';
export {pontoValido,parseRotaPublica} from '../../../../packages/operations/rotas/index.ts';
export const {listarMinhasRotas,buscarRotaPublica,salvarRotaPublica,salvarParadasPublicas,publicarRota,planejarRotaPublica}=criarServicosRotas(apiRequest);
