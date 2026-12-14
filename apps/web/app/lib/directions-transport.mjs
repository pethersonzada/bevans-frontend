import {apiBase} from './bevans-api.mjs';
import {executarComCancelamento,requisitarHTTP,materializarResposta} from '../../../../packages/api/index.ts';
// Gateway autorizado, preserva HTTP/Retry-After e nunca repete POST.
export async function respostaDirections(token,path,options={},fetcher=fetch){
 if(typeof token!=='string'||!token||!/^\/viagens\/[1-9][0-9]*\/directions$/.test(path)||options.method!=='POST')throw Error('Transporte Directions inválido.');
 const headers=new Headers(options.headers);headers.delete('Cache-Control');
 return executarComCancelamento(async(signal,conferir)=>{
  const response=await requisitarHTTP(fetcher,apiBase(),path,{method:'POST',headers,body:options.body,signal},token);
  const body=await response.text();conferir();return materializarResposta(response,body);
 },{timeoutMs:options.timeoutMs||15000,signals:[options.signal],erro:()=>Error('Consulta cancelada.')});
}
