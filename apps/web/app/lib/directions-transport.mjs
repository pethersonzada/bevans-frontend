import {apiBase,ApiError} from './bevans-api.mjs';
import {executarComCancelamento,requisitarHTTP,materializarResposta,interpretarErroHTTP} from '../../../../packages/api/index.ts';
// Gateway autorizado, preserva HTTP/Retry-After e nunca repete POST.
export async function respostaDirections(token,path,options={},fetcher=fetch){
 if(typeof token!=='string'||!token||!/^\/(?:viagens\/[1-9][0-9]*|excursoes\/[1-9][0-9]*\/execucoes\/[1-9][0-9]*)\/directions$/.test(path)||options.method!=='POST')throw Error('Transporte Directions inválido.');
 const headers=new Headers(options.headers);headers.delete('Cache-Control');
 return executarComCancelamento(async(signal,conferir)=>{
  const response=await requisitarHTTP(fetcher,apiBase(),path,{method:'POST',headers,body:options.body,signal},token);
  const body=await response.text();conferir();return materializarResposta(response,body);
 },{timeoutMs:options.timeoutMs||15000,signals:[options.signal],erro:()=>Error('Consulta cancelada.')});
}

class Directions401 extends ApiError{
 constructor(response,code){super('A autenticação da consulta Directions mudou.',401);this.response=response;this.code=code;}
}
// Entrega o status original ao gateway após renovar, sem repetir o POST.
// Uma sessão invalidada ou cancelada lança erro e nunca entrega a resposta antiga.
export async function consultarDirectionsAutenticado(acesso,user,path,options={},fetcher=fetch){
 try{
  return await acesso.executarAutenticado(user,{...options,method:'POST'},async(token,opt)=>{
   const response=await respostaDirections(token,path,opt,fetcher);
   if(response.status===401){
    const {code}=interpretarErroHTTP(401,await response.clone().text());
    throw new Directions401(response,code);
   }
   return response;
  },false);
 }catch(e){if(e instanceof Directions401&&!options.signal?.aborted)return e.response;throw e;}
}
