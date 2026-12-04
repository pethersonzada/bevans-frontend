import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { themedStyles } from '../styles/themedStyles';
import { theme } from '../styles/theme';
import { configVazia, dataLocal, planejarLembretes, validarConfig, type Lembrete, type ConfigLembretes, type PerfilLembrete, type SentidoLembrete } from '../services/planejamentoLembretes';
import { consultarLembretesAgendados, partidasRegistradasHoje, sincronizarLembretes } from '../services/lembretesLocais';

export function LembretesHome({owner,turma,turno,perfil,concluidos,ready,permissionRevision}:{
    owner:string;turma:number;turno:string;perfil:PerfilLembrete;concluidos:readonly SentidoLembrete[];ready:boolean;permissionRevision:number;
}){
    useThemeRevision();
    const storageKey='@bevans:lembretes:config:'+owner+':'+turma+':'+perfil;
    const [config,setConfig]=useState<ConfigLembretes|null>(null);
    const [draft,setDraft]=useState(configVazia);
    const [editing,setEditing]=useState(false);
    const [loaded,setLoaded]=useState(false);
    const [focused,setFocused]=useState(false);
    const [revision,setRevision]=useState(0);
    const [message,setMessage]=useState('');
    const [busy,setBusy]=useState(false);
    const [resumo,setResumo]=useState<{plan:Lembrete[];agendados:string[];feitos:SentidoLembrete[];data:string}|null>(null);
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
        setResumo(null);
        if(!focused||!loaded||!ready||!config)return;
        let active=true;
        void (async()=>{
            const agora=new Date();
            const feitos=perfil==='motorista'?await partidasRegistradasHoje(owner,turma,agora):[];
            const completos=[...feitos,...concluidos];
            const plan=planejarLembretes(owner,turma,perfil,config,completos,agora).sort((a,b)=>a.at-b.at);
            await sincronizarLembretes(owner,turma,plan,()=>active);
            if(!active)return;
            const agendados=await consultarLembretesAgendados(owner,turma);
            if(active)setResumo({plan,agendados,feitos:completos,data:dataLocal(agora)});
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
    const motorista=perfil==='motorista';
    const hoje=dataLocal(new Date());
    const statusGeral=!loaded?'Carregando':!config?'Desativados':!resumo?'Configurados':resumo.agendados.length?'Ativos':'Configurados';
    const hora=(at:number)=>new Date(at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
    const dia=(at:number)=>dataLocal(new Date(at))===hoje?'Hoje':new Date(at).toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit'});
    const input=(key:'ida'|'volta'|'viagem'|'margem'|'antecedencia',label:string,placeholder:string)=><View style={styles.campo}>
        <Text style={styles.label}>{label}</Text>
        <TextInput accessibilityLabel={label} value={draft[key]} onChangeText={value=>setDraft(prev=>({...prev,[key]:value}))}
            keyboardType={key==='ida'||key==='volta'?'default':'number-pad'} placeholder={placeholder} placeholderTextColor={theme.colors.textLight}
            style={styles.input}/>
    </View>;
    return <View style={styles.card}>
        <View style={styles.cabecalho}>
            <View style={styles.icone}><Ionicons name="alarm-outline" size={24} color={theme.colors.primary}/></View>
            <View style={styles.identidade}>
                <Text style={styles.titulo}>{motorista?'Lembretes da turma':'Meus lembretes'}</Text>
                <Text style={styles.subtitulo}>{turno||'Turno'} · Neste aparelho</Text>
            </View>
            <View style={styles.badge}><Text style={[styles.badgeTexto,statusGeral==='Ativos'&&styles.sucesso]}>{statusGeral}</Text></View>
        </View>
        <Text style={styles.descricao}>{motorista?'Organize a partida com tempo de viagem e margem de segurança.':'Receba um aviso antes do limite de confirmação de ida ou volta.'}</Text>
        {config&&!editing&&<View style={styles.lista}>
            {(['IDA','VOLTA'] as const).filter(sentido=>!!config[sentido==='IDA'?'ida':'volta']).map(sentido=>{
                const proximo=resumo?.plan.find(p=>p.sentido===sentido&&p.at>Date.now());
                const feito=resumo?.data===hoje&&resumo.feitos.includes(sentido);
                const agendado=!!proximo&&!!resumo?.agendados.includes(proximo.id);
                const status=feito?'Concluído hoje':agendado?'Agendado':!resumo?'Configurado':proximo?'Não agendado':'Sem aviso pendente';
                return <View key={sentido} style={styles.linha}>
                    <View style={styles.identidade}>
                        <Text style={styles.label}>{sentido==='IDA'?'Ida':'Volta'}</Text>
                        <Text style={styles.hora}>{feito?'Concluído':proximo?hora(proximo.at):'—'}</Text>
                        <Text style={styles.subtitulo}>{feito?(motorista?'Partida registrada':'Presença respondida'):proximo?(dia(proximo.at)+' · '+(motorista?'Saída estimada':'Aviso de presença')):(motorista?'Horário do turno: ':'Limite configurado: ')+config[sentido==='IDA'?'ida':'volta']}</Text>
                        {feito&&proximo&&<Text style={styles.subtitulo}>Próximo: {dia(proximo.at)}, {hora(proximo.at)}{agendado?' · Agendado':''}</Text>}
                    </View>
                    <View style={styles.badge}><Text style={[styles.badgeTexto,(feito||agendado)&&styles.sucesso]}>{status}</Text></View>
                </View>;
            })}
        </View>}
        {editing?<View style={styles.formulario}>
            {input('ida',motorista?'Horário do turno de ida':'Limite de confirmação de ida','HH:MM')}
            {input('volta',motorista?'Horário do turno de volta':'Limite de confirmação de volta','HH:MM')}
            {motorista?<>{input('viagem','Duração estimada da viagem (min)','60')}{input('margem','Margem de segurança (min)','10')}</>:input('antecedencia','Antecedência do lembrete (min)','15')}
            <Text style={styles.label}>Dias de operação</Text>
            <View style={styles.dias}>
                {['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map((label,day)=>{
                    const checked=draft.dias.includes(day);
                    return <Pressable key={day} accessibilityRole="checkbox" accessibilityState={{checked}} disabled={busy}
                        onPress={()=>setDraft(prev=>({...prev,dias:checked?prev.dias.filter(d=>d!==day):[...prev.dias,day]}))}
                        style={({pressed})=>[styles.dia,checked&&styles.diaAtivo,pressed&&styles.pressionado]}>
                        <Text style={[styles.label,checked&&styles.primarioTexto]}>{label}</Text>
                    </Pressable>;
                })}
            </View>
            <Pressable accessibilityRole="button" accessibilityState={{busy,disabled:busy}} disabled={busy} onPress={()=>void salvar()}
                style={({pressed})=>[styles.primario,(pressed||busy)&&styles.pressionado]}>
                {busy&&<ActivityIndicator color={theme.colors.surface}/>}<Text style={styles.primarioTexto}>{busy?'Salvando…':'Salvar lembretes'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={()=>{setDraft(config??configVazia());setEditing(false);}} style={styles.secundario}><Text style={styles.label}>Cancelar edição</Text></Pressable>
        </View>:<>
            <Pressable accessibilityRole="button" disabled={!loaded||busy} accessibilityState={{disabled:!loaded||busy}} onPress={()=>setEditing(true)}
                style={({pressed})=>[styles.primario,(pressed||!loaded||busy)&&styles.pressionado]}>
                <Ionicons name={config?'create-outline':'add-circle-outline'} size={20} color={theme.colors.surface}/>
                <Text style={styles.primarioTexto}>{config?'Editar horários e dias':'Configurar lembretes'}</Text>
            </Pressable>
            {!!config&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void desativar()} style={styles.secundario}><Text style={styles.subtitulo}>{busy?'Aguarde…':'Desativar lembretes'}</Text></Pressable>}
        </>}
        <Text style={styles.nota}>Horários locais configurados por você, não prazos oficiais do servidor.</Text>
        {!!message&&<Text accessibilityLiveRegion="polite" style={styles.descricao}>{message}</Text>}
    </View>;
}

const styles=themedStyles(()=>StyleSheet.create({
    card:{gap:12,padding:16,borderRadius:18,backgroundColor:theme.colors.surface,borderWidth:1,borderColor:theme.colors.border},
    cabecalho:{flexDirection:'row',alignItems:'center',gap:10,flexWrap:'wrap'},
    icone:{width:44,height:44,borderRadius:14,backgroundColor:theme.colors.subtle,alignItems:'center',justifyContent:'center'},
    identidade:{flex:1,minWidth:100,gap:3},
    titulo:{fontSize:17,fontWeight:'700',color:theme.colors.text},
    subtitulo:{fontSize:12,lineHeight:17,color:theme.colors.textLight},
    descricao:{fontSize:14,lineHeight:20,color:theme.colors.textLight},
    badge:{alignSelf:'flex-start',paddingHorizontal:9,paddingVertical:5,borderRadius:999,backgroundColor:theme.colors.subtle,maxWidth:'100%'},
    badgeTexto:{fontSize:11,fontWeight:'700',color:theme.colors.textLight},
    sucesso:{color:theme.colors.success},
    lista:{gap:8},
    linha:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8,borderRadius:12,padding:12,backgroundColor:theme.colors.background,borderWidth:1,borderColor:theme.colors.border},
    hora:{fontSize:24,lineHeight:29,fontWeight:'700',fontVariant:['tabular-nums'],color:theme.colors.text},
    formulario:{gap:12},
    campo:{gap:5},
    label:{fontSize:13,fontWeight:'600',color:theme.colors.text},
    input:{color:theme.colors.text,backgroundColor:theme.colors.background,borderWidth:1,borderColor:theme.colors.border,borderRadius:10,paddingHorizontal:12,minHeight:48,fontSize:16},
    dias:{flexDirection:'row',flexWrap:'wrap',gap:6},
    dia:{minHeight:44,minWidth:44,paddingHorizontal:8,justifyContent:'center',alignItems:'center',borderRadius:10,backgroundColor:theme.colors.subtle},
    diaAtivo:{backgroundColor:theme.colors.primary},
    primario:{minHeight:48,borderRadius:12,backgroundColor:theme.colors.primary,flexDirection:'row',gap:8,alignItems:'center',justifyContent:'center',paddingHorizontal:12},
    primarioTexto:{color:theme.colors.surface,fontSize:14,fontWeight:'700',textAlign:'center'},
    secundario:{minHeight:44,alignItems:'center',justifyContent:'center'},
    pressionado:{opacity:0.72},
    nota:{fontSize:11,lineHeight:16,color:theme.colors.textLight},
}));
