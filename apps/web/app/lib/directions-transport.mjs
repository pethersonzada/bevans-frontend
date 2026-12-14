import {apiBase} from './bevans-api.mjs';

// Somente o endpoint operacional de Directions. Retorna status/headers reais,
// inclusive Retry-After; nenhum retry automático de POST e nenhum redirect de token.
export async function respostaDirections(token,path,options={},fetcher=fetch){
 if(typeof token!=='string'||!token||!/^\/viagens\/[1-9][0-9]*\/directions$/.test(path)||options.method!=='POST')throw Error('Transporte Directions inválido.');
 const controller=new AbortController(),external=options.signal;
 const abort=()=>controller.abort();
 if(external?.aborted)abort();else external?.addEventListener('abort',abort,{once:true});
 const timeout=setTimeout(abort,options.timeoutMs||15000);
 try{
  if(controller.signal.aborted)throw Error('Consulta cancelada.');
  const headers=new Headers(options.headers);
  // Cache-Control não faz parte da allowlist CORS do backend; cache:no-store já é aplicado pelo fetch.
  headers.delete('Cache-Control');headers.set('Authorization','Bearer '+token);
  const response=await fetcher(apiBase()+path,{method:'POST',headers,body:options.body,signal:controller.signal,cache:'no-store',redirect:'error'});
  const body=await response.text();
  if(controller.signal.aborted)throw Error('Consulta cancelada.');
  return new Response([204,205,304].includes(response.status)?null:body,{status:response.status,headers:response.headers});
 }finally{clearTimeout(timeout);external?.removeEventListener('abort',abort);}
}
