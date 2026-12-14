import {criarExcursoes,validarExecucaoExcursao} from './index.ts';
import type {ExecucaoExcursao} from './types.ts';
import {buscarDirecoesExcursao,pedidoGatewayExcursao,type PedidoGatewayExcursao} from '../../navigation/direcoes.ts';

type Consulta = Parameters<typeof criarExcursoes>[0];
type Transporte = Parameters<typeof buscarDirecoesExcursao>[1];
export function seloExecucaoExcursao(execucao:ExecucaoExcursao){
 const e=validarExecucaoExcursao(execucao,execucao.excursaoId);
 if(e.estado!=='EM_ANDAMENTO'||!Number.isSafeInteger(e.versao)||(e.versao??-1)<0||e.pontos.length<2)throw Error('Execução ativa e revisão oficial necessárias.');
 return JSON.stringify([e.excursaoId,e.id,e.sentido,e.versao,e.pontos.map(p=>[p.tipo,p.paradaId,p.latitude,p.longitude])]);
}
// Um único trecho autorizado por ação; sem concatenação, avanço automático ou fallback externo.
export async function calcularDirecoesExcursao(execucao:ExecucaoExcursao,inicio:number,api:Consulta,requisitar:Transporte,signal:AbortSignal,vigente=()=>true,anterior?:PedidoGatewayExcursao){
 const selo=seloExecucaoExcursao(execucao);
 const conferir=async()=>{
  if(signal.aborted||!vigente())throw Error('Consulta cancelada.');
  const atual=await criarExcursoes(api).buscarExecucaoExcursao(execucao.excursaoId,execucao.id,signal);
  if(signal.aborted||!vigente()||seloExecucaoExcursao(atual)!==selo)throw Error('A execução oficial mudou. Atualize o roteiro.');
 };
 if(!Number.isSafeInteger(inicio)||inicio<1||inicio>=execucao.pontos.length)throw Error('Parada inválida.');
 const fim=Math.min(execucao.pontos.length-1,inicio+23);
 let pedido=pedidoGatewayExcursao(execucao.excursaoId,execucao.id,execucao.versao!,Array.from({length:fim-inicio+1},(_,i)=>inicio+i),'PADRAO');
 if(anterior?.requestId&&['excursaoId','execucaoId','revisao','inicio','fim','tentativa'].every(k=>anterior[k as keyof PedidoGatewayExcursao]===pedido[k as keyof PedidoGatewayExcursao]))pedido={...pedido,requestId:anterior.requestId};
 await conferir();
 const direcoes=await buscarDirecoesExcursao(pedido,requisitar,signal);
 await conferir();
 return {direcoes,inicio,fim,selo,pedido};
}
