import type {Pagina,EstadoExcursao} from '../../types/index.ts';
import {idSeguro,paginaValida,inteiroNaoNegativo} from '../../types/validation.ts';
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
 async vincular(credencial:string){const token=credencial.trim();if(!token||token.length>512||/\s/.test(token))throw Error('Credencial inválida.');await request('/passageiro/excursoes/vincular',{method:'POST',headers:{'X-Inscricao':token}});}
 };
}
