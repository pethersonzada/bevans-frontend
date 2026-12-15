import {ApiError} from './bevans-api.mjs';
import {criarRenovacaoToken,definitiveCode,classifyUnauthorized,limparTokens} from '../../../../packages/auth/index.ts';
import {executarComCancelamento,metodoSeguro} from '../../../../packages/api/index.ts';

export function criarAcesso({contaAtual,sair,request}){
 let atual=null,bloqueado=null;
 const mudou=()=>new ApiError('A conta mudou. Abra o painel novamente.',401,'session');
 function invalidar(user){
  if(user)bloqueado=user;
  if(atual&&(!user||atual.owner===user)){const anterior=atual;bloqueado=anterior.owner;atual=null;limparTokens(anterior);anterior.controller.abort();}
 }
 function sessao(user){
  if(!contaAtual(user)||bloqueado===user)throw mudou();
  if(atual?.owner!==user){invalidar();atual={owner:user,controller:new AbortController(),version:0};}
  return atual;
 }
 function conferir(s){if(atual!==s||s.controller.signal.aborted||!contaAtual(s.owner))throw mudou();}
 async function encerrar(s){
  conferir(s);invalidar(s.owner);await sair(s.owner);
 }
 function tokenFailure(s,error){
  conferir(s);
  if(definitiveCode(error?.code)){
   // Invalida imediatamente; a saída Firebase é responsabilidade do adaptador.
   void encerrar(s).catch(()=>{});
   throw new ApiError('Sua sessão expirou. Entre novamente.',401,'session');
  }
  throw new ApiError('Não foi possível renovar o acesso. Confira a conexão e tente novamente.',0,'network');
 }
 const {readToken,refreshToken}=criarRenovacaoToken(conferir,tokenFailure);
 async function obterToken(user,forcar=false){
  const s=sessao(user);const original=await readToken(s);
  const token=forcar?await refreshToken(s,original):original;
  conferir(s);return token.token;
 }
 async function executarAutenticado(user,options,enviar,permitirRetry=false){
  const s=sessao(user),mutacao=!metodoSeguro(options?.method);
  const erro=kind=>s.controller.signal.aborted?mudou():new ApiError(mutacao?'Confira o servidor antes de repetir uma alteração.':'Consulta cancelada ou expirada.',0,kind);
  return executarComCancelamento(async(signal,check)=>{
   const verificar=()=>{conferir(s);check();};
   let usado=await readToken(s);verificar();
   try {const v=await enviar(usado.token,{...options,signal});verificar();return v;}
   catch(e){
    verificar();
    if(!(e instanceof ApiError)||e.status!==401||e.kind==='session')throw e;
    const unauthorized=classifyUnauthorized(e.code);
    if(s.version===usado.version&&s.token===usado.token&&['revoked','invalid'].includes(unauthorized.kind)){
     await encerrar(s);throw new ApiError('Sua sessão expirou. Entre novamente.',401,'session');
    }
    usado=await refreshToken(s,usado);verificar();
    if(!permitirRetry)throw e;
    try{const v=await enviar(usado.token,{...options,signal});verificar();return v;}
    catch(f){verificar();if(f instanceof ApiError&&f.status===401&&s.version===usado.version&&s.token===usado.token)await encerrar(s);throw f;}
   }
  },{timeoutMs:options?.timeoutMs||16000,signals:[options?.signal,s.controller.signal],erro});
 }
 function consultar(user,path,options={}){
  return executarAutenticado(user,options,(token,opt)=>request(token,path,opt),['GET','HEAD','OPTIONS'].includes((options.method||'GET').toUpperCase()));
 }
 function identidadeObservada(user){if(bloqueado!==user)bloqueado=null;}
 function restaurarTransicao(user){if(bloqueado===user)bloqueado=null;}
 return {consultar,obterToken,executarAutenticado,invalidar,identidadeObservada,restaurarTransicao};
}
