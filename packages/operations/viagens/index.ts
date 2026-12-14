import type {EstadoViagem} from '../../types/index.ts';
import {estadoViagemValido,idSeguro} from '../../types/validation.ts';
type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
type Finish=(viagemId:number)=>void|Promise<void>;
export function finalizadaEsperada(estado:EstadoViagem,viagemId:number){
 return estado.status==='INATIVA'&&estado.estado==='FINALIZADA'&&estado.ultimaViagemId===viagemId;
}
export function criarViagens(request:Request,write:Request=request,onFinish:Finish=()=>{}){
 const pendentes=new Set<number>();
 async function consultarEstadoViagem(turmaId:number):Promise<EstadoViagem>{
  idSeguro(turmaId);const r=await request('/rota/status-atual?turmaId='+turmaId);
  if(!estadoViagemValido(r))throw Error('Não foi possível confirmar o estado da viagem.');
  return r;
 }
 async function encerrarViagemConferida(turmaId:number,viagemEsperada:number,concluirIdaPrivada=false):Promise<void>{
  idSeguro(turmaId);idSeguro(viagemEsperada);
  if(pendentes.has(turmaId))throw Error('Já há um encerramento em andamento.');
  pendentes.add(turmaId);
  try{
   const atual=await consultarEstadoViagem(turmaId);
   if(finalizadaEsperada(atual,viagemEsperada)){await onFinish(viagemEsperada);return;}
   if(atual.status!=='ATIVA'||atual.viagemId!==viagemEsperada)throw Error('Outra viagem foi iniciada nesta turma. Abra a execução atual antes de encerrar.');
   const path=concluirIdaPrivada&&atual.modalidade==='PRIVADA'&&atual.sentido==='IDA'
     ? '/operacoes/VIAGEM/'+viagemEsperada+'/concluir-ida'
     : '/rota/encerrar?turmaId='+turmaId+'&viagemId='+viagemEsperada;
   let falha:unknown;
   try{await write(path,{method:'POST'});}catch(e){falha=e;}
   let confirmada:EstadoViagem;
   try{confirmada=await consultarEstadoViagem(turmaId);}catch{throw Error('O encerramento não foi confirmado. Atualize o estado antes de tentar novamente.');}
   if(finalizadaEsperada(confirmada,viagemEsperada)){await onFinish(viagemEsperada);return;}
   if(falha)throw falha;
   throw Error('O servidor ainda informa uma viagem ativa. Atualize antes de tentar encerrar novamente.');
  }finally{pendentes.delete(turmaId);}
 }
 return {consultarEstadoViagem,encerrarViagemConferida};
}
