import type { ExecucaoRoteiro } from './roteiroNavegacao';

export type ParametrosNavegacao = { sentido?: string; turmaId?: string; rotaId?: string; viagemId?: string; modalidade?: string };
export type PedidoSessao = { id: number; parametros: ParametrosNavegacao; restaurada:boolean; compactoPreferido:boolean };
type Identidade = { uid: string; parametros: ParametrosNavegacao; compacto?:boolean };
const campos = ['sentido','turmaId','rotaId','viagemId','modalidade'] as const;
export function normalizarParametros(raw: ParametrosNavegacao): ParametrosNavegacao {
    const p: ParametrosNavegacao = {};
    for (const c of campos) if(typeof raw[c]==='string' && raw[c]!.length<=40 && raw[c]!.length>0) p[c]=raw[c];
    return p;
}
function iguais(a: ParametrosNavegacao,b: ParametrosNavegacao) {
    return campos.every(c=>a[c]===b[c]);
}
function corresponde(identidade: ParametrosNavegacao,p: ParametrosNavegacao) {
    return Boolean(p.viagemId || p.turmaId) && campos.every(c=>p[c]===undefined || p[c]===identidade[c]);
}
export function identidadeConfirmada(uid:string,exec:ExecucaoRoteiro):Identidade {
    return {uid,parametros:{turmaId:String(exec.turmaId),viagemId:String(exec.viagemId),sentido:exec.sentido.toLowerCase(),
        modalidade:exec.rotaPublicaId!==undefined?'PUBLICA':exec.privadaConfirmada?'PRIVADA':undefined,
        rotaId:exec.rotaPublicaId===undefined?undefined:String(exec.rotaPublicaId)}};
}
export function lerIdentidade(raw:string|null,uid:string):ParametrosNavegacao|null {
    if(!raw)return null;
    try {
        const v=JSON.parse(raw) as Identidade;
        if(v.uid!==uid||!v.parametros)return null;
        const p=normalizarParametros(v.parametros);
        if(!p.viagemId||!p.turmaId||![p.viagemId,p.turmaId].every(id=>/^[1-9]\d*$/.test(id)&&Number.isSafeInteger(Number(id)))||
            (p.sentido!=='ida'&&p.sentido!=='volta')||
            (p.modalidade!==undefined&&p.modalidade!=='PRIVADA'&&p.modalidade!=='PUBLICA')||
            (p.modalidade==='PUBLICA'&&(!p.rotaId||!/^[1-9]\d*$/.test(p.rotaId)||!Number.isSafeInteger(Number(p.rotaId)))) )return null;
        return p;
    }catch{return null;}
}
/** Uma sessão por conta autenticada. A vista e o foco são descartáveis; o pedido não é. */
export function criarSessaoNavegacao<T>(uid:string) {
    let sequencia=0, pedido:PedidoSessao|null=null, identidade:Identidade|null=null;
    let foco:object|null=null, vista:T|null=null;
    const ciclo=new Set<()=>void>(), apresentacao=new Set<()=>void>(), focoListeners=new Set<(visivel:boolean)=>void>();
    const notificar=(s:Set<()=>void>)=>{for(const fn of s)fn();};
    function mudarFoco(proximo:object|null) {
        if(foco===proximo)return;
        const antes=!!foco;foco=proximo;
        if(antes!==!!foco)for(const fn of focoListeners)fn(!!foco);
        notificar(apresentacao);
    }
    function abrir(p:ParametrosNavegacao,restaurada=false,compactoPreferido=false) {
        pedido={id:++sequencia,parametros:p,restaurada,compactoPreferido};identidade=null;vista=null;
        notificar(ciclo);notificar(apresentacao);
    }
    function encerrar(p:PedidoSessao){if(pedido!==p)return false;pedido=null;identidade=null;vista=null;mudarFoco(null);notificar(ciclo);notificar(apresentacao);return true;}
    return {
        consultar:()=>pedido,
        assinar(fn:()=>void){ciclo.add(fn);return()=>{ciclo.delete(fn);};},
        assinarVista(fn:()=>void){apresentacao.add(fn);return()=>{apresentacao.delete(fn);};},
        anexar(owner:object,raw:ParametrosNavegacao) {
            const p=normalizarParametros(raw);
            // Reabrir sem parâmetros significa retomar a sessão já autorizada.
            if(pedido && Object.keys(p).length && !iguais(p,pedido.parametros) &&
                !(identidade&&corresponde(identidade.parametros,p)) &&
                !(pedido.parametros.viagemId&&corresponde(pedido.parametros,p)))return false;
            if(!pedido)abrir(p);
            mudarFoco(owner);return true;
        },
        desanexar(owner:object){
            if(foco!==owner)return;
            mudarFoco(null);
            // Pedido não autorizado e abandonado não mantém GPS nem bloqueia outra viagem.
            if(pedido&&!identidade&&!pedido.restaurada)encerrar(pedido);
        },
        focada:()=>!!foco,
        assinarFoco(fn:(visivel:boolean)=>void){focoListeners.add(fn);fn(!!foco);return()=>{focoListeners.delete(fn);};},
        publicar(p:PedidoSessao,elemento:T){if(pedido!==p)return;vista=elemento;notificar(apresentacao);},
        lerVista(owner:object){return foco===owner?vista:null;},
        confirmar(p:PedidoSessao,exec:ExecucaoRoteiro){
            if(pedido!==p||exec.usuarioId!==uid)return null;
            const pAtivo=pedido.parametros;
            if((pAtivo.viagemId&&pAtivo.viagemId!==String(exec.viagemId))||(pAtivo.turmaId&&pAtivo.turmaId!==String(exec.turmaId)))return null;
            identidade={...identidadeConfirmada(uid,exec),compacto:identidade?.compacto??pedido.compactoPreferido};
            return identidade;
        },
        preferirCompacto(p:PedidoSessao,ativo:boolean){
            if(pedido!==p||!identidade)return null;
            identidade={...identidade,compacto:ativo};return identidade;
        },
        parametrosAtivos(){return identidade?.parametros??pedido?.parametros??{};},
        restaurar(raw:string|null){if(pedido)return false;const p=lerIdentidade(raw,uid);if(!p)return false;abrir(p,true,JSON.parse(raw!).compacto===true);return true;},
        encerrar,
    };
}
/** Serializa persistência e remoção: uma gravação lenta não pode ressuscitar uma sessão encerrada. */
export function criarFilaIdentidade(){
    let fila:Promise<unknown>=Promise.resolve();
    return { executar<T>(fn:()=>Promise<T>):Promise<T>{const proximo=fila.catch(()=>{}).then(fn);fila=proximo;return proximo;} };
}
export const persistenciaIdentidade=criarFilaIdentidade();
export const chaveIdentidadeNavegacao=(uid:string)=>'@bevans:sessao-navegacao:v1:'+uid;
export type CicloMotor = {
    restaurada?:boolean;
    compactoPreferido?:boolean;
    preferirCompacto?(ativo:boolean):void;
    assinarFoco(fn:(visivel:boolean)=>void):()=>void;
    confirmar(exec:ExecucaoRoteiro):void;
    encerrar():void;
};

// Registration belongs to the navigation lifecycle; services never import React contexts.
let monitorAtualizacao:(()=>boolean)|null=null;
export function registrarMonitorAtualizacao(fn:()=>boolean){monitorAtualizacao=fn;return()=>{if(monitorAtualizacao===fn)monitorAtualizacao=null;};}
export function navegacaoAtualizacaoOcupada(){return monitorAtualizacao===null||monitorAtualizacao();}
