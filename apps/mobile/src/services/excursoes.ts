import {validarPaginaConvite} from './paginaConvite';
export {validarPaginaConvite} from './paginaConvite';
import {apiFetch,apiRequest,readApiJson} from '../config/api';
import {criarExcursoes,caminhoPlanejamentoExcursao,validarPontosPlanejamento} from '../../../../packages/operations/excursoes/index.ts';
export {validarExecucaoExcursao,type DadosExcursao,type Excursao,type ExecucaoExcursao,type ParadaExcursao,type InscritoExcursao} from '../../../../packages/operations/excursoes/index.ts';
const servicos=criarExcursoes(apiRequest);
export const {listarExcursoes,buscarExcursao,salvarExcursao,acaoExcursao,salvarColetaExcursao,confirmarPersistenciaExcursao,listarExecucoes,buscarExecucaoExcursao,iniciarExcursao,criarConviteExcursao,participantesExcursao,confirmarParticipante,convitesExcursao,revogarConviteExcursao}=servicos;
export async function finalizarExcursao(id:number,execucao:number){
 const r=await servicos.finalizarExcursao(id,execucao);
 try { await (await import('./gpsSegundoPlano')).pararGpsSegundoPlano('EXCURSAO',String(execucao)); } catch { /* A task verifica o estado oficial. */ }
 return r;
}
export function linkConvite(base:string|undefined,token:string) {
    const url=validarPaginaConvite(base);
    if(typeof token!=='string'||!token.trim()||/\s/.test(token))throw new Error('Este convite não possui um link válido nesta sessão.');
    url.hash=token;return url.toString();
}

export async function planejarExcursao(id:number,sentido:'IDA'|'VOLTA',otimizar:boolean,signal?:AbortSignal){
    const response=await apiFetch(caminhoPlanejamentoExcursao(id,sentido,otimizar),{method:'POST',signal});
    // Development diagnostics contain no names, coordinates or participant data.
    if(typeof __DEV__!=='undefined'&&__DEV__)console.info('[ExcursaoPlanejamentoHTTP]',JSON.stringify({sentido,otimizar,status:response.status}));
    const pontos=validarPontosPlanejamento(await readApiJson<unknown>(response));
    if(typeof __DEV__!=='undefined'&&__DEV__)console.info('[ExcursaoPlanejamentoPontos]',JSON.stringify({sentido,quantidade:pontos.length,tipos:pontos.map(p=>p.tipo??'SEM_TIPO'),coordenadasValidas:true}));
    return pontos;
}
