import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { themedStyles } from '../styles/themedStyles';
import { theme } from '../styles/theme';
import { permitirGpsHome, permitirNotificacoesHome, verificarPermissoesHome } from '../services/permissoesHome';
import type { Coordinates } from '../services/location';
import { errorMessage } from '../config/api';

export function OnboardingPermissoes({owner,motorista,onLocation,onPermissionChange}:{
    owner:string; motorista:boolean; onLocation?:(p:Coordinates)=>void; onPermissionChange?:()=>void;
}){
    useThemeRevision();
    const [pending,setPending]=useState<{notificacoes:boolean;gps:boolean;podeNotificacoes:boolean;podeGps:boolean}|null>(null);
    const [busy,setBusy]=useState<'notificacoes'|'gps'|null>(null),[message,setMessage]=useState(''),[hidden,setHidden]=useState(false);
    const active=useRef<AbortController|null>(null);
    const running=useRef(false);
    const doneKey='@bevans:onboarding-notificacao:'+owner;
    const refresh=useCallback(async(controller:AbortController)=>{
        try{
            const [state,done]=await Promise.all([verificarPermissoesHome(),AsyncStorage.getItem(doneKey)]);
            if(!controller.signal.aborted) setPending({...state,podeNotificacoes:state.podeNotificacoes||state.notificacoes,notificacoes:state.notificacoes&&done==='1'});
        }catch{/* Não impede acesso à Home. */}
    },[doneKey]);
    useFocusEffect(useCallback(()=>{
        const controller=new AbortController();
        active.current=controller;setHidden(false);setBusy(null);setMessage('');running.current=false;
        void refresh(controller);
        const subscription=AppState.addEventListener('change',state=>{if(state==='active')void refresh(controller);});
        return ()=>{controller.abort();subscription.remove();};
    },[refresh]));
    const run=async(kind:'notificacoes'|'gps')=>{
        const controller=active.current;
        if(!controller||controller.signal.aborted||running.current||!pending) return;
        running.current=true;setBusy(kind);setMessage('');
        const current=()=>active.current===controller&&!controller.signal.aborted;
        try{
            if(kind==='notificacoes'){
                if(!pending.podeNotificacoes&&!pending.notificacoes) {await Linking.openSettings();return;}
                const ok=await permitirNotificacoesHome(owner,current);
                if(ok&&current()){await AsyncStorage.setItem(doneKey,'1');onPermissionChange?.();}
            }else{
                if(!pending.podeGps&&!pending.gps) {await Linking.openSettings();return;}
                const point=await permitirGpsHome(motorista,controller.signal);
                if(point&&current()) onLocation?.(point);
            }
        }catch(error){if(current())setMessage(errorMessage(error));}
        finally{if(current()){running.current=false;setBusy(null);void refresh(controller);}}
    };
    if(!pending||hidden||(pending.notificacoes&&pending.gps&&!message))return null;
    return <View style={styles.card}>
        <View style={styles.cabecalho}>
            <View style={styles.icone}>
                <Ionicons name={!pending.notificacoes?'notifications-outline':'location-outline'} size={26} color={theme.colors.primary}/>
            </View>
            <View style={styles.identidade}>
                <Text style={styles.titulo}>{!pending.notificacoes?'Ative as notificações':'Ative sua localização'}</Text>
                <Text style={styles.descricao}>{!pending.notificacoes?'Receba avisos da viagem e lembretes no horário certo.':motorista?'Compartilhe a posição durante a viagem.':'Veja sua posição em relação à van.'}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Adiar permissões" disabled={!!busy} onPress={()=>setHidden(true)}
                style={({pressed})=>[styles.fechar,pressed&&styles.pressionado]}>
                <Ionicons name="close" size={22} color={theme.colors.textLight}/>
            </Pressable>
        </View>
        {!pending.notificacoes&&<Pressable accessibilityRole="button" accessibilityState={{disabled:!!busy,busy:busy==='notificacoes'}} disabled={!!busy}
            onPress={()=>void run('notificacoes')} style={({pressed})=>[styles.primario,(pressed||!!busy)&&styles.pressionado]}>
            {busy==='notificacoes'?<ActivityIndicator color={theme.colors.surface}/>:<Ionicons name="notifications" size={20} color={theme.colors.surface}/>}
            <Text style={styles.primarioTexto}>{busy==='notificacoes'?'Ativando…':pending.podeNotificacoes?'Ativar notificações':'Abrir configurações de notificações'}</Text>
        </Pressable>}
        {!pending.gps&&<Pressable accessibilityRole="button" accessibilityState={{disabled:!!busy,busy:busy==='gps'}} disabled={!!busy}
            onPress={()=>void run('gps')} style={({pressed})=>[styles.gps,pending.notificacoes&&styles.primario,(pressed||!!busy)&&styles.pressionado]}>
            {busy==='gps'?<ActivityIndicator color={pending.notificacoes?theme.colors.surface:theme.colors.primary}/>:
                <Ionicons name="locate-outline" size={20} color={pending.notificacoes?theme.colors.surface:theme.colors.primary}/>}
            <Text style={[styles.gpsTexto,pending.notificacoes&&styles.primarioTexto]}>{busy==='gps'?'Ativando localização…':!pending.podeGps?'Abrir configurações de localização':motorista?'Ativar GPS preciso':'Ativar localização no radar'}</Text>
        </Pressable>}
        {!!message&&<Text accessibilityLiveRegion="polite" style={styles.descricao}>{message}</Text>}
        <Pressable accessibilityRole="button" disabled={!!busy} onPress={()=>setHidden(true)}
            style={({pressed})=>[styles.adiar,pressed&&styles.pressionado]}><Text style={styles.adiarTexto}>Agora não</Text></Pressable>
    </View>;
}

const styles=themedStyles(()=>StyleSheet.create({
    card:{gap:10,padding:16,borderRadius:18,backgroundColor:theme.colors.surface,borderWidth:1,borderColor:theme.colors.border},
    cabecalho:{flexDirection:'row',alignItems:'center',gap:10},
    icone:{width:48,height:48,borderRadius:15,backgroundColor:theme.colors.subtle,alignItems:'center',justifyContent:'center'},
    identidade:{flex:1,minWidth:0,gap:4},
    titulo:{fontSize:17,fontWeight:'700',color:theme.colors.text},
    descricao:{fontSize:13,lineHeight:18,color:theme.colors.textLight},
    fechar:{width:44,height:44,alignItems:'center',justifyContent:'center',alignSelf:'flex-start'},
    primario:{minHeight:48,paddingHorizontal:12,paddingVertical:10,borderRadius:12,backgroundColor:theme.colors.primary,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8},
    primarioTexto:{color:theme.colors.surface,fontSize:14,fontWeight:'700',textAlign:'center',flexShrink:1},
    gps:{minHeight:48,paddingHorizontal:12,paddingVertical:10,borderRadius:12,backgroundColor:theme.colors.subtle,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8},
    gpsTexto:{color:theme.colors.primary,fontSize:14,fontWeight:'600',flexShrink:1,textAlign:'center'},
    adiar:{minHeight:44,alignItems:'center',justifyContent:'center'},
    adiarTexto:{color:theme.colors.textLight,fontSize:13,fontWeight:'600'},
    pressionado:{opacity:0.72},
}));
