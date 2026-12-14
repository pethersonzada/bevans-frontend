import type {PosicaoRequest} from '../types/index.ts';
import {idSeguro} from '../types/validation.ts';
import {coordenadaValida} from '../maps/index.ts';
import {fixRoteavel,PRECISAO_PUBLICACAO_METROS,type AmostraValidada} from '../navigation/index.ts';

export const INTERVALO_PUBLICACAO_MS=5000;
export const VALIDADE_POSICAO_MS=30000;
export function idadePosicaoValida(timestamp:number,agora:number){const idade=agora-timestamp;return Number.isFinite(idade)&&idade>=-5000&&idade<VALIDADE_POSICAO_MS;}
export function caminhoPosicao(tipo:string,referencia:unknown){
 if(tipo!=='VIAGEM'&&tipo!=='EXCURSAO')throw Error('Tipo de operação inválido.');
 return '/'+(tipo==='VIAGEM'?'viagens':'execucoes-excursao')+'/'+idSeguro(referencia)+'/localizacao';
}
export function posicaoRecente(p:unknown,agora=Date.now()){
 if(!p||typeof p!=='object')return null;
 const v=p as {estado?:string;latitude?:number;longitude?:number;observadoEm?:string};
 return v.estado==='ATUALIZADA'&&coordenadaValida(v)&&idadePosicaoValida(Date.parse(v.observadoEm||''),agora)?{latitude:v.latitude,longitude:v.longitude}:null;
}
// Somente o fix físico retornado pelo motor, não quadro visual/projeção.
export function amostraFisicaPublicavel(fix:AmostraValidada|null|undefined,agora=Date.now()):fix is AmostraValidada{
 return fixRoteavel(fix,agora)&&fix.precisao>0&&fix.precisao<=PRECISAO_PUBLICACAO_METROS&&coordenadaValida(fix.ponto);
}
type Contexto={userId:string|null;viagemId:number|null;online:boolean;active:boolean;mounted:boolean};
export type PontoPublicacao={latitude:number;longitude:number;precisao?:number;observadoEm?:string;velocidade?:number};
export type PublicarPosicao=(id:number,latitude:number,longitude:number,signal?:AbortSignal,amostra?:{precisao:number;observadoEm:string;velocidade?:number})=>Promise<unknown>;
export function criarAmostraPosicao(p:PontoPublicacao,amostraId:string):PosicaoRequest{
 if(!coordenadaValida(p)||typeof p.precisao!=='number'||!Number.isFinite(p.precisao)||p.precisao<0||
   typeof p.observadoEm!=='string'||!Number.isFinite(Date.parse(p.observadoEm))||!amostraId||amostraId.length>80)throw Error('Amostra GPS inválida.');
 return {amostraId,latitude:p.latitude,longitude:p.longitude,precisao:p.precisao,observadoEm:p.observadoEm,
 ...(typeof p.velocidade==='number'&&Number.isFinite(p.velocidade)&&p.velocidade>=0&&p.velocidade<=100?{velocidade:p.velocidade}:{})};
}
// Sem fila offline; reserva por viagem, nunca envia fix repetido ou atrasado.
export function createPositionSender(ownerId:string,context:()=>Contexto,publicar:PublicarPosicao,agora=()=>Date.now()){
 let current:AbortController|null=null,lastAttempt=0,lastViagem:number|null=null,lastFix=-Infinity;
 let generation=0;
 return {
  async send(point:PontoPublicacao):Promise<boolean>{
   const snapshot=context();
   if(!snapshot.mounted||!snapshot.online||!snapshot.active||!snapshot.viagemId||snapshot.userId!==ownerId||current||!coordenadaValida(point))return false;
   const now=agora(),instante=point.observadoEm===undefined?null:Date.parse(point.observadoEm);
   if(instante!==null&&(!idadePosicaoValida(instante,now)||!Number.isFinite(point.precisao)||point.precisao!<0||point.precisao!>PRECISAO_PUBLICACAO_METROS))return false;
   if(lastViagem===snapshot.viagemId){
    if(now>=lastAttempt&&now-lastAttempt<INTERVALO_PUBLICACAO_MS)return false;
    if(instante!==null&&instante<=lastFix&&lastFix<=now+1000)return false;
   }else lastFix=-Infinity;
   lastAttempt=now;lastViagem=snapshot.viagemId;if(instante!==null)lastFix=instante;
   const controller=new AbortController(),geracao=generation;current=controller;
   try{
    await publicar(snapshot.viagemId,point.latitude,point.longitude,controller.signal,point.precisao!=null&&point.observadoEm?{precisao:point.precisao,observadoEm:point.observadoEm,velocidade:point.velocidade}:undefined);
    const latest=context();
    return generation===geracao&&!controller.signal.aborted&&latest.mounted&&latest.online&&latest.active&&latest.userId===ownerId&&latest.viagemId===snapshot.viagemId;
   }finally{if(current===controller){lastAttempt=agora();current=null;}}
  },
  cancel(){generation++;current?.abort();current=null;lastAttempt=agora();}
 };
}
