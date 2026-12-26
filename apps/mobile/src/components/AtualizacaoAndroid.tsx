import {useEffect,useSyncExternalStore} from 'react';
import {AppState,Platform} from 'react-native';
import {useAuth} from '../contexts/AuthContext';
import {atualizacoes} from '../services/atualizacoes';
export function MonitorAtualizacoes(){
 const {sessionGeneration,user}=useAuth();
 useEffect(()=>{
  if(Platform.OS!=='android')return;
  atualizacoes.session(String(user.id??'anonimo')+':'+sessionGeneration);
  let live=true;
  const check=async()=>{await atualizacoes.preferences();if(!live)return;await atualizacoes.reconcile();if(!live)return;await atualizacoes.check();if(live&&AppState.currentState==='active')await atualizacoes.auto();};
  if(AppState.currentState==='active')void check();
  const sub=AppState.addEventListener('change',s=>{if(s==='active')void check();});
  const pendingTimer=setInterval(()=>{if(AppState.currentState==='active'&&(atualizacoes.snapshot().installation?.sessionId??-1)>=0)void atualizacoes.reconcile();},10000);
  const timer=setInterval(()=>{if(AppState.currentState==='active')void check();},15*60*1000);
  return()=>{live=false;clearInterval(timer);clearInterval(pendingTimer);sub.remove();atualizacoes.cancel();};
 },[sessionGeneration,user.id]);
 return null;
}
// Sinalização passiva: não abre modal, não instala e não interrompe navegação.
export function useAtualizacaoDisponivel(){
 const s=useSyncExternalStore(atualizacoes.subscribe,atualizacoes.snapshot,atualizacoes.snapshot);
 return Platform.OS==='android'&&s.decision?.state==='available';
}
