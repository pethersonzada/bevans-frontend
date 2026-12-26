import {useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useRouter} from 'expo-router';
import {Screen,Notice} from '../components/ui/Primitives';
import {useThemePreference} from '../contexts/ThemeContext';
import {useThemeRevision} from '../hooks/useThemeRevision';
import {palettes,theme,type ThemePalette} from '../styles/theme';
import type {PreferenciaAparencia} from '../services/aparencia';

export default function Aparencia(){
 useThemeRevision();const router=useRouter();const {preference,setPreference,palette,setPalette,error}=useThemePreference();const [busy,setBusy]=useState(false);
 async function salvar(action:()=>Promise<void>){if(busy)return;setBusy(true);try{await action();}catch{}finally{setBusy(false);}}
 const modes:readonly [PreferenciaAparencia,string,'phone-portrait-outline'|'sunny-outline'|'moon-outline'][]=[['system','Sistema','phone-portrait-outline'],['light','Claro','sunny-outline'],['dark','Escuro','moon-outline']];
 const keys:ThemePalette[]=['blue','violet','green','terracotta','graphite'];
 const row={minHeight:56,flexDirection:'row' as const,alignItems:'center' as const,gap:14,paddingHorizontal:14};
 return <Screen title="Aparência" onBack={()=>router.back()}>
  <Text accessibilityRole="header" style={{color:theme.colors.text,fontWeight:'700',fontSize:16,marginTop:12,marginBottom:8}}>Modo</Text>
  <View style={{backgroundColor:theme.colors.subtle,borderRadius:14,overflow:'hidden'}}>{modes.map(([value,label,icon])=><Pressable key={value} accessibilityRole="radio" accessibilityState={{checked:preference===value,disabled:busy}} disabled={busy} onPress={()=>void salvar(()=>setPreference(value))} style={row}><Ionicons name={icon} size={22} color={theme.colors.textLight}/><Text style={{flex:1,color:theme.colors.text,fontSize:16}}>{label}</Text><Ionicons name={preference===value?'radio-button-on':'radio-button-off'} size={22} color={theme.colors.primary}/></Pressable>)}</View>
  <Text accessibilityRole="header" style={{color:theme.colors.text,fontWeight:'700',fontSize:16,marginTop:24,marginBottom:8}}>Paleta de cores</Text>
  <View style={{backgroundColor:theme.colors.subtle,borderRadius:14,overflow:'hidden'}}>{keys.map(value=><Pressable key={value} accessibilityRole="radio" accessibilityLabel={palettes[value].label} accessibilityState={{checked:palette===value,disabled:busy}} disabled={busy} onPress={()=>void salvar(()=>setPalette(value))} style={row}><View style={{width:24,height:24,borderRadius:8,backgroundColor:palettes[value].swatch}}/><Text style={{flex:1,color:theme.colors.text,fontSize:16}}>{palettes[value].label}</Text><Ionicons name={palette===value?'radio-button-on':'radio-button-off'} size={22} color={theme.colors.primary}/></Pressable>)}</View>
  {!!error&&<Notice>{error}</Notice>}
 </Screen>;
}
