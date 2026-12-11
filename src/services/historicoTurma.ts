import { apiFetch, readApiError, readApiJson } from '../config/api';

export const TAMANHO_HISTORICO=50;
export type RegistroHistorico={
    viagemId:number;sentido:'IDA'|'VOLTA';dataCriacao:string;modalidade:string;status:'FINALIZADA';estadoPassageiro:string|null;
};
export type PaginaHistorico={registros:RegistroHistorico[];indisponivel:boolean};
export async function consultarHistoricoTurma(turmaId:number,antes:number|null,signal?:AbortSignal):Promise<PaginaHistorico>{
    if(!Number.isSafeInteger(turmaId)||turmaId<=0||(antes!==null&&(!Number.isSafeInteger(antes)||antes<=0)))throw new Error('Identidade do histórico inválida.');
    const response=await apiFetch(`/turmas/${turmaId}/historico${antes===null?'':'?antes='+antes}`,{signal});
    // O servidor deliberadamente não distingue turma sem histórico de recurso não autorizado.
    if(response.status===404)return {registros:[],indisponivel:true};
    if(!response.ok)throw await readApiError(response);
    const lista=await readApiJson<RegistroHistorico[]>(response);
    if(!Array.isArray(lista)||lista.length>TAMANHO_HISTORICO)throw new Error('Histórico retornado em formato inválido.');
    let limite=antes??Infinity;
    for(const r of lista){
        if(!r||!Number.isSafeInteger(r.viagemId)||r.viagemId<=0||r.viagemId>=limite||
            !['IDA','VOLTA'].includes(r.sentido)||r.status!=='FINALIZADA'||
            typeof r.modalidade!=='string'||!r.modalidade||
            typeof r.dataCriacao!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(r.dataCriacao)||
            (r.estadoPassageiro!=null&&typeof r.estadoPassageiro!=='string'))
            throw new Error('Histórico retornado em formato inválido.');
        limite=r.viagemId;
    }
    return {registros:lista,indisponivel:false};
}
export function dataRegistroHistorico(value:string){
    // O contrato LocalDateTime não fornece fuso; preserve a data registrada, sem conversão.
    const [data,hora]=value.split('T');
    return data.split('-').reverse().join('/')+' às '+hora.slice(0,5);
}
export function rotuloHistoricoPassageiro(estado:string|null){
    switch(estado){
        case 'DESEMBARCADO':return 'Desembarque registrado';
        case 'EMBARCADO':return 'Embarque registrado';
        case 'NAO_EMBARCOU':return 'Não embarcou';
        case 'AGUARDANDO':return 'Sem registro de embarque';
        default:return 'Estado não informado';
    }
}
