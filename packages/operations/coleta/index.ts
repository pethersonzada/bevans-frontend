import {idSeguro} from '../../types/validation.ts';
import type {Request} from '../rotas/index.ts';
export type ParadaPrivada={id:number|null;nome:string;latitude:number;longitude:number;horario:string|null;ordem?:number};
export type ColetaPrivada={turmaId:number;sentido:string;modo:'PORTA_A_PORTA'|'PARADAS_DEFINIDAS';versao:number;paradas:ParadaPrivada[];escolhidaId:number|null;sugestao:{parada:ParadaPrivada;distanciaMetros:number;metodo:string}|null;viagemId:number|null};

import {coordenadaValida} from '../../maps/index.ts';
const id=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
export function normalizarColeta(modo:ColetaPrivada['modo'],versao:number,paradas:ParadaPrivada[]=[] ){
 if(!Number.isSafeInteger(versao)||versao<0)throw Error('Versão de coleta inválida.');
 if(!['PORTA_A_PORTA','PARADAS_DEFINIDAS'].includes(modo))throw Error('Modo de coleta inválido.');
 if(modo==='PORTA_A_PORTA')return {modo,versao,paradas:[]};
 if(!Array.isArray(paradas)||paradas.length<1||paradas.length>50)throw Error('A coleta exige entre 1 e 50 paradas.');
 const usados=new Set();
 return {modo,versao,paradas:paradas.map(p=>{
  if(!p||typeof p.nome!=='string'||!p.nome.trim()||p.nome.trim().length>120||!coordenadaValida(p))throw Error('Parada sem nome ou coordenadas confirmadas.');
  if(p.id!=null&&(!id(p.id)||usados.has(p.id)))throw Error('Identificador de parada inválido ou repetido.');
  if(p.id!=null)usados.add(p.id);
  if(p.horario!=null&&p.horario!==''&&!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(p.horario))throw Error('Horário da parada inválido.');
  return {...(p.id==null?{}:{id:p.id}),nome:p.nome.trim(),latitude:p.latitude,longitude:p.longitude,horario:p.horario||null,pontoConfirmado:true};
 })};
}
export function validarEscolha(config:Pick<ColetaPrivada,'modo'|'versao'|'paradas'>,paradaId:number){
 if(config?.modo!=='PARADAS_DEFINIDAS'||!Number.isSafeInteger(config.versao)||config.versao<0)throw Error('Configuração inválida para seleção.');
 if(!id(paradaId)||!Array.isArray(config.paradas)||!config.paradas.some(p=>p.id===paradaId))throw Error('Selecione uma parada disponível nesta turma.');
 return {paradaId,versao:config.versao};
}

function prefixo(id:string|number,sentido:string){if(!['IDA','VOLTA'].includes(sentido))throw Error('Sentido inválido.');return `/turmas/${idSeguro(id)}/coleta/${sentido}`;}
function parseColeta(raw:unknown,id:string|number,sentido:string):ColetaPrivada{
 const r=raw as ColetaPrivada;
 if(!r||r.turmaId!==Number(id)||r.sentido!==sentido||!['PORTA_A_PORTA','PARADAS_DEFINIDAS'].includes(r.modo)||!Array.isArray(r.paradas)||!Number.isSafeInteger(r.versao)||r.versao<0)throw Error('Configuração privada inválida.');
 normalizarColeta(r.modo,r.versao,r.paradas);
 if(r.modo==='PORTA_A_PORTA'&&r.paradas.length)throw Error('Configuração privada inconsistente.');
 if(r.paradas.some(p=>p.id==null))throw Error('Parada salva sem identificador.');
 if(r.escolhidaId!=null&&!r.paradas.some(p=>p.id===r.escolhidaId))throw Error('Escolha de parada inconsistente.');
 return r;
}
function versaoValida(v:number){if(!Number.isSafeInteger(v)||v<0)throw Error('Versão de coleta inválida.');return v;}
const json=(body:unknown):RequestInit=>({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
export function criarServicosColeta(request:Request){
 async function consultarColetaPrivada(id:string|number,sentido:string,enderecoId:string|number='',signal?:AbortSignal){
  return parseColeta(await request(`${prefixo(id,sentido)}${enderecoId?`?enderecoId=${idSeguro(enderecoId)}`:''}`,{signal}),id,sentido);
 }
 async function salvarColetaPrivada(id:string|number,sentido:string,versao:number,modo:ColetaPrivada['modo'],paradas:ParadaPrivada[]){
  const payload=normalizarColeta(modo,versao,paradas),r=parseColeta(await request(prefixo(id,sentido),json(payload)),id,sentido);
  if(r.modo!==modo||r.versao<=versao||r.paradas.length!==payload.paradas.length||payload.paradas.some((p,i)=>{const q=r.paradas[i];return (p.id!=null&&p.id!==q.id)||p.nome!==q.nome||Math.abs(p.latitude-q.latitude)>1e-7||Math.abs(p.longitude-q.longitude)>1e-7;}))throw Error('A configuração não foi confirmada.');
  return r;
 }
 async function escolherParadaPrivada(id:string|number,sentido:string,versao:number,paradaId:number){
  return request(`${prefixo(id,sentido)}/minha-parada`,json({versao:versaoValida(versao),paradaId:idSeguro(paradaId)}));
 }
 async function removerEscolhaPrivada(id:string|number,sentido:string,versao:number){
  return request(`${prefixo(id,sentido)}/minha-parada?versao=${versaoValida(versao)}`,{method:'DELETE'});
 }
 async function planejarColetaPrivada(id:string|number,sentido:string,otimizar:boolean){
  const r=await request(`${prefixo(id,sentido)}/planejamento?otimizar=${otimizar}`,{method:'POST'});
  if(!Array.isArray(r)||r.some(x=>!coordenadaValida(x)))throw Error('O planejamento não retornou pontos válidos.');
  return r;
 }
 return {consultarColetaPrivada,salvarColetaPrivada,escolherParadaPrivada,removerEscolhaPrivada,planejarColetaPrivada};
}
