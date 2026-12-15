import {apiFetch,apiRequest,readApiError} from '../config/api';
import {listarTurmasMotorista} from './turmas';
import {criarServicosPassageiros} from '../../../../packages/operations/passageiros/index.ts';
import {criarServicosTurmas} from '../../../../packages/operations/turmas/index.ts';
const servicos=criarServicosPassageiros(apiRequest,async(path,options)=>{const r=await apiFetch(path,options);if(!r.ok)throw await readApiError(r);});
export const {analisarVinculo,solicitarEntrada}=servicos;
export const minhasTurmasPassageiro=criarServicosTurmas(apiRequest).listarTurmasPassageiro;
export async function listarVinculosPendentes(usuarioId:string,signal?:AbortSignal){
 return servicos.listarVinculosPendentes(await listarTurmasMotorista(usuarioId,signal),signal);
}
