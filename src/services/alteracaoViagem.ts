import { apiRequest } from '../config/api';
import { recursoId } from './catalogo';

export type PedidoAlteracao = { id:number; nome:string; enderecoId:number; enderecoNome:string;
    estado:'PENDENTE'|'APROVADA'|'RECUSADA'|'CANCELADA'; criadaEm:string; novoPassageiro:boolean };
export type MinhaAlteracao = { habilitada:boolean; sentido:'IDA'|'VOLTA'; motivo:string|null; solicitacao:PedidoAlteracao|null; podePlanejarVolta?:boolean; enderecoVoltaPlanejadoId?:number|null };

const base=(viagem:number|string)=>`/operacoes/VIAGEM/${recursoId(viagem)}`;
function validarPedido(p:PedidoAlteracao|null):PedidoAlteracao {
    if(!p||!Number.isSafeInteger(p.id)||p.id<=0||!Number.isSafeInteger(p.enderecoId)||p.enderecoId<=0||
        typeof p.nome!=='string'||typeof p.enderecoNome!=='string'||typeof p.novoPassageiro!=='boolean'||
        !['PENDENTE','APROVADA','RECUSADA','CANCELADA'].includes(p.estado))throw new Error('Pedido não confirmado pelo servidor.');
    return p;
}
export async function consultarMinhaAlteracao(viagem:number,signal?:AbortSignal):Promise<MinhaAlteracao|null>{
    try{
        const r=await apiRequest<MinhaAlteracao>(`${base(viagem)}/minha/alteracao`,{signal});
        if(!r||typeof r.habilitada!=='boolean'||!['IDA','VOLTA'].includes(r.sentido))throw new Error('Situação da alteração indisponível.');
        if(r.solicitacao)validarPedido(r.solicitacao);
        return r;
    }catch(e){if((e as {status?:number}).status===404)return null;throw e;}
}
export async function solicitarAlteracao(viagem:number,enderecoId:number){
    const r=await apiRequest<PedidoAlteracao>(`${base(viagem)}/minha/alteracao`,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({enderecoId:recursoId(enderecoId)})});
    const pedido=validarPedido(r);
    if(pedido.estado!=='PENDENTE'||pedido.enderecoId!==enderecoId)throw new Error('O pedido retornado não corresponde ao enviado. Atualize.');
    return pedido;
}
export async function cancelarAlteracao(viagem:number,id:number){
    await apiRequest(`${base(viagem)}/minha/alteracao/${recursoId(id)}`,{method:'DELETE'});
}
export async function listarAlteracoes(viagem:number,signal?:AbortSignal){
    const r=await apiRequest<PedidoAlteracao[]>(`${base(viagem)}/alteracoes`,{signal});
    if(!Array.isArray(r))throw new Error('Pedidos indisponíveis.');
    return r.map(validarPedido).filter(p=>p.estado==='PENDENTE');
}
export async function decidirAlteracao(viagem:number,id:number,aprovar:boolean){
    await apiRequest(`${base(viagem)}/alteracoes/${recursoId(id)}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({aprovar})});
}

export async function planejarVoltaDuranteIda(viagem:number,enderecoId:number){
    await apiRequest(`${base(viagem)}/minha/planejar-volta`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({enderecoId:recursoId(enderecoId)})});
    const saved=await consultarMinhaAlteracao(viagem);
    if(!saved?.podePlanejarVolta||saved.enderecoVoltaPlanejadoId!==enderecoId)throw new Error('Não foi possível conferir a volta salva. Atualize sua confirmação.');
    return saved;
}
