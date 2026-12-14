import type {Pagina,EstadoExcursao,EstadoOperacional,RegistroOperacional} from '../../types/index.ts';
import {idSeguro,paginaValida,inteiroNaoNegativo,registroBaseValido,estadoOperacionalValido} from '../../types/validation.ts';
export type InscricaoVinculada={inscricaoId:number;excursaoId:number;titulo:string;destinoNome:string;partidaEm:string;retornoEm:string|null;estadoExcursao:EstadoExcursao;estadoInscricao:'SOLICITADA'|'CONFIRMADA'|'CANCELADA'|'EXPIRADA'};
type Request=<T>(path:string,options?:RequestInit)=>Promise<T|null>;
function validar(r:InscricaoVinculada|null):InscricaoVinculada{
 if(!r||idSeguro(r.inscricaoId)!==r.inscricaoId||idSeguro(r.excursaoId)!==r.excursaoId||typeof r.titulo!=='string'||typeof r.destinoNome!=='string'||typeof r.partidaEm!=='string'||!Number.isFinite(Date.parse(r.partidaEm))||(r.retornoEm!==null&&(typeof r.retornoEm!=='string'||!Number.isFinite(Date.parse(r.retornoEm))))||!['RASCUNHO','PUBLICADA','CANCELADA','CONCLUIDA'].includes(r.estadoExcursao)||!['SOLICITADA','CONFIRMADA','CANCELADA','EXPIRADA'].includes(r.estadoInscricao))throw Error('Inscrição vinculada inválida.');
 return r;
}
export function criarExcursoesPassageiro(request:Request){
 return {
 async listar(pagina:number,signal?:AbortSignal){
  if(!inteiroNaoNegativo(pagina))throw Error('Página inválida.');
  const r=paginaValida(await request<Pagina<InscricaoVinculada>>('/passageiro/excursoes?pagina='+pagina+'&tamanho=20',{signal}));
  if(r.pagina!==pagina||r.itens.length>20)throw Error('Página inesperada.');
  const itens=r.itens.map(validar);
  if(new Set(itens.map(i=>i.inscricaoId)).size!==itens.length)throw Error('Inscrições duplicadas.');
  return {...r,itens};
 },
 async consultar(id:number,signal?:AbortSignal){const r=validar(await request<InscricaoVinculada>('/passageiro/excursoes/'+idSeguro(id),{signal}));if(r.inscricaoId!==id)throw Error('Inscrição inesperada.');return r;},
 async vincular(credencial:string,signal?:AbortSignal){const token=credencial.trim();if(!token||token.length>512||/\s/.test(token))throw Error('Credencial inválida.');await request('/passageiro/excursoes/vincular',{method:'POST',headers:{'X-Inscricao':token},signal});}
 };
}

export type ExecucaoIndividual={execucaoId:number;sentido:'IDA'|'VOLTA';estado:'EM_ANDAMENTO'|'FINALIZADA'|'CANCELADA';iniciadaEm:string;finalizadaEm:string|null};
export type EventoIndividual={id:number;anterior:EstadoOperacional|null;novo:EstadoOperacional;criadoEm:string;versaoRegistro:number;correcao:boolean};
const dataValida=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
function registroIndividual(r:RegistroOperacional|null,inscricaoId:number):RegistroOperacional{
 if(!registroBaseValido(r)||r.inscricaoId!==idSeguro(inscricaoId))throw Error('Registro individual inválido.');
 return r;
}
export function destinosIndividuais(estado:EstadoOperacional):EstadoOperacional[]{
 return estado==='AGUARDANDO'?['EMBARCADO','NAO_EMBARCOU']:estado==='EMBARCADO'?['DESEMBARCADO']:[];
}
export function criarOperacaoExcursaoPassageiro(request:Request,inscricaoId:number){
 const id=idSeguro(inscricaoId),base=(execucaoId:number)=>'/operacoes/EXCURSAO/'+idSeguro(execucaoId)+'/minha';
 return {
  async listar(signal?:AbortSignal){
   const r=await request<ExecucaoIndividual[]>('/operacoes/EXCURSAO/inscricao/'+id+'/minhas',{signal});
   if(!Array.isArray(r)||r.length>2||r.some(x=>!x||idSeguro(x.execucaoId)!==x.execucaoId||!['IDA','VOLTA'].includes(x.sentido)||!['EM_ANDAMENTO','FINALIZADA','CANCELADA'].includes(x.estado)||!dataValida(x.iniciadaEm)||(x.finalizadaEm!==null&&!dataValida(x.finalizadaEm)))||new Set(r.map(x=>x.execucaoId)).size!==r.length||new Set(r.map(x=>x.sentido)).size!==r.length)throw Error('Execuções individuais inválidas.');
   return r.map(x=>({execucaoId:x.execucaoId,sentido:x.sentido,estado:x.estado,iniciadaEm:x.iniciadaEm,finalizadaEm:x.finalizadaEm}));
  },
  async consultar(execucaoId:number,signal?:AbortSignal){return registroIndividual(await request<RegistroOperacional>(base(execucaoId),{signal}),id);},
  async historico(execucaoId:number,signal?:AbortSignal){
   const r=await request<EventoIndividual[]>(base(execucaoId)+'/historico',{signal});
   if(!Array.isArray(r)||r.some(x=>!x||idSeguro(x.id)!==x.id||(x.anterior!==null&&!estadoOperacionalValido(x.anterior))||!estadoOperacionalValido(x.novo)||!dataValida(x.criadoEm)||!inteiroNaoNegativo(x.versaoRegistro)||typeof x.correcao!=='boolean')||new Set(r.map(x=>x.id)).size!==r.length)throw Error('Histórico individual inválido.');
   return r.map(x=>({id:x.id,anterior:x.anterior,novo:x.novo,criadoEm:x.criadoEm,versaoRegistro:x.versaoRegistro,correcao:x.correcao}));
  },
  async alterar(execucaoId:number,registro:RegistroOperacional,estado:EstadoOperacional,signal?:AbortSignal){
   registroIndividual(registro,id);
   if(!destinosIndividuais(registro.estado).includes(estado))throw Error('Transição individual inválida.');
   const r=registroIndividual(await request<RegistroOperacional>(base(execucaoId)+'/estado',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({estado,versao:registro.versao,correcao:false}),signal}),id);
   if(r.id!==registro.id||r.estado!==estado||r.versao<=registro.versao)throw Error('Alteração não confirmada. Consulte o estado oficial.');
   return r;
  }
 };
}
