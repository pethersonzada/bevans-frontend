import { apiRequest, ApiError, ResourceUnavailableError } from '../config/api';
import { recursoId } from './catalogo';
export type TipoOperacao='VIAGEM'|'EXCURSAO';
export type EstadoOperacional='AGUARDANDO'|'EMBARCADO'|'DESEMBARCADO'|'NAO_EMBARCOU';
export const rotulosEstado: Record<EstadoOperacional,string> = {AGUARDANDO:'Aguardando',EMBARCADO:'Embarcado',NAO_EMBARCOU:'Não embarcou',DESEMBARCADO:'Desembarcado'};
export function mensagemErroOperacao(error:unknown,contexto:'consulta'|'confirmacao'='confirmacao'):string {
    const e=error as {status?:number;kind?:string;message?:string;code?:string};
    if(e?.code==='auth/retry-required')return e.message||'Autenticação renovada. Confira o estado antes de tentar novamente.';
    if(e?.status===401||e?.kind==='session')return 'Sua sessão expirou. Entre novamente antes de confirmar.';
    if(e?.status===403)return 'Você não tem permissão para operar esta viagem.';
    if(e?.status===409)return `${e.message||'O estado mudou ou a viagem foi encerrada.'} Consulte a atualização oficial antes de repetir a ação.`;
    if(e?.kind==='timeout')return contexto==='consulta'?'A consulta da operação demorou. Atualize para conferir o estado atual.':'A confirmação demorou e pode ter sido registrada. Confira o estado atualizado antes de tentar novamente.';
    if(e?.kind==='network')return contexto==='consulta'?'Sem conexão com o servidor. Atualize ao reconectar para consultar o estado atual.':'Sem conexão com o servidor. Nenhuma confirmação local foi assumida. Atualize ao reconectar.';
    return e?.message||'Não foi possível consultar a operação.';
}
export type RegistroOperacional={id:number;alunoId:number|null;inscricaoId:number|null;paradaId:number|null;nome:string;estado:EstadoOperacional;versao:number;autor:string|null;origem:string|null;atualizadoEm:string|null;ordem:number};
export type Operacao={referenciaId:number;tipo:TipoOperacao;sentido:string;modalidade?:'PRIVADA'|'PUBLICA'|null;alteracoesPendentes?:number;contadores:{esperados:number;aguardando:number;naVan:number;naoEmbarcaram:number;desembarcados:number};registros:RegistroOperacional[]};
export function prefixoOperacao(tipo:string,id:string|number) {
    if(tipo!=='VIAGEM'&&tipo!=='EXCURSAO')throw new Error('Modalidade inválida.');return `/operacoes/${tipo}/${recursoId(id)}`;
}
const objeto=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const inteiro=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
function registroValido(v:unknown):v is RegistroOperacional{
    return objeto(v)&&inteiro(v.id)&&v.id>0&&inteiro(v.versao)&&inteiro(v.ordem)&&
        typeof v.estado==='string'&&Object.prototype.hasOwnProperty.call(rotulosEstado,v.estado);
}
function painelValido(v:unknown,tipo:string,id:string):v is Operacao{
    if(!objeto(v)||v.referenciaId!==Number(id)||v.tipo!==tipo||!Array.isArray(v.registros)||
        !v.registros.every(registroValido)||!objeto(v.contadores))return false;
    const c=v.contadores;
    return ['esperados','aguardando','naVan','naoEmbarcaram','desembarcados'].every(k=>inteiro(c[k]))&&
        new Set(v.registros.map(r=>r.id)).size===v.registros.length;
}
// Um registro individual ausente não prova a indisponibilidade da execução.
export async function confirmarIndisponibilidadeOperacao(error: unknown, tipo: string, id: string,
    motorista: boolean, signal?: AbortSignal, turmaId?: string): Promise<unknown> {
    if(tipo!=='VIAGEM' || (error as {status?:number})?.status!==404 || signal?.aborted) return error;
    if((error as {resource?:string;resourceId?:string})?.resource==='viagem' &&
        (error as {resourceId?:string}).resourceId===id) return error;
    const paths = [
        ...(turmaId && /^[1-9]\d*$/.test(turmaId) ? [`/rota/status-atual?turmaId=${turmaId}`] : []),
        motorista ? prefixoOperacao(tipo,id) : `/viagens/${recursoId(id)}/localizacao`,
    ];
    for(const path of paths) {
        if(signal?.aborted) return error;
        try { await apiRequest<unknown>(path,{signal}); }
        catch (probe) {
            if (!signal?.aborted && (probe as {status?:number})?.status===404)
                return new ResourceUnavailableError('viagem',id,error as ApiError);
        }
    }
    return error;
}
export async function consultarOperacao(tipo:string,id:string,motorista:boolean,signal?:AbortSignal,turmaId?:string):Promise<Operacao|RegistroOperacional> {
    if(!motorista&&tipo==='EXCURSAO')throw new Error('O participante de excursão consulta sua operação pela página da inscrição, com a credencial individual.');
    let r:unknown;
    try { r=await apiRequest<unknown>(`${prefixoOperacao(tipo,id)}${motorista?'':'/minha'}`,{signal}); }
    catch(error) {
        if(tipo==='VIAGEM' && motorista && !signal?.aborted && (error as {status?:number})?.status===404)
            throw new ResourceUnavailableError('viagem',id,error as ApiError);
        throw await confirmarIndisponibilidadeOperacao(error,tipo,id,motorista,signal,turmaId);
    }
    if(motorista?painelValido(r,tipo,id):registroValido(r))return r as Operacao|RegistroOperacional;
    throw new Error('Estado operacional inválido. Atualize o controle da viagem.');
}
export async function alterarEstadoOperacional(tipo:string,id:string,registro:RegistroOperacional,motorista:boolean,estado:EstadoOperacional,motivo?:string,signal?:AbortSignal,parada?:{revisaoRoteiro:number;chaveParada:string}) {
    if(!motorista&&tipo==='EXCURSAO')throw new Error('Use a página da sua inscrição para confirmar o embarque nesta excursão.');
    if(parada&&(!motorista||tipo!=='VIAGEM'||motivo||!Number.isSafeInteger(parada.revisaoRoteiro)||parada.revisaoRoteiro<0||!parada.chaveParada))throw new Error('Confirmação de parada inválida.');
    const r=await apiRequest<RegistroOperacional>(`${prefixoOperacao(tipo,id)}${motorista?`/passageiros/${recursoId(registro.id)}`:'/minha'}/estado`,{
        method:'PUT',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({estado,versao:registro.versao,correcao:Boolean(motivo),...(motivo?{motivo}:{}),...(parada??{})})});
    if(!r || r.id!==registro.id || r.estado!==estado)throw new Error('A confirmação não foi recebida. Atualize o estado antes de tentar novamente.');return r;
}
