import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { criarSessaoNavegacao, criarFilaIdentidade, type PedidoSessao } from '../services/sessaoNavegacao';
import { useMotorNavegacao } from './SessaoNavegacaoMotor';
type Controle = ReturnType<typeof criarSessaoNavegacao<ReactNode>>;
const Contexto = createContext<Controle|null>(null);
// Uma fila para que o unmount/relogin não possa inverter writes do armazenamento.
const persistencia=criarFilaIdentidade();
export function useSessaoNavegacao(){return useContext(Contexto);}
function MotorPersistente({controle,pedido,chave}:{controle:Controle;pedido:PedidoSessao;chave:string}) {
    const ciclo=useMemo(()=>({
        assinarFoco:controle.assinarFoco,
        confirmar(exec:Parameters<Controle['confirmar']>[1]){
            const identidade=controle.confirmar(pedido,exec);
            if(identidade)void persistencia.executar(()=>AsyncStorage.setItem(chave,JSON.stringify(identidade))).catch(()=>{});
        },
        encerrar(){
            if(controle.encerrar(pedido))void persistencia.executar(()=>AsyncStorage.removeItem(chave)).catch(()=>{});
        },
    }),[controle,pedido,chave]);
    const vista=useMotorNavegacao(pedido.parametros,ciclo);
    useLayoutEffect(()=>{controle.publicar(pedido,vista);},[controle,pedido,vista]);
    return null;
}
/** Vive acima do Stack; nenhum screen é proprietário de GPS ou Directions. */
export function SessaoNavegacaoProvider({uid,children}:{uid:string|null;children:ReactNode}) {
    const [controle]=useState(()=>criarSessaoNavegacao<ReactNode>(uid??''));
    const pedido=useSyncExternalStore(controle.assinar,controle.consultar,controle.consultar);
    const chave='@bevans:sessao-navegacao:v1:'+uid;
    useEffect(()=>{
        if(!uid)return;
        let vigente=true;
        void persistencia.executar(()=>AsyncStorage.getItem(chave)).then(raw=>{if(vigente)controle.restaurar(raw);}).catch(()=>{});
        return()=>{vigente=false;};
    },[uid,chave,controle]);
    return <Contexto.Provider value={uid?controle:null}>{children}{uid&&pedido&&<MotorPersistente key={pedido.id} controle={controle} pedido={pedido} chave={chave}/>}</Contexto.Provider>;
}
