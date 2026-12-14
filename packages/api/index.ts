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
export async function requisitarHTTP(fetcher:Fetcher,base:string,path:string,options:RequestInit,token:string){
 const url=urlApi(base,path),headers=cabecalhosAutorizados(options.headers,token);
 // Nunca seguir redirecionamentos com credenciais ou repetir automaticamente mutações.
 const response=await fetcher(url,{...options,headers,cache:'no-store',credentials:'omit',redirect:'error'});
 // Defesa adicional caso um adaptador devolva uma resposta já redirecionada.
 if(response.redirected||[301,302,303,307,308].includes(response.status)||(response.url&&new URL(response.url).href!==new URL(url).href))throw Error('Redirecionamento HTTP recusado.');
 return response;
}
export function materializarResposta(response:Response,body:string){
 return new Response([204,205,304].includes(response.status)?null:body,{status:response.status,statusText:response.statusText,headers:response.headers});
}
export type ErroHTTP={message:string;code?:string;status:number};
// Mensagens do servidor são dados não confiáveis, inclusive JSON.
function mensagemSegura(value:unknown):string|undefined{
 if(typeof value!=='string')return;
 const s=value.trim();
 if(!s||s.length>500||/[<>\u0000-\u001f\u007f]/.test(s))return;
 if(/(?:bearer\s|eyJ[A-Za-z0-9_-]+\.|(?:token|password|senha|authorization|secret|firebaseUid|email|e-mail|telefone|cpf|endereco|endereço|latitude|longitude|cookie|api[_-]?key)\s*[:=]|https?:\/\/|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b(?:\d[ ()-]*){10,}\b|[A-Za-z0-9_-]{32,})/i.test(s))return;
 return s;
}
function codigoSeguro(value:unknown):string|undefined{
 if(typeof value!=='string')return;
 const code=value.trim();
 // Códigos são símbolos de protocolo, nunca mensagens livres ou tokens.
 if(/^(?:[A-Z][A-Z0-9_]{1,47}|auth\/[a-z][a-z-]{1,47})$/.test(code)&&!/[A-Z0-9]{24,}/.test(code))return code;
}
export function interpretarErroHTTP(status:number,text:string,fallback?:string):ErroHTTP{
 let message=fallback||`Não foi possível concluir a operação (HTTP ${status}).`,code:string|undefined;
 try{
  const body=JSON.parse(text);
  const detail=body?.erro||body?.message||body?.mensagem||body?.detail;
  message=mensagemSegura(detail)??message;
  code=codigoSeguro(body?.codigo||body?.code);
 }catch{message=mensagemSegura(text)??message;}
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

/** Local mutation accounting. An uncertain result is not proof of a quiescent server. */
export function criarBarreiraOperacional(){
 let pending=0,uncertain=false,held:object|null=null;
 return {
  snapshot:()=>({pending,uncertain,locked:held!==null}),
  begin(allowLocked=false){
   if(held!==null&&!allowLocked)throw Error('Instalação pendente; alterações bloqueadas.');
   pending++;let ended=false;
   return (confirmed:boolean)=>{if(ended)return;ended=true;pending--;if(!confirmed)uncertain=true;};
  },
  // Freeze local writes before asking the server; uncertainty is cleared only after the server confirms a lease.
  prepareMaintenance(){
   if(pending!==0||held!==null)return null;
   const token={};held=token;
   return {acknowledge(leaseConfirmed:boolean){if(held!==token||!leaseConfirmed||pending!==0)return false;uncertain=false;return true;},release(){if(held===token)held=null;}};
  },
  // A caller must first hold an authoritative, exclusive server maintenance lease.
  hold(leaseConfirmed:boolean){
   if(leaseConfirmed!==true||pending!==0||uncertain||held!==null)return null;
   const token={};held=token;
   return ()=>{if(held===token)held=null;};
  },
 };
}

export function rotaReservaAtualizacao(path:string){return /^\/atualizacoes\/reserva(?:\/[0-9a-fA-F-]{36}(?:\/confirmar)?)?$/.test(path);}
export function encerramentoSeguro(method:string,path:string){
 const p=path.split('?')[0];
 return method==='POST'&&(p==='/rota/encerrar'||/^\/operacoes\/VIAGEM\/\d+\/(?:concluir-ida|concluir-ida-coletiva|minha\/cancelar-presenca)$/.test(p))||
 method==='PUT'&&(/^\/viagens\/\d+\/cancelamento$/.test(p)||/^\/excursoes\/\d+\/(?:cancelamento|execucoes\/\d+\/finalizacao)$/.test(p)||/^\/operacoes\/(?:VIAGEM|EXCURSAO)\/\d+\/(?:passageiros\/\d+\/estado|minha\/estado|paradas\/conclusao)$/.test(p))||
 method==='DELETE'&&/^\/operacoes\/VIAGEM\/\d+\/minha\/alteracao\/\d+$/.test(p);
}
