// Transporte independente de Firebase, Expo, React e armazenamento.
export type CausaCancelamento='timeout'|'aborted';
export type Fetcher=(url:string,options:RequestInit)=>Promise<Response>;
export function urlApi(base:string,path:string):string{
 if(typeof path!=='string'||!path.startsWith('/')||path.startsWith('//')||/[\\\u0000-\u001f\u007f#]/.test(path))throw Error('Caminho inválido.');
 const pathname=path.split('?')[0];
 // Impede traversal e separadores codificados, inclusive dupla codificação.
 if(/%(?:25|2e|2f|5c|00|0a|0d)/i.test(pathname)||pathname.split('/').some(p=>p==='.'||p==='..'))throw Error('Caminho inválido.');
 const url=new URL(base);
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('URL da API inválida.');
 return base.replace(/\/+$/,'')+path;
}
export function rotaPermitida(path:string):string{urlApi('https://api.invalid',path);return path;}
export function cabecalhosAutorizados(initial:HeadersInit|undefined,token:string){
 if(typeof token!=='string'||!token||/[\r\n]/.test(token))throw Error('Credencial inválida.');
 const headers=new Headers(initial);headers.set('Authorization','Bearer '+token);return headers;
}
export function metodoSeguro(method?:string){return ['GET','HEAD','OPTIONS'].includes((method||'GET').toUpperCase());}
export function requisitarHTTP(fetcher:Fetcher,base:string,path:string,options:RequestInit,token:string){
 const url=urlApi(base,path),headers=cabecalhosAutorizados(options.headers,token);
 // Nunca seguir redirecionamentos com credenciais ou repetir automaticamente mutações.
 return fetcher(url,{...options,headers,cache:'no-store',redirect:'error'});
}
export function materializarResposta(response:Response,body:string){
 return new Response([204,205,304].includes(response.status)?null:body,{status:response.status,statusText:response.statusText,headers:response.headers});
}
export type ErroHTTP={message:string;code?:string;status:number};
export function interpretarErroHTTP(status:number,text:string,fallback?:string):ErroHTTP{
 let message=fallback||`Não foi possível concluir a operação (HTTP ${status}).`,code:string|undefined;
 try{
  const body=JSON.parse(text);
  const detail=body?.erro||body?.message||body?.mensagem||body?.detail,codigo=body?.codigo||body?.code;
  if(typeof detail==='string'&&detail.trim())message=detail;
  if(typeof codigo==='string'&&codigo.trim())code=codigo.trim();
 }catch{
  // Preserva mensagens textuais curtas do backend, nunca páginas HTML ou credenciais.
  const detail=text.trim();
  if(detail&&detail.length<=500&&!/[<>\u0000-\u001f]/.test(detail)&&!/(?:bearer\s|eyJ[A-Za-z0-9_-]+\.|(?:token|password|senha|authorization|secret)\s*[:=])/i.test(detail))message=detail;
 }
 return {message,code,status};
}
export function executarComCancelamento<T>(
 executar:(signal:AbortSignal,conferir:()=>void)=>Promise<T>,
 options:{timeoutMs:number;signals?:readonly (AbortSignal|null|undefined)[];erro:(causa:CausaCancelamento)=>Error}
):Promise<T>{
 const controller=new AbortController();
 const signals=(options.signals??[]).filter((s):s is AbortSignal=>!!s);
 let causa:CausaCancelamento|null=null;
 let rejeitar!:(e:Error)=>void;
 const cancelado=new Promise<never>((_,reject)=>{rejeitar=reject;});
 const cancelar=(motivo:CausaCancelamento)=>{
  if(causa!==null)return;
  causa=motivo;controller.abort();rejeitar(options.erro(motivo));
 };
 const abort=()=>cancelar('aborted');
 const conferir=()=>{if(causa!==null)throw options.erro(causa);};
 for(const signal of signals)signal.addEventListener('abort',abort,{once:true});
 if(signals.some(s=>s.aborted))abort();
 const prazo=Number.isFinite(options.timeoutMs)&&options.timeoutMs>0?options.timeoutMs:20000;
 const timer=setTimeout(()=>cancelar('timeout'),prazo);
 const tarefa=Promise.resolve().then(()=>{conferir();return executar(controller.signal,conferir);}).then(v=>{conferir();return v;});
 return Promise.race([tarefa,cancelado]).finally(()=>{clearTimeout(timer);for(const signal of signals)signal.removeEventListener('abort',abort);});
}
