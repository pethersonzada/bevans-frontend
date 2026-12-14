import {useEffect,useSyncExternalStore} from 'react';
import {AppState,Platform,Text,View} from 'react-native';
import {useAuth} from '../contexts/AuthContext';
import {atualizacoes} from '../services/atualizacoes';
import {Section,ActionButton} from './ui/Primitives';
import {theme} from '../styles/theme';
export function MonitorAtualizacoes(){
 const {sessionGeneration,user}=useAuth();
 useEffect(()=>{
  if(Platform.OS!=='android')return;
  atualizacoes.session(String(user.id??'anonimo')+':'+sessionGeneration);
  if(AppState.currentState==='active')void atualizacoes.check();
  const sub=AppState.addEventListener('change',s=>{if(s==='active')void atualizacoes.check();});
  return()=>{sub.remove();atualizacoes.cancel();};
 },[sessionGeneration,user.id]);
 return null;
}
export function AtualizacaoAndroid(){
 const s=useSyncExternalStore(atualizacoes.subscribe,atualizacoes.snapshot,atualizacoes.snapshot);
 if(Platform.OS!=='android')return null;
 const busy=s.phase==='checking'||s.phase==='downloading';
 return <Section title="Atualizações">
  <View style={{gap:8}}>
   <Text style={{color:theme.colors.text}}>Versão instalada: {s.installed?s.installed.versionName+' ('+s.installed.versionCode+')':'Indisponível'}</Text>
   <Text style={{color:theme.colors.text}}>Versão disponível: {s.manifest?.versionName??'Não verificada'}</Text>
   <Text style={{color:theme.colors.textLight}}>Última verificação: {s.lastCheck?new Date(s.lastCheck).toLocaleString('pt-BR'):'Ainda não realizada'}</Text>
   {s.manifest&&s.decision?.state==='available'&&<Text style={{color:theme.colors.text}}>{s.manifest.notes}</Text>}
   {s.phase==='downloading'&&<Text accessibilityLiveRegion="polite" style={{color:theme.colors.text}}>Download: {Math.round(s.progress*100)}%</Text>}
   {s.message?<Text accessibilityLiveRegion="polite" style={{color:theme.colors.textLight}}>{s.message}</Text>:null}
   <ActionButton title="Verificar atualizações" disabled={busy} onPress={()=>void atualizacoes.check(true)}/>
   {s.decision?.state==='available'&&s.phase!=='ready'&&<ActionButton title="Baixar atualização" disabled={busy} onPress={()=>void atualizacoes.download()}/>}
   {(busy||s.phase==='ready')&&<ActionButton title="Cancelar e limpar download" onPress={()=>atualizacoes.cancel()}/>}
  </View>
 </Section>;
}
