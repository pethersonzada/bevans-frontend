import {validarRoteiroOperacional,conferirSnapshotRoteiro,assinaturaRoteiroWeb} from './roteiro-operacional-web.mjs';
import {pedidoGateway,buscarDirecoes,ErroDirecoes} from '../../../../packages/navigation/direcoes.ts';
import {obterSessaoDirecoes,iniciarConsulta,reservarEnvio,finalizarConsulta,confirmarContador} from '../../../../packages/navigation/economia.ts';
import {medirRota} from '../../../../packages/maps/index.ts';
import {selecionarJanelaDirecoes} from '../../../../packages/navigation/roteiro.ts';

export function lerSnapshotWeb(dados,viagemId,sentido){
 const painel=dados?.painel,pontos=validarRoteiroOperacional(dados?.roteiro);
 conferirSnapshotRoteiro(pontos,painel,viagemId,sentido);
 if(!Number.isSafeInteger(painel.ordemRevisao)||painel.ordemRevisao<0||
    !Array.isArray(dados.paradasConcluidas)||dados.paradasConcluidas.length>=pontos.length||
    dados.paradasConcluidas.some((chave,i)=>chave!==pontos[i+1].chave))throw Error('Revisão ou conclusões oficiais do roteiro inválidas.');
 return {pontos,revisao:painel.ordemRevisao,concluidas:[...dados.paradasConcluidas],modalidade:painel.modalidade};
}
export function assinaturaSnapshotWeb(contexto,snapshot){
 return JSON.stringify([assinaturaRoteiroWeb(contexto,snapshot.pontos),snapshot.revisao,snapshot.concluidas,snapshot.modalidade]);
}
// Uma única consulta manual. O servidor seleciona a origem GPS autorizada;
// não envia novamente coordenadas privadas nem tenta outro provedor.
export async function calcularGatewayWeb({snapshot,contexto,uid,requisitar,signal,agora=Date.now()}){
 if(typeof uid!=='string'||!uid||typeof requisitar!=='function'||signal?.aborted)throw Error('Sessão ou consulta encerrada.');
 assinaturaSnapshotWeb(contexto,snapshot);
 const inicio=snapshot.concluidas.length+1,ultimo=snapshot.pontos.length-1;
 if(inicio>ultimo)throw Error('Todas as paradas já foram concluídas.');
 const pendentes=ultimo-inicio+1;
 const janela=selecionarJanelaDirecoes(snapshot.pontos.slice(inicio));
 const indices=janela.map((_,i)=>inicio+i);
 const fim=indices[indices.length-1];
 const sessao=obterSessaoDirecoes({usuarioId:uid,turmaId:contexto.turmaId,viagemId:contexto.viagemId,sentido:contexto.sentido,privadaConfirmada:snapshot.modalidade==='PRIVADA'});
 if(!iniciarConsulta(sessao,agora))throw new ErroDirecoes(sessao.orcamentoEsgotado?'Orcamento':'EmCurso');
 try{
  const pedido=pedidoGateway(contexto.viagemId,snapshot.revisao,indices,'PADRAO');
  const result=await buscarDirecoes(pedido,requisitar,signal,undefined,()=>reservarEnvio(sessao,agora),n=>confirmarContador(sessao,n));
  if(result.indicesWaypoints.length!==indices.length+1||
     result.indicesWaypoints.some((v,i)=>!Number.isSafeInteger(v)||v<0||v>=result.coordenadas.length||(i&&v<result.indicesWaypoints[i-1])))throw new ErroDirecoes('RespostaInvalida');
  const medidas=medirRota(result.coordenadas),limite=result.indicesWaypoints[1];
  const instrucoes=result.manobras.map((m,i)=>{
   const prox=result.manobras[i+1]?.indiceRota??result.coordenadas.length-1;
   return {instruction:m.instrucao,distance:Math.max(0,medidas.acumuladas[prox]-medidas.acumuladas[m.indiceRota])};
  });
  sessao.ultimoSucesso=agora;
  return {geometria:result.coordenadas,instrucoes,limiteAtual:limite>0?limite:null,pendentes,destinosJanela:indices.length,inicio,fim,restantesAposJanela:pendentes-indices.length,distancia:medidas.acumuladas.at(-1),manobras:result.manobras,duracaoAtual:result.duracoes[0]??null};
 }catch(e){
  if(e instanceof ErroDirecoes){sessao.esperaProvedor=Math.max(sessao.esperaProvedor,agora+e.tentarAposMs);if(e.codigo==='Orcamento')sessao.orcamentoEsgotado=true;}
  throw e;
 }finally{finalizarConsulta(sessao);}
}
