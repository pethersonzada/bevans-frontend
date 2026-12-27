import {useState,useSyncExternalStore} from 'react';
import {ActivityIndicator,Pressable,Switch,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useRouter} from 'expo-router';
import {useNetInfo} from '@react-native-community/netinfo';
import {Screen,ActionButton,Section} from '../components/ui/Primitives';
import {useAppAlert} from '../contexts/AppAlertContext';
import {useThemeRevision} from '../hooks/useThemeRevision';
import {atualizacoes} from '../services/atualizacoes';
import {theme} from '../styles/theme';

const tamanho=(bytes:number)=>(bytes/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MiB';
function historico(raw?:string):{versionName:string;versionCode:number;status:string;at:number}[]{
 try{const value=JSON.parse(raw||'[]');return Array.isArray(value)?value.slice(0,20).filter(x=>x&&typeof x.versionName==='string'&&Number.isSafeInteger(x.versionCode)&&typeof x.status==='string'&&Number.isFinite(x.at)):[];}catch{return [];}
}
export default function Atualizacoes(){
 useThemeRevision();
 const router=useRouter(),Alert=useAppAlert(),network=useNetInfo();
 const [detalhes,setDetalhes]=useState(false),[mostrarHistorico,setMostrarHistorico]=useState(false);
 const s=useSyncExternalStore(atualizacoes.subscribe,atualizacoes.snapshot,atualizacoes.snapshot);
 const offline=network.isConnected===false||network.isInternetReachable===false;
 const installing=(s.installation?.sessionId??-1)>=0;
 const busy=!!s.operation||s.phase==='checking';
 const bytes=s.decision?.artifact?.bytes??0, percent=Math.round(s.progress*100);
 const available=s.decision?.state==='available';
 const title=s.phase==='checking'?'Procurando atualizações':s.phase==='downloading'?'Baixando atualização':s.operation==='pausing'?'Pausando download':s.phase==='paused'?'Download pausado':s.operation?'Preparando instalação':installing?'Instalação em andamento':s.phase==='ready'?'Atualização pronta':available?'Atualização disponível':s.phase==='error'||s.phase==='unconfigured'?'Não foi possível verificar':s.decision?.state==='incompatible'?'Atualização incompatível':s.decision?.state==='downgrade'?'Versão anterior indisponível':s.decision?.state==='current'?'Seu BeVans está atualizado':'Verifique se há atualizações';
 let action={label:'Verificar atualizações',disabled:offline||busy,press:()=>{void atualizacoes.check(true);}};
 if(s.phase==='downloading')action={label:'Pausar download',disabled:false,press:()=>atualizacoes.cancel()};
 else if(s.phase==='paused'&&!s.operation)action={label:'Retomar download',disabled:offline,press:()=>{void atualizacoes.check(true).then(()=>atualizacoes.download());}};
 else if(s.operation)action={label:'Aguarde',disabled:true,press:()=>{}};
 else if(installing&&s.installation?.canConfirm)action={label:'Confirmar instalação',disabled:offline,press:()=>{void atualizacoes.confirm();}};
 else if(installing)action={label:'Aguardando Android',disabled:true,press:()=>{}};
 else if(s.phase==='ready'&&s.installation&&!s.installation.permission)action={label:'Permitir instalação',disabled:false,press:()=>{void atualizacoes.permission();}};
 else if(s.phase==='ready')action={label:'Instalar atualização',disabled:offline,press:()=>{void atualizacoes.install();}};
 else if(available)action={label:'Baixar e instalar',disabled:offline||busy,press:()=>{void (async()=>{await atualizacoes.download();if(atualizacoes.snapshot().phase==='ready')await atualizacoes.install();})();}};
 return <Screen title="Atualizações" onBack={()=>router.back()}>
  <View style={{paddingVertical:16,gap:12}}>
   <View style={{width:52,height:52,borderRadius:26,alignItems:'center',justifyContent:'center',backgroundColor:theme.colors.subtle}}><Ionicons name={available||s.phase==='ready'?'cloud-download-outline':'checkmark-circle-outline'} size={27} color={theme.colors.primary}/></View>
   <Text accessibilityRole="header" style={{fontSize:22,fontWeight:'700',color:theme.colors.text}}>{title}</Text>
   <Text style={{fontSize:15,lineHeight:22,color:theme.colors.textLight}}>{available&&s.manifest?`Versão ${s.manifest.versionName}${bytes?` · ${tamanho(bytes)}`:''}`:s.installed?`Versão instalada ${s.installed.versionName}`:'Confira a versão disponível para seu aparelho.'}</Text>
   {s.phase==='checking'&&<ActivityIndicator accessibilityLabel="Verificando atualizações" color={theme.colors.primary}/>}
   {(s.phase==='downloading'||s.phase==='paused')&&<View accessible accessibilityRole="progressbar" accessibilityLabel="Download da atualização" accessibilityValue={{min:0,max:100,now:percent}} style={{gap:8}}><View style={{height:6,borderRadius:3,backgroundColor:theme.colors.border,overflow:'hidden'}}><View style={{width:`${percent}%`,height:6,backgroundColor:theme.colors.primary}}/></View><Text style={{color:theme.colors.textLight}}>{percent}%{bytes?` · ${tamanho(Math.round(bytes*s.progress))} de ${tamanho(bytes)}`:''}</Text></View>}
   {s.decision?.state==='incompatible'&&<Text style={{color:theme.colors.textLight}}>{s.decision.reason} Entre em contato com o suporte.</Text>}
   {s.decision?.state==='downgrade'&&<Text style={{color:theme.colors.textLight}}>O canal selecionado oferece uma versão anterior. O Android não permite downgrade.</Text>}
   {offline&&<Text accessibilityLiveRegion="polite" style={{color:theme.colors.danger}}>Sem conexão. Conecte-se à internet para continuar.</Text>}
   {available&&<Text style={{color:theme.colors.textLight,lineHeight:20}}>Uma ação inicia o download e a instalação. O Android ainda solicitará sua confirmação, e viagens ativas continuam protegidas.</Text>}
   {!!s.message&&<Text accessibilityLiveRegion="polite" style={{color:theme.colors.textLight,lineHeight:21}}>{s.message}</Text>}
   {installing&&!s.installation?.canConfirm&&<Text style={{color:theme.colors.textLight}}>Aguarde a confirmação do Android ou cancele a instalação pendente.</Text>}
   <ActionButton title={action.label} onPress={action.press} disabled={action.disabled} busy={busy} variant="primary"/>
   {installing&&<Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}} onPress={()=>void atualizacoes.cancelInstallation()} style={{minHeight:48,justifyContent:'center',alignItems:'center'}}><Text style={{color:theme.colors.primary,fontWeight:'700'}}>Cancelar instalação</Text></Pressable>}
  </View>
  {available&&!!s.manifest?.notes&&<Section title="Novidades"><Text style={{color:theme.colors.text,lineHeight:22}}>{s.manifest.notes}</Text></Section>}
  <Pressable accessibilityRole="button" accessibilityState={{expanded:detalhes}} onPress={()=>setDetalhes(!detalhes)} style={{minHeight:52,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}><Text style={{color:theme.colors.text,fontWeight:'700',fontSize:16}}>Preferências de atualização</Text><Ionicons name={detalhes?'chevron-up':'chevron-down'} size={20} color={theme.colors.textLight}/></Pressable>
  {detalhes&&<View style={{gap:16,paddingBottom:16}}>
   <Text style={{color:theme.colors.textLight}}>Canal: {s.channel==='stable'?'Estável':'Experimental'}</Text>
   <ActionButton title={s.channel==='stable'?'Usar canal experimental':'Usar canal estável'} disabled={busy||installing||s.phase==='downloading'||s.phase==='paused'} onPress={()=>Alert.alert('Alterar canal?','O canal experimental pode apresentar falhas. O Android não permite instalar uma versão anterior.',[{text:'Cancelar',style:'cancel'},{text:'Alterar',onPress:()=>{void atualizacoes.prefer(s.channel==='stable'?'experimental':'stable',s.wifiAuto).then(()=>atualizacoes.check(true));}}])}/>
   <View style={{flexDirection:'row',alignItems:'center',gap:12}}><Text style={{flex:1,color:theme.colors.text}}>Baixar automaticamente em Wi-Fi não tarifado</Text><Switch accessibilityLabel="Baixar automaticamente em Wi-Fi não tarifado" disabled={busy||installing} value={s.wifiAuto} onValueChange={v=>void atualizacoes.prefer(s.channel,v).then(()=>atualizacoes.check(true)).then(()=>atualizacoes.auto())}/></View>
   {!busy&&!installing&&s.phase!=='downloading'&&<Pressable accessibilityRole="button" onPress={()=>void atualizacoes.discard()} style={{minHeight:48,justifyContent:'center'}}><Text style={{color:theme.colors.primary,fontWeight:'700'}}>Descartar download</Text></Pressable>}
   <Pressable accessibilityRole="button" accessibilityState={{expanded:mostrarHistorico}} onPress={()=>setMostrarHistorico(!mostrarHistorico)} style={{minHeight:48,justifyContent:'center'}}><Text style={{color:theme.colors.primary,fontWeight:'700'}}>{mostrarHistorico?'Ocultar histórico':'Ver histórico'}</Text></Pressable>
   {mostrarHistorico&&(historico(s.installation?.history).length?historico(s.installation?.history).map((h,i)=><Text key={`${h.versionCode}-${i}`} style={{color:theme.colors.textLight}}>{h.versionName} · {h.status} · {new Date(h.at).toLocaleDateString('pt-BR')}</Text>):<Text style={{color:theme.colors.textLight}}>Nenhuma instalação registrada.</Text>)}
  </View>}
 </Screen>;
}
