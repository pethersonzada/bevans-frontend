import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { criarSessaoNavegacao, persistenciaIdentidade, chaveIdentidadeNavegacao, type PedidoSessao } from '../services/sessaoNavegacao';
import { getApiSession, isApiSessionActive } from '../config/api';
import { useMotorNavegacao } from './SessaoNavegacaoMotor';
type Controle = ReturnType<typeof criarSessaoNavegacao<ReactNode>>;
const Contexto = createContext<Controle|null>(null);
let monitorNavegacao:{controle:Controle;pronto:boolean}|null=null;
export function navegacaoAtualizacaoOcupada(){return monitorNavegacao===null||!monitorNavegacao.pronto||monitorNavegacao.controle.consultar()!==null;}
// A fila é compartilhada com logout para preservar a ordem de writes.
export function useSessaoNavegacao(){return useContext(Contexto);}
function MotorPersistente({controle,pedido,chave}:{controle:Controle;pedido:PedidoSessao;chave:string}) {
    const sessaoApi=useMemo(()=>getApiSession(),[controle,pedido]);
    const ciclo=useMemo(()=>({
        restaurada:pedido.restaurada,
        compactoPreferido:pedido.compactoPreferido,
        assinarFoco:controle.assinarFoco,
        preferirCompacto(ativo:boolean){
            if(!isApiSessionActive(sessaoApi))return;
            const identidade=controle.preferirCompacto(pedido,ativo);
            if(identidade)void persistenciaIdentidade.executar(()=>AsyncStorage.setItem(chave,JSON.stringify(identidade))).catch(()=>{});
        },
        confirmar(exec:Parameters<Controle['confirmar']>[1]){
            if(!isApiSessionActive(sessaoApi))return;
            const identidade=controle.confirmar(pedido,exec);
            if(identidade)void persistenciaIdentidade.executar(()=>AsyncStorage.setItem(chave,JSON.stringify(identidade))).catch(()=>{});
        },
        encerrar(){
            if(controle.encerrar(pedido))void persistenciaIdentidade.executar(()=>AsyncStorage.removeItem(chave)).catch(()=>{});
        },
    }),[controle,pedido,chave,sessaoApi]);
    const vista=useMotorNavegacao(pedido.parametros,ciclo);
    useLayoutEffect(()=>{controle.publicar(pedido,vista);},[controle,pedido,vista]);
    return null;
}
/** Vive acima do Stack; nenhum screen é proprietário de GPS ou Directions. */
export function SessaoNavegacaoProvider({uid,children}:{uid:string|null;children:ReactNode}) {
    const [controle]=useState(()=>criarSessaoNavegacao<ReactNode>(uid??''));
    const pedido=useSyncExternalStore(controle.assinar,controle.consultar,controle.consultar);
    const chave=chaveIdentidadeNavegacao(uid??'');
    useLayoutEffect(()=>{
        const monitor={controle,pronto:!uid};monitorNavegacao=monitor;
        let vigente=true;
        if(uid)void persistenciaIdentidade.executar(()=>AsyncStorage.getItem(chave)).then(raw=>{if(vigente){controle.restaurar(raw);monitor.pronto=true;}}).catch(()=>{});
        return()=>{vigente=false;if(monitorNavegacao===monitor)monitorNavegacao=null;};
    },[uid,chave,controle]);
    return <Contexto.Provider value={uid?controle:null}>{children}{uid&&pedido&&<MotorPersistente key={pedido.id} controle={controle} pedido={pedido} chave={chave}/>}</Contexto.Provider>;
}
