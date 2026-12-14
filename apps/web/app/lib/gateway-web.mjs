import {validarRoteiroOperacional,conferirSnapshotRoteiro,assinaturaRoteiroWeb} from './roteiro-operacional-web.mjs';
import {pedidoGateway,identidadeRetentativa,buscarDirecoes,origemEfetivaCompativel,ErroDirecoes} from '../../../../packages/navigation/direcoes.ts';
import {obterSessaoDirecoes,iniciarConsulta,reservarEnvio,finalizarConsulta,confirmarContador} from '../../../../packages/navigation/economia.ts';
import {medirRota,posicaoCompativelComTrecho} from '../../../../packages/maps/index.ts';
import {selecionarJanelaDirecoes,reconciliarFilaDirecoes,seloConsultaOperacional} from '../../../../packages/navigation/roteiro.ts';

export function lerSnapshotWeb(dados,viagemId,sentido){
 const painel=dados?.painel,pontos=validarRoteiroOperacional(dados?.roteiro);
 conferirSnapshotRoteiro(pontos,painel,viagemId,sentido);
 if(!Number.isSafeInteger(painel.ordemRevisao)||painel.ordemRevisao<0||
    !Array.isArray(dados.paradasConcluidas)||dados.paradasConcluidas.length>=pontos.length||
    dados.paradasConcluidas.some((chave,i)=>chave!==pontos[i+1].chave))throw Error('Revisão ou conclusões oficiais do roteiro inválidas.');
 return {pontos,revisao:painel.ordemRevisao,concluidas:[...dados.paradasConcluidas],modalidade:painel.modalidade};
}
export function assinaturaSnapshotWeb(contexto,snapshot){
 return seloConsultaOperacional(JSON.stringify([assinaturaRoteiroWeb(contexto,snapshot.pontos),snapshot.modalidade]),snapshot.revisao,
  snapshot.pontos.slice(snapshot.concluidas.length+1).map(p=>p.chave));
}
// Reaproveita a janela somente se a revisão, modalidade e roteiro forem
// idênticos e o prefixo oficial tiver avançado sem saltos ou reabertura.
export function reconciliarPercursoWeb(contexto,percurso,anterior,atual,fix=null){
 if(!percurso||!anterior||anterior.revisao!==atual.revisao||anterior.modalidade!==atual.modalidade||
    assinaturaRoteiroWeb(contexto,anterior.pontos)!==assinaturaRoteiroWeb(contexto,atual.pontos))return null;
 const antes=anterior.pontos.slice(anterior.concluidas.length+1).map((p,i)=>{
  const indice=anterior.concluidas.length+1+i-percurso.inicio+1;
  return {chave:p.chave,ponto:p,indiceRota:percurso.indicesWaypoints[indice]??-1};
 });
 const pendentes=atual.pontos.slice(atual.concluidas.length+1);
 const {mesmoSufixo,inicioRestante,proxima}=reconciliarFilaDirecoes(antes,pendentes,percurso.inicioAtual);
 if(!mesmoSufixo||!pendentes.length)return null;
 const proximo=atual.concluidas.length+1;
 const offset=proximo-percurso.inicio;
 const inicioAtual=inicioRestante,limiteAtual=proxima?.indiceRota;
 if(!Number.isSafeInteger(inicioAtual)||!Number.isSafeInteger(limiteAtual)||inicioAtual<0||limiteAtual<inicioAtual)return null;
 if(fix&& !posicaoCompativelComTrecho(medirRota(percurso.geometria),inicioAtual,limiteAtual,fix.ponto,fix.precisao))return null;
 return {...percurso,inicioAtual,limiteAtual,duracaoAtual:percurso.duracoes[offset]??null,
  pendentes:pendentes.length,restantesAposJanela:Math.max(0,atual.pontos.length-1-percurso.fim)};
}
export function percursoCompativelWeb(percurso,solicitada,atual){
 return !!atual&&origemEfetivaCompativel(percurso.geometria,percurso.origemEfetiva,solicitada,atual)&&
  posicaoCompativelComTrecho(medirRota(percurso.geometria),percurso.inicioAtual,percurso.indicesWaypoints[1],atual.ponto,atual.precisao);
}
// O servidor seleciona a origem GPS autorizada;
// não envia novamente coordenadas privadas nem tenta outro provedor.
export async function calcularGatewayWeb({snapshot,contexto,uid,requisitar,signal,agora=Date.now(),retentativa=null,vigente=()=>true,aoEnviar=()=>{}}){
 if(typeof uid!=='string'||!uid||typeof requisitar!=='function'||signal?.aborted||!vigente())throw Error('Sessão ou consulta encerrada.');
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
  const escopo=JSON.stringify([uid,contexto.turmaId,contexto.viagemId,contexto.sentido]);
  const pedido=identidadeRetentativa(pedidoGateway(contexto.viagemId,snapshot.revisao,indices,'PADRAO'),retentativa?.escopo===escopo?retentativa.pedido:undefined);
  const result=await buscarDirecoes(pedido,requisitar,signal,undefined,()=>{
   if(signal?.aborted||!vigente()||!reservarEnvio(sessao,agora))return false;
   if(retentativa){retentativa.escopo=escopo;retentativa.pedido=pedido;}
   aoEnviar();return true;
  },n=>confirmarContador(sessao,n));
  if(retentativa?.pedido===pedido)retentativa.pedido=undefined;
  if(signal?.aborted||!vigente())throw Error('Consulta cancelada.');
  if(result.indicesWaypoints.length!==indices.length+1||
     result.indicesWaypoints.some((v,i)=>!Number.isSafeInteger(v)||v<0||v>=result.coordenadas.length||(i&&v<result.indicesWaypoints[i-1])))throw new ErroDirecoes('RespostaInvalida');
  const medidas=medirRota(result.coordenadas),limite=result.indicesWaypoints[1];
  const instrucoes=result.manobras.map((m,i)=>{
   const prox=result.manobras[i+1]?.indiceRota??result.coordenadas.length-1;
   return {instruction:m.instrucao,distance:Math.max(0,medidas.acumuladas[prox]-medidas.acumuladas[m.indiceRota])};
  });
  sessao.ultimoSucesso=agora;
  return {geometria:result.coordenadas,origemEfetiva:result.origemEfetiva,instrucoes,inicioAtual:0,indicesWaypoints:result.indicesWaypoints,duracoes:result.duracoes,limiteAtual:limite>0?limite:null,pendentes,destinosJanela:indices.length,inicio,fim,restantesAposJanela:pendentes-indices.length,distancia:medidas.acumuladas.at(-1),manobras:result.manobras,duracaoAtual:result.duracoes[0]??null};
 }catch(e){
  if(e instanceof ErroDirecoes){if(retentativa&&['SemGps','Revisao','Limite','Orcamento','OrcamentoGlobal','SemAcesso','Desativado','NoRoute','NoSegment','InvalidInput','TrechoLocal'].includes(e.codigo))retentativa.pedido=undefined;sessao.esperaProvedor=Math.max(sessao.esperaProvedor,agora+e.tentarAposMs);if(e.codigo==='Orcamento')sessao.orcamentoEsgotado=true;}
  throw e;
 }finally{finalizarConsulta(sessao);}
}
