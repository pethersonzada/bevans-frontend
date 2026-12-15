import {apiRequest} from '../config/api';
import {criarAlteracoesViagem} from '../../../../packages/operations/presenca/alteracao.ts';
export type {PedidoAlteracao,MinhaAlteracao} from '../../../../packages/operations/presenca/alteracao.ts';
export const {consultarMinhaAlteracao,solicitarAlteracao,solicitarCancelamentoPresenca,cancelarAlteracao,listarAlteracoes,decidirAlteracao,planejarVoltaDuranteIda}=criarAlteracoesViagem(apiRequest);
