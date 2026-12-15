import {apiRequest} from '../config/api';
import {consultarHistoricoTurma as consultar} from '../../../../packages/operations/historico/index.ts';
export {dataRegistroHistorico,rotuloHistoricoPassageiro,TAMANHO_HISTORICO} from '../../../../packages/operations/historico/index.ts';
export const consultarHistoricoTurma=(turmaId:number,antes:number|null,signal?:AbortSignal)=>consultar(apiRequest,turmaId,antes,signal);
