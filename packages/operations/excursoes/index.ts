import {idSeguro as recursoId,paginaValida} from '../../types/validation.ts';
import type {Pagina} from '../../types/index.ts';
import type {DadosExcursao,Excursao,ExecucaoExcursao,ParadaExcursao,InscritoExcursao} from './types.ts';
import {validarDatasExcursao,validarValidadeConvite} from './formulario.ts';
import {validarPontosPlanejamento} from './mapa.ts';
import {mesmaColetaExcursao,mesmaExcursaoSalva,normalizarParadasExcursao,validarColetaExcursao,validarDadosExcursao} from './validacao.ts';
export type {DadosExcursao,Excursao,ExecucaoExcursao,ParadaExcursao,InscritoExcursao} from './types.ts';
export {impedimentoInicioExcursao} from './validacao.ts';
export {validarPontosPlanejamento} from './mapa.ts';
type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
function paginaExcursao(pagina:number,tamanho:number){
 if(!Number.isSafeInteger(pagina)||pagina<0||!Number.isSafeInteger(tamanho)||tamanho<1||tamanho>50)throw new Error('Página inválida.');
 return `pagina=${pagina}&tamanho=${tamanho}`;
}
function validarSentido(sentido:string){if(!['IDA','VOLTA'].includes(sentido))throw new Error('Sentido inválido.');}
export function caminhoPlanejamentoExcursao(id:number,sentido:'IDA'|'VOLTA',otimizar:boolean){
 validarSentido(sentido);
 if(typeof otimizar!=='boolean')throw new Error('Planejamento inválido.');
 return `/excursoes/${recursoId(id)}/planejamento?sentido=${sentido}&otimizar=${otimizar}`;
}
function excursao(r:Excursao|null):Excursao {
    if(!r || !Number.isSafeInteger(r.id) || r.id<=0 || typeof r.titulo!=='string' || !Number.isInteger(r.versao) || !Array.isArray(r.paradas))throw new Error('Resposta de excursão inválida.');return r;
}

export function validarExecucaoExcursao(r:ExecucaoExcursao|null,excursaoId:number,sentido?:'IDA'|'VOLTA') {
    if(!r||!Number.isSafeInteger(r.id)||r.id<=0||r.excursaoId!==excursaoId||!['IDA','VOLTA'].includes(r.sentido)||(sentido&&r.sentido!==sentido)||!['EM_ANDAMENTO','FINALIZADA','CANCELADA'].includes(r.estado))throw new Error('O servidor não confirmou a execução desta excursão e sentido.');
    const pontos=validarPontosPlanejamento(r.pontos);
    if(!pontos.length)throw new Error('A execução não possui um roteiro válido. Atualize antes de continuar.');
    return {...r,pontos:r.pontos.map((p,i)=>({...pontos[i],participantes:p.participantes}))};
}

export function criarExcursoes(request:Request){
 const apiRequest=<T>(path:string,options?:RequestInit)=>request(path,options) as Promise<T|null>;
async function listarExcursoes(pagina:number,signal?:AbortSignal,tamanho=20) {
    const r=paginaValida(await apiRequest<Pagina<Excursao>>(`/excursoes?${paginaExcursao(pagina,tamanho)}`,{signal}));r.itens.forEach(excursao);return r;
}
async function buscarExcursao(id:string,signal?:AbortSignal) {
    const r=excursao(await apiRequest<Excursao>(`/excursoes/${recursoId(id)}`,{signal}));if(r.id!==Number(id))throw new Error('Excursão divergente.');return r;
}
async function salvarExcursao(id:number|null,dados:DadosExcursao) {
    if(id!==null)recursoId(id);
    validarDadosExcursao(dados);
    validarDatasExcursao(dados.partidaEm,dados.retornoEm,dados.capacidade);
    const r=excursao(await apiRequest<Excursao>(id?`/excursoes/${recursoId(id)}`:'/excursoes',{method:id?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(dados)}));
    if(id&&r.id!==id)throw new Error('O servidor retornou outra excursão.');return r;
}
async function acaoExcursao(id:number,acao:'publicacao'|'cancelamento',versao:number) {
    if(!['publicacao','cancelamento'].includes(acao))throw new Error('Ação de excursão inválida.');
    const r=excursao(await apiRequest<Excursao>(`/excursoes/${recursoId(id)}/${acao}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({versao})}));
    if(r.id!==id||r.estado!==(acao==='publicacao'?'PUBLICADA':'CANCELADA'))throw new Error('O servidor não confirmou a alteração de estado da excursão. Atualize os dados.');return r;
}
async function salvarColetaExcursao(id:number,modo:Excursao['modoColeta'],versao:number,paradas:ParadaExcursao[]) {
    validarColetaExcursao(modo,paradas);
    const r=excursao(await apiRequest<Excursao>(`/excursoes/${recursoId(id)}/coleta`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({modo,versao,paradas:normalizarParadasExcursao(paradas).map(p=>({...p,pontoConfirmado:true}))})}));
    if(r.id!==id||r.modoColeta!==modo||!mesmaColetaExcursao(paradas,r.paradas))throw new Error('O servidor não confirmou o modo, a ordem e os dados das paradas. Atualize antes de repetir o salvamento.');return r;
}
async function confirmarPersistenciaExcursao(id:number,esperada:Excursao) {
    const atual=await buscarExcursao(String(id));
    if(!mesmaExcursaoSalva(esperada,atual))throw new Error('A nova consulta não corresponde ao planejamento enviado. Atualize a viagem antes de continuar.');return atual;
}
async function listarExecucoes(id:number,signal?:AbortSignal) {
    const r=await apiRequest<ExecucaoExcursao[]>(`/excursoes/${recursoId(id)}/execucoes`,{signal});if(!Array.isArray(r))throw new Error('Execuções indisponíveis.');return r.map(x=>validarExecucaoExcursao(x,id));
}
async function buscarExecucaoExcursao(excursaoId:number,execucaoId:number,signal?:AbortSignal) {
    const r=(await listarExecucoes(excursaoId,signal)).find(x=>x.id===execucaoId);
    if(!r)throw new Error('A execução não foi encontrada nesta excursão. Atualize antes de continuar.');return r;
}
async function iniciarExcursao(id:number,sentido:'IDA'|'VOLTA') {
    validarSentido(sentido);
    const r=await apiRequest<ExecucaoExcursao>(`/excursoes/${recursoId(id)}/execucoes?sentido=${sentido}&otimizar=false`,{method:'POST'});
    const execucao=validarExecucaoExcursao(r,id,sentido);
    if(execucao.estado!=='EM_ANDAMENTO')throw new Error('O servidor não confirmou o início. Consulte as execuções antes de repetir.');return execucao;
}
async function finalizarExcursao(id:number,execucao:number) {
    const r=validarExecucaoExcursao(await apiRequest<ExecucaoExcursao>(`/excursoes/${recursoId(id)}/execucoes/${recursoId(execucao)}/finalizacao`,{method:'PUT'}),id);
    if(r.id!==execucao||r.estado!=='FINALIZADA')throw new Error('O servidor não confirmou a finalização. Atualize antes de repetir.');
    return r;
}
async function criarConviteExcursao(id:number,expiraEm:string,partidaEm?:string) {
    validarValidadeConvite(expiraEm,partidaEm||expiraEm);
    const r=await apiRequest<{convite:{id:number};token:string}>(`/excursoes/${recursoId(id)}/convites`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiraEm})});
    if(!r || !Number.isSafeInteger(r.convite?.id) || r.convite.id<=0 || typeof r.token!=='string' || !r.token.trim() || /\s/.test(r.token))throw new Error('Convite não confirmado. Confira a lista antes de emitir outro.');return {id:r.convite.id,token:r.token};
}
async function participantesExcursao(id:number,pagina:number,signal?:AbortSignal,tamanho=20){return paginaValida(await apiRequest<Pagina<InscritoExcursao>>(`/excursoes/${recursoId(id)}/inscricoes?${paginaExcursao(pagina,tamanho)}`,{signal}));}
async function confirmarParticipante(id:number,inscricaoId:number){return apiRequest(`/excursoes/${recursoId(id)}/inscricoes/${recursoId(inscricaoId)}/confirmacao`,{method:'PUT'});}
async function convitesExcursao(id:number,signal?:AbortSignal){
    const r=await apiRequest<{id:number;expiraEm:string;revogadoEm:string|null}[]>(`/excursoes/${recursoId(id)}/convites`,{signal});
    if(!Array.isArray(r)||r.some(c=>!c||!Number.isSafeInteger(c.id)||c.id<=0||typeof c.expiraEm!=='string'||!Number.isFinite(Date.parse(c.expiraEm))||(c.revogadoEm!=null&&(typeof c.revogadoEm!=='string'||!Number.isFinite(Date.parse(c.revogadoEm))))))throw new Error('Convites indisponíveis.');
    return r.map(c=>({id:c.id,expiraEm:c.expiraEm,revogadoEm:c.revogadoEm??null}));
}
async function revogarConviteExcursao(id:number,conviteId:number){return apiRequest(`/excursoes/${recursoId(id)}/convites/${recursoId(conviteId)}`,{method:'DELETE'});}

 async function planejarExcursao(id:number,sentido:'IDA'|'VOLTA',otimizar:boolean,signal?:AbortSignal){
  return validarPontosPlanejamento(await request(caminhoPlanejamentoExcursao(id,sentido,otimizar),{method:'POST',signal}));
 }
 async function vagasExcursao(id:number,signal?:AbortSignal){
  return request(`/excursoes/${recursoId(id)}/inscricoes/vagas`,{signal});
 }
 return {listarExcursoes,buscarExcursao,salvarExcursao,acaoExcursao,salvarColetaExcursao,confirmarPersistenciaExcursao,listarExecucoes,buscarExecucaoExcursao,iniciarExcursao,finalizarExcursao,criarConviteExcursao,participantesExcursao,confirmarParticipante,convitesExcursao,revogarConviteExcursao,planejarExcursao,vagasExcursao};
}
