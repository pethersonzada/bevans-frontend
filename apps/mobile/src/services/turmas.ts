import {apiFetch,apiRequest,readApiError,ResourceUnavailableError} from '../config/api';
import {criarServicosTurmas} from '../../../../packages/operations/turmas/index.ts';
export {parseTurma,validarAssentos,lerAssentos} from '../../../../packages/operations/turmas/index.ts';
export type {VagasTurma} from '../types/turma';
const servicos=criarServicosTurmas(apiRequest,async(path,options)=>{const r=await apiFetch(path,options);if(!r.ok)throw await readApiError(r);},id=>new ResourceUnavailableError('turma',id));
export const {listarTurmasMotorista,buscarTurmaMotorista,criarTurma,atualizarTurma,excluirTurma,regenerarCodigoTurma,salvarPontoTurma,consultarVagasTurma}=servicos;
