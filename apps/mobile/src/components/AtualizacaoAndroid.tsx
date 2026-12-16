import {useEffect,useSyncExternalStore} from 'react';
import {AppState,Platform,Text,View,Switch} from 'react-native';
import {useNetInfo} from '@react-native-community/netinfo';
import {useThemeRevision} from '../hooks/useThemeRevision';
import {useAuth} from '../contexts/AuthContext';
import {atualizacoes} from '../services/atualizacoes';
import {Section,ActionButton} from './ui/Primitives';
import {useAppAlert} from '../contexts/AppAlertContext';
import {theme} from '../styles/theme';
function historico(raw?:string):{versionName:string;versionCode:number;channel:string;status:string;at:number}[]{try{const list=JSON.parse(raw||'[]');return Array.isArray(list)?list.slice(0,50).filter(h=>h&&typeof h.versionName==='string'&&Number.isSafeInteger(h.versionCode)&&typeof h.status==='string'&&Number.isFinite(h.at)):[];}catch{return [];}}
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
export function AtualizacaoAndroid(){
 useThemeRevision();
 const connection=useNetInfo();
 const Alert=useAppAlert();
 const s=useSyncExternalStore(atualizacoes.subscribe,atualizacoes.snapshot,atualizacoes.snapshot);
 if(Platform.OS!=='android')return null;
 const busy=s.phase==='checking'||s.phase==='downloading';
 const installing=(s.installation?.sessionId??-1)>=0;
 const blocked=busy||installing;
 const offline=connection.isConnected===false||connection.isInternetReachable===false;
 const network=offline?'Sem conexão com a internet':connection.isConnected===true&&connection.isInternetReachable===true?'Conectado':'Verificando conexão';
 const bytes=s.decision?.artifact?.bytes;
 const percent=Math.round(s.progress*100);
 return <Section title="Atualizações">
  <View style={{gap:8}}>
   <Text style={{color:theme.colors.text}}>Canal selecionado: {s.channel==='stable'?'Estável':'Experimental'}</Text>
   <ActionButton title={s.channel==='stable'?'Optar pelo canal experimental':'Voltar ao canal estável'} disabled={blocked} onPress={()=>Alert.alert('Alterar canal?', 'O canal experimental pode apresentar falhas. Não permite downgrade.',[{text:'Cancelar',style:'cancel'},{text:'Alterar',onPress:()=>{void atualizacoes.prefer(s.channel==='stable'?'experimental':'stable',s.wifiAuto).then(()=>atualizacoes.check(true));}}])}/>
   <View style={{flexDirection:'row',alignItems:'center',gap:8}}><Text style={{flex:1,color:theme.colors.text}}>Baixar automaticamente por Wi-Fi não tarifado</Text><Switch accessibilityLabel="Baixar automaticamente por Wi-Fi não tarifado" disabled={blocked} value={s.wifiAuto} onValueChange={v=>void atualizacoes.prefer(s.channel,v).then(()=>atualizacoes.check(true)).then(()=>atualizacoes.auto())}/></View>
   <Text style={{color:theme.colors.text}}>Versão instalada: {s.installed?s.installed.versionName+' ('+s.installed.versionCode+')':'Indisponível'}</Text>
   <Text style={{color:theme.colors.text}}>Versão disponível: {s.manifest?.versionName??'Não verificada'}</Text>
   <Text style={{color:theme.colors.textLight}}>Última verificação: {s.lastCheck?new Date(s.lastCheck).toLocaleString('pt-BR'):'Ainda não realizada'}</Text>
   <Text accessibilityLiveRegion="polite" style={{color:theme.colors.textLight}}>{network}</Text>
   {s.manifest&&s.decision?.state==='available'&&<>
    <Text style={{color:theme.colors.textLight}}>Publicada em: {new Date(s.manifest.releasedAt).toLocaleString('pt-BR')}</Text>
    {bytes!==undefined&&<Text style={{color:theme.colors.textLight}}>Tamanho do download: {(bytes/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1})} MiB</Text>}
    <Text style={{color:theme.colors.text}}>{s.manifest.notes}</Text>
   </>}
   {s.phase==='downloading'&&<View accessible accessibilityRole="progressbar" accessibilityLabel="Progresso do download" accessibilityValue={{min:0,max:100,now:percent}} style={{gap:4}}><Text style={{color:theme.colors.text}}>Download: {percent}%</Text><View style={{height:8,borderRadius:4,backgroundColor:theme.colors.border,overflow:'hidden'}}><View style={{width:`${percent}%`,height:8,backgroundColor:theme.colors.success}}/></View></View>}
   {s.message?<Text accessibilityLiveRegion="polite" style={{color:theme.colors.textLight}}>{s.message}</Text>:null}
   <ActionButton title="Verificar atualizações" disabled={blocked||offline} onPress={()=>void atualizacoes.check(true)}/>
   {s.decision?.state==='available'&&s.phase!=='ready'&&<ActionButton title="Baixar ou retomar atualização" disabled={blocked||offline} onPress={()=>void atualizacoes.download()}/>}
   {s.phase==='downloading'&&<ActionButton title="Pausar download" onPress={()=>atualizacoes.cancel()}/>}
   {!blocked&&<ActionButton title="Descartar download" onPress={()=>void atualizacoes.discard()}/>}
   {s.phase==='ready'&&s.installation&&!s.installation.permission&&<ActionButton title="Permitir instalação nesta fonte" onPress={()=>void atualizacoes.permission()}/>}
   {s.phase==='ready'&&(s.installation?.sessionId??-1)<0&&<ActionButton title="Solicitar instalação" onPress={()=>Alert.alert('Instalar atualização?', 'O Android solicitará confirmação. Nenhuma viagem pode estar em andamento.',[{text:'Cancelar',style:'cancel'},{text:'Continuar',onPress:()=>void atualizacoes.install()}])}/>}
   {s.installation&&s.installation.sessionId>=0&&<><Text style={{color:theme.colors.text}}>Instalação pendente: {s.installation.state}</Text>{s.installation.canConfirm&&<ActionButton title="Confirmar no Android" onPress={()=>void atualizacoes.confirm()}/>}<ActionButton title="Cancelar instalação pendente" onPress={()=>void atualizacoes.cancelInstallation()}/></>}
   <Text style={{color:theme.colors.text}}>Histórico de instalações</Text>
   {historico(s.installation?.history).map((h,i)=><Text key={i} style={{color:theme.colors.textLight}}>{h.versionName} ({h.versionCode}) · {h.channel} · {h.status} · {new Date(h.at).toLocaleString('pt-BR')}</Text>)}
  </View>
 </Section>;
}
