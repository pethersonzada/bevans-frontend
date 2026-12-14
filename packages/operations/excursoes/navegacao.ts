import {criarExcursoes,validarExecucaoExcursao} from './index.ts';
import type {ExecucaoExcursao} from './types.ts';
import {buscarDirecoesExcursao,pedidoGatewayExcursao,type PedidoGatewayExcursao} from '../../navigation/direcoes.ts';

type Consulta = Parameters<typeof criarExcursoes>[0];
type Transporte = Parameters<typeof buscarDirecoesExcursao>[1];
export type ProgressoExcursao={excursaoId:number;execucaoId:number;revisao:number;indicesPendentes:number[]};
export function seloExecucaoExcursao(execucao:ExecucaoExcursao){
 const e=validarExecucaoExcursao(execucao,execucao.excursaoId);
 if(e.estado!=='EM_ANDAMENTO'||!Number.isSafeInteger(e.versao)||(e.versao??-1)<0||!e.pontos.length)throw Error('Execução ativa e revisão oficial necessárias.');
 return JSON.stringify([e.excursaoId,e.id,e.sentido,e.versao,e.pontos.map(p=>[p.tipo,p.paradaId,p.latitude,p.longitude])]);
}
export function validarProgressoExcursao(raw:unknown,e:ExecucaoExcursao):ProgressoExcursao{
 seloExecucaoExcursao(e);
 const p=raw as ProgressoExcursao|null;
 const min=e.pontos[0].tipo==='ORIGEM'?1:0;
 if(!p||p.excursaoId!==e.excursaoId||p.execucaoId!==e.id||!Number.isSafeInteger(p.revisao)||p.revisao<0||
 !Array.isArray(p.indicesPendentes)||p.indicesPendentes.length>e.pontos.length-min||
 p.indicesPendentes.some((x,i)=>!Number.isSafeInteger(x)||x<min||x>=e.pontos.length||(i>0&&x!==p.indicesPendentes[i-1]+1))||
 (p.indicesPendentes.length>0&&p.indicesPendentes.at(-1)!==e.pontos.length-1))throw Error('Progressão oficial inválida.');
 return {...p,indicesPendentes:[...p.indicesPendentes]};
}
export const seloProgresso=(p:ProgressoExcursao)=>JSON.stringify([p.excursaoId,p.execucaoId,p.revisao,p.indicesPendentes]);
export async function buscarProgressoExcursao(e:ExecucaoExcursao,api:Consulta,signal?:AbortSignal){
 return validarProgressoExcursao(await api('/operacoes/EXCURSAO/'+e.id+'/progresso',{signal}),e);
}
export async function concluirParadaExcursao(e:ExecucaoExcursao,p:ProgressoExcursao,api:Consulta,signal?:AbortSignal){
 const oficial=validarProgressoExcursao(p,e),indice=oficial.indicesPendentes[0];
 if(indice===undefined)throw Error('Todas as paradas foram concluídas.');
 const r=validarProgressoExcursao(await api('/operacoes/EXCURSAO/'+e.id+'/paradas/conclusao',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({indice,revisao:oficial.revisao}),signal}),e);
 if(r.revisao<=oficial.revisao||JSON.stringify(r.indicesPendentes)!==JSON.stringify(oficial.indicesPendentes.slice(1)))throw Error('Conclusão não confirmada. Consulte a progressão.');
 return r;
}
export async function calcularDirecoesExcursao(execucao:ExecucaoExcursao,inicio:number|null,api:Consulta,requisitar:Transporte,signal:AbortSignal,vigente=()=>true,anterior?:PedidoGatewayExcursao){
 const selo=seloExecucaoExcursao(execucao);
 const conferir=async()=>{
  if(signal.aborted||!vigente())throw Error('Consulta cancelada.');
  const atual=await criarExcursoes(api).buscarExecucaoExcursao(execucao.excursaoId,execucao.id,signal);
  if(signal.aborted||!vigente()||seloExecucaoExcursao(atual)!==selo)throw Error('A execução oficial mudou. Atualize o roteiro.');
  const p=await buscarProgressoExcursao(atual,api,signal);
  if(signal.aborted||!vigente())throw Error('Consulta cancelada.');
  return p;
 };
 const progresso=await conferir(),indices=progresso.indicesPendentes.slice(0,24);
 if(!indices.length)throw Error('Todas as paradas foram concluídas.');
 if(inicio!==null&&inicio!==indices[0])throw Error('Próxima parada oficial divergente.');
 let pedido=pedidoGatewayExcursao(execucao.excursaoId,execucao.id,progresso.revisao,indices,'PADRAO');
 if(anterior?.requestId&&['excursaoId','execucaoId','revisao','inicio','fim','tentativa'].every(k=>anterior[k as keyof PedidoGatewayExcursao]===pedido[k as keyof PedidoGatewayExcursao]))pedido={...pedido,requestId:anterior.requestId};
 const direcoes=await buscarDirecoesExcursao(pedido,requisitar,signal);
 if(seloProgresso(await conferir())!==seloProgresso(progresso))throw Error('A progressão oficial mudou. Atualize o roteiro.');
 return {direcoes,inicio:pedido.inicio,fim:pedido.fim,selo,pedido,progresso};
}
