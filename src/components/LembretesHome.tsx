import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, Text, TextInput, View } from 'react-native';
import { theme } from '../styles/theme';
import { configVazia, planejarLembretes, validarConfig, type ConfigLembretes, type PerfilLembrete, type SentidoLembrete } from '../services/planejamentoLembretes';
import { partidasRegistradasHoje, sincronizarLembretes } from '../services/lembretesLocais';

export function LembretesHome({owner,turma,turno,perfil,concluidos,ready,permissionRevision}:{
    owner:string;turma:number;turno:string;perfil:PerfilLembrete;concluidos:readonly SentidoLembrete[];ready:boolean;permissionRevision:number;
}){
    const storageKey='@bevans:lembretes:config:'+owner+':'+turma+':'+perfil;
    const [config,setConfig]=useState<ConfigLembretes|null>(null);
    const [draft,setDraft]=useState(configVazia);
    const [editing,setEditing]=useState(false);
    const [loaded,setLoaded]=useState(false);
    const [focused,setFocused]=useState(false);
    const [revision,setRevision]=useState(0);
    const [message,setMessage]=useState('');
    const [busy,setBusy]=useState(false);
    const concluidoKey=concluidos.join(',');
    useFocusEffect(useCallback(()=>{
        let active=true;
        setFocused(true);setLoaded(false);
        const reload=()=>{setRevision(r=>r+1);};
        const sub=AppState.addEventListener('change',state=>{if(state==='active')reload();});
        void AsyncStorage.getItem(storageKey).then(value=>{
            if(!active)return;
            const parsed=value?JSON.parse(value) as ConfigLembretes:null;
            const valid=parsed&&validarConfig(parsed,perfil)?parsed:null;
            setConfig(valid);setDraft(valid??configVazia());setLoaded(true);
        }).catch(()=>{if(active){setLoaded(true);setMessage('Não foi possível ler os lembretes locais.');}});
        return ()=>{active=false;setFocused(false);sub.remove();};
    },[storageKey,perfil]));
    useEffect(()=>{
        if(!focused||!loaded||!ready||!config)return;
        let active=true;
        void (async()=>{
            const feitos=perfil==='motorista'?await partidasRegistradasHoje(owner,turma):[];
            const plan=planejarLembretes(owner,turma,perfil,config,[...feitos,...concluidos]);
            await sincronizarLembretes(owner,turma,plan,()=>active);
        })().catch(()=>{if(active)setMessage('Não foi possível atualizar os lembretes. Confira a permissão de notificações.');});
        return ()=>{active=false;};
    },[focused,loaded,ready,config,owner,turma,perfil,concluidoKey,permissionRevision,revision]);
    const salvar=async()=>{
        if(busy)return;
        if(!validarConfig(draft,perfil)){setMessage('Informe os horários válidos (HH:MM), os minutos e pelo menos um dia de operação.');return;}
        setBusy(true);
        try{await AsyncStorage.setItem(storageKey,JSON.stringify(draft));setConfig(draft);setEditing(false);setMessage('Preferências salvas neste aparelho.');}
        catch{setMessage('Não foi possível salvar.');}
        finally{setBusy(false);}
    };
    const desativar=async()=>{
        if(busy)return;
        setBusy(true);
        const previous=config;setConfig(null);
        try{await AsyncStorage.removeItem(storageKey);await sincronizarLembretes(owner,turma,[],()=>true);setDraft(configVazia());setEditing(false);setMessage('Lembretes desativados.');}
        catch{setConfig(previous);setMessage('Não foi possível desativar os lembretes. Tente novamente.');}
        finally{setBusy(false);}
    };
    const input=(key:'ida'|'volta'|'viagem'|'margem'|'antecedencia',label:string,placeholder:string)=><View style={{gap:4}}>
        <Text style={{color:theme.colors.text}}>{label}</Text>
        <TextInput accessibilityLabel={label} value={draft[key]} onChangeText={value=>setDraft(prev=>({...prev,[key]:value}))}
            keyboardType={key==='ida'||key==='volta'?'default':'number-pad'} placeholder={placeholder} placeholderTextColor={theme.colors.textLight}
            style={{color:theme.colors.text,borderWidth:1,borderColor:theme.colors.textLight,borderRadius:8,padding:10}}/>
    </View>;
    return <View style={{gap:10,padding:16,borderRadius:16,backgroundColor:theme.colors.surface}}>
        <Text style={{fontSize:17,fontWeight:'700',color:theme.colors.text}}>Lembretes da turma · {turno||'Turno'}</Text>
        <Text style={{color:theme.colors.textLight}}>{perfil==='motorista'?'Calcule a partida pelo horário do turno menos a duração estimada e a margem.':'Receba um aviso antes do limite de confirmação de cada sentido.'} Os horários são locais e precisam ser configurados; não são prazos oficiais do servidor.</Text>
        {editing?<>
            {input('ida',perfil==='motorista'?'Horário do turno de ida':'Limite de confirmação de ida','HH:MM')}
            {input('volta',perfil==='motorista'?'Horário do turno de volta':'Limite de confirmação de volta','HH:MM')}
            {perfil==='motorista'?<>{input('viagem','Duração estimada da viagem (min)','60')}{input('margem','Margem de segurança (min)','10')}</>:input('antecedencia','Antecedência do lembrete (min)','15')}
            <Text style={{color:theme.colors.text}}>Dias de operação</Text>
            <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
                {['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map((label,day)=><Pressable key={day} accessibilityRole="checkbox" accessibilityState={{checked:draft.dias.includes(day)}}
                    onPress={()=>setDraft(prev=>({...prev,dias:prev.dias.includes(day)?prev.dias.filter(d=>d!==day):[...prev.dias,day]}))}
                    style={{padding:8,borderRadius:8,backgroundColor:draft.dias.includes(day)?theme.colors.primary:theme.colors.background}}>
                    <Text style={{color:draft.dias.includes(day)?theme.colors.surface:theme.colors.text}}>{label}</Text>
                </Pressable>)}
            </View>
            <Pressable accessibilityRole="button" disabled={busy} onPress={()=>void salvar()}><Text style={{color:theme.colors.primary,fontWeight:'700'}}>Salvar lembretes</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={()=>{setDraft(config??configVazia());setEditing(false);}}><Text style={{color:theme.colors.textLight}}>Cancelar edição</Text></Pressable>
        </>:<Pressable accessibilityRole="button" disabled={!loaded||busy} onPress={()=>setEditing(true)}><Text style={{color:theme.colors.primary,fontWeight:'700'}}>{config?'Editar horários e dias':'Configurar lembretes'}</Text></Pressable>}
        {!!config&&!editing&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void desativar()}><Text style={{color:theme.colors.textLight}}>Desativar lembretes da turma</Text></Pressable>}
        {!!message&&<Text accessibilityLiveRegion="polite" style={{color:theme.colors.textLight}}>{message}</Text>}
    </View>;
}
