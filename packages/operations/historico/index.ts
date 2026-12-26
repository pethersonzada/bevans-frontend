import {idSeguro} from '../../types/validation.ts';
type Request=(path:string,options?:RequestInit)=>Promise<unknown>;

export const TAMANHO_HISTORICO=50;
export type RegistroHistorico={
    viagemId:number;sentido:'IDA'|'VOLTA';dataCriacao:string;modalidade:string|null;status:'FINALIZADA';estadoPassageiro:string|null;
};
export type PaginaHistorico={registros:RegistroHistorico[];indisponivel:boolean};
export async function consultarHistoricoTurma(request:Request,turmaId:number,antes:number|null,signal?:AbortSignal):Promise<PaginaHistorico>{
    if(!Number.isSafeInteger(turmaId)||turmaId<=0||(antes!==null&&(!Number.isSafeInteger(antes)||antes<=0)))throw new Error('Identidade do histórico inválida.');
    idSeguro(turmaId);
    let raw:unknown;
    try{raw=await request(`/turmas/${turmaId}/historico${antes===null?'':'?antes='+antes}`,{signal});}
    catch(e){if(!signal?.aborted&&(e as {status?:number})?.status===404)return {registros:[],indisponivel:true};throw e;}
    const lista=raw as RegistroHistorico[];
    if(!Array.isArray(lista)||lista.length>TAMANHO_HISTORICO)throw new Error('Histórico retornado em formato inválido.');
    let limite=antes??Infinity;
    for(const r of lista){
        if(!r||!Number.isSafeInteger(r.viagemId)||r.viagemId<=0||r.viagemId>=limite||
            !['IDA','VOLTA'].includes(r.sentido)||r.status!=='FINALIZADA'||
            (!('modalidade' in r)||r.modalidade!=null&&(typeof r.modalidade!=='string'||!r.modalidade))||
            typeof r.dataCriacao!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(r.dataCriacao)||
            (r.estadoPassageiro!=null&&typeof r.estadoPassageiro!=='string'))
            throw new Error('Histórico retornado em formato inválido.');
        limite=r.viagemId;
    }
    return {registros:lista.map(({viagemId,sentido,dataCriacao,modalidade,status,estadoPassageiro})=>({viagemId,sentido,dataCriacao,modalidade:modalidade??null,status,estadoPassageiro:estadoPassageiro??null})),indisponivel:false};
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
