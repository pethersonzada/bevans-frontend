import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState, Linking, Pressable, Text, View } from 'react-native';
import { theme } from '../styles/theme';
import { permitirGpsHome, permitirNotificacoesHome, verificarPermissoesHome } from '../services/permissoesHome';
import type { Coordinates } from '../services/location';
import { errorMessage } from '../config/api';

export function OnboardingPermissoes({owner,motorista,onLocation,onPermissionChange}:{
    owner:string; motorista:boolean; onLocation?:(p:Coordinates)=>void; onPermissionChange?:()=>void;
}){
    const [pending,setPending]=useState<{notificacoes:boolean;gps:boolean;podeNotificacoes:boolean;podeGps:boolean}|null>(null);
    const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[hidden,setHidden]=useState(false);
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
        active.current=controller;setHidden(false);setBusy(false);setMessage('');running.current=false;
        void refresh(controller);
        const subscription=AppState.addEventListener('change',state=>{if(state==='active')void refresh(controller);});
        return ()=>{controller.abort();subscription.remove();};
    },[refresh]));
    const run=async(kind:'notificacoes'|'gps')=>{
        const controller=active.current;
        if(!controller||controller.signal.aborted||running.current||!pending) return;
        running.current=true;setBusy(true);setMessage('');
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
        finally{if(current()){running.current=false;setBusy(false);void refresh(controller);}}
    };
    if(!pending||hidden||(pending.notificacoes&&pending.gps&&!message))return null;
    return <View style={{gap:10,padding:16,borderRadius:16,backgroundColor:theme.colors.surface}}>
        <Text style={{fontSize:17,fontWeight:'700',color:theme.colors.text}}>Prepare seu BeVans</Text>
        <Text style={{color:theme.colors.textLight}}>Ative apenas o que deseja usar. Você pode continuar sem essas permissões.</Text>
        {!pending.notificacoes&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void run('notificacoes')}>
            <Text style={{color:theme.colors.primary,fontWeight:'600'}}>Permitir notificações e lembretes</Text>
        </Pressable>}
        {!pending.gps&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void run('gps')}>
            <Text style={{color:theme.colors.primary,fontWeight:'600'}}>{motorista?'Ativar GPS preciso para dirigir':'Usar minha localização no radar'}</Text>
        </Pressable>}
        {!!message&&<Text accessibilityLiveRegion="polite" style={{color:theme.colors.textLight}}>{message}</Text>}
        <Pressable accessibilityRole="button" disabled={busy} onPress={()=>setHidden(true)}><Text style={{color:theme.colors.textLight}}>Agora não</Text></Pressable>
    </View>;
}
