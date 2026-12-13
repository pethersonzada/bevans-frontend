import { useEffect,useRef,useState } from 'react';
import { ActivityIndicator,Pressable,StyleSheet,Text,View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { themedStyles } from '../../styles/themedStyles';
import { theme } from '../../styles/theme';
import { useRemoteResource } from '../../hooks/useRemoteResource';
import { decidirAlteracao,listarAlteracoes,type PedidoAlteracao } from '../../services/alteracaoViagem';
import { errorMessage } from '../../config/api';

export function AlteracoesViagemMotorista({viagemId,sentido,onChanged}:{viagemId:number;sentido:'IDA'|'VOLTA';onChanged:()=>void}){
    useThemeRevision();
    const resource=useRemoteResource(`alteracoes-motorista:${viagemId}`,signal=>listarAlteracoes(viagemId,signal),10000);
    const [decisao,setDecisao]=useState<{pedido:PedidoAlteracao;aprovar:boolean}|null>(null);
    const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState('');
    const pending=useRef(false),mounted=useRef(true);
    useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
    const confirmar=async()=>{
        if(!decisao||pending.current||resource.error)return;
        if(!resource.data?.some(p=>p.id===decisao.pedido.id)){setDecisao(null);setFeedback('O pedido mudou. Atualize antes de decidir.');return;}
        pending.current=true;setBusy(true);setFeedback('');
        try{
            await decidirAlteracao(viagemId,decisao.pedido.id,decisao.aprovar,decisao.pedido.cancelamento===true&&decisao.aprovar);
            if(mounted.current){setFeedback(decisao.aprovar?(decisao.pedido.cancelamento?'Presença cancelada. Atualizando roteiro…':'Pedido aprovado. Atualizando o roteiro oficial…'):'Pedido recusado.');setDecisao(null);onChanged();}
        }catch(e){if(mounted.current){setFeedback(errorMessage(e));setDecisao(null);}}
        finally{pending.current=false;if(mounted.current){setBusy(false);resource.reload();}}
    };
    const c=theme.colors.map;
    const bloqueado=busy||!!decisao||!!resource.error;
    return <View style={styles.container}>
        <View style={styles.toolbar}>
            <View style={styles.info}>
                <Text style={styles.count}>{resource.data ? `${resource.data.length} ${resource.data.length===1?'pedido pendente':'pedidos pendentes'}` : 'Solicitações'}</Text>
                <Text style={styles.hint}>{sentido==='IDA'?'Viagem de ida':'Viagem de volta'} · Pare para aprovar.</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Atualizar pedidos" disabled={busy} onPress={resource.reload} style={styles.refresh}>
                <Ionicons name="refresh" size={20} color={c.text}/>
            </Pressable>
        </View>
        {!!resource.error&&<Text style={styles.error} accessibilityLiveRegion="polite">{resource.error}</Text>}
        {!!feedback&&<Text style={styles.feedback} accessibilityLiveRegion="polite">{feedback}</Text>}
        {!resource.data&&!resource.error&&<ActivityIndicator color={c.route}/>}
        {resource.data?.length===0&&<View style={styles.empty}>
            <Ionicons name="checkmark-circle-outline" size={30} color={c.success}/>
            <Text style={styles.name}>Tudo em dia</Text>
            <Text style={styles.hint}>Nenhum pedido pendente.</Text>
        </View>}
        {resource.data?.map(p=>{
            const selecionado=decisao?.pedido.id===p.id?decisao:null;
            return <View key={p.id} style={styles.card}>
                <View style={styles.row}>
                    <View style={styles.avatar}><Text style={styles.initial}>{p.nome.trim().slice(0,1).toUpperCase()}</Text></View>
                    <View style={styles.info}>
                        <Text style={styles.name}>{p.nome}</Text>
                        <Text style={styles.type}>{p.cancelamento?'Cancelamento de presença':p.novoPassageiro?'Solicitação de presença':'Mudança de endereço'}</Text>
                    </View>
                    <View style={styles.direction}><Text style={styles.directionText}>{sentido==='IDA'?'IDA':'VOLTA'}</Text></View>
                </View>
                <View style={styles.address}>
                    <Ionicons name="location-outline" size={22} color={c.route}/>
                    <View style={styles.info}>
                        <Text style={styles.label}>{p.cancelamento?'PARADA A RETIRAR':sentido==='IDA'?'IDA · EMBARQUE SOLICITADO':'VOLTA · DESEMBARQUE SOLICITADO'}</Text>
                        <Text style={styles.addressText}>{p.enderecoNome}</Text>
                    </View>
                </View>
                {selecionado?<View style={styles.confirm}>
                    <Text style={styles.confirmTitle}>{selecionado.aprovar?(p.cancelamento?'Confirmar ausência?':'Confirmar aprovação?'):'Recusar solicitação?'}</Text>
                    <Text style={styles.hint}>{selecionado.aprovar
                        ? p.cancelamento
                            ? 'Confirme que este passageiro não está na van. A parada será retirada e a presença do outro sentido será mantida.'
                            : sentido==='VOLTA'&&p.novoPassageiro
                            ? 'Confirme que este passageiro está na van e que pode desembarcar neste endereço.'
                            : 'Confirme que pode atender este endereço. O roteiro e a presença serão atualizados.'
                        : 'O roteiro e a presença atuais serão mantidos.'}</Text>
                    <View style={styles.actions}>
                        <Pressable accessibilityRole="button" disabled={busy} onPress={()=>setDecisao(null)} style={[styles.secondary,busy&&styles.disabled]}><Text style={styles.secondaryText}>Voltar</Text></Pressable>
                        <Pressable accessibilityRole="button" accessibilityState={{busy,disabled:busy||!!resource.error}} disabled={busy||!!resource.error} onPress={()=>void confirmar()} style={[styles.primary,!selecionado.aprovar&&styles.rejectConfirm,(busy||!!resource.error)&&styles.disabled]}>
                            {busy?<ActivityIndicator color={selecionado.aprovar?c.actionText:c.dangerText}/>:<Text style={[styles.primaryText,!selecionado.aprovar&&styles.rejectText]}>{selecionado.aprovar&&p.cancelamento?'Confirmar ausência':'Confirmar'}</Text>}
                        </Pressable>
                    </View>
                </View>:<View style={styles.actions}>
                    <Pressable accessibilityRole="button" disabled={bloqueado} onPress={()=>setDecisao({pedido:p,aprovar:false})} style={[styles.secondary,bloqueado&&styles.disabled]}>
                        <Ionicons name="close" size={18} color={c.dangerText}/><Text style={styles.rejectText}>Recusar</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" disabled={bloqueado} onPress={()=>setDecisao({pedido:p,aprovar:true})} style={[styles.primary,bloqueado&&styles.disabled]}>
                        <Ionicons name="checkmark" size={19} color={c.actionText}/><Text style={styles.primaryText}>Aprovar</Text>
                    </Pressable>
                </View>}
            </View>;
        })}
    </View>;
}

const styles=themedStyles(()=>StyleSheet.create({
    container:{gap:12,paddingBottom:4},
    toolbar:{flexDirection:'row',alignItems:'center',gap:12},
    info:{flex:1,minWidth:0,gap:4},
    count:{fontSize:14,fontWeight:'600',color:theme.colors.map.text},
    hint:{fontSize:13,lineHeight:19,color:theme.colors.map.textLight},
    refresh:{width:44,height:44,borderRadius:12,backgroundColor:theme.colors.map.input,alignItems:'center',justifyContent:'center'},
    error:{fontSize:13,lineHeight:19,color:theme.colors.map.dangerText},
    feedback:{fontSize:13,lineHeight:19,color:theme.colors.map.text},
    empty:{alignItems:'center',gap:8,paddingVertical:20},
    card:{borderWidth:1,borderColor:theme.colors.map.border,backgroundColor:theme.colors.map.surface,borderRadius:16,padding:12,gap:12},
    row:{flexDirection:'row',alignItems:'center',gap:10},
    avatar:{width:42,height:42,borderRadius:21,backgroundColor:theme.colors.map.input,alignItems:'center',justifyContent:'center'},
    initial:{fontSize:19,fontWeight:'700',color:theme.colors.map.text},
    name:{fontSize:17,fontWeight:'700',color:theme.colors.map.text},
    type:{fontSize:12,fontWeight:'600',color:theme.colors.map.warning},
    direction:{borderRadius:8,paddingHorizontal:9,paddingVertical:5,backgroundColor:theme.colors.map.input},
    directionText:{fontSize:11,fontWeight:'700',color:theme.colors.map.text},
    address:{flexDirection:'row',alignItems:'flex-start',gap:9,padding:11,borderRadius:10,backgroundColor:theme.colors.map.input},
    label:{fontSize:10,fontWeight:'700',letterSpacing:0.4,color:theme.colors.map.textLight},
    addressText:{fontSize:14,lineHeight:20,fontWeight:'500',color:theme.colors.map.text},
    actions:{flexDirection:'row',flexWrap:'wrap',gap:8},
    secondary:{flex:1,minWidth:100,minHeight:46,borderRadius:10,borderWidth:1,borderColor:theme.colors.map.border,flexDirection:'row',gap:5,alignItems:'center',justifyContent:'center',padding:8},
    primary:{flex:1,minWidth:100,minHeight:46,borderRadius:10,backgroundColor:theme.colors.map.action,flexDirection:'row',gap:5,alignItems:'center',justifyContent:'center',padding:8},
    secondaryText:{fontSize:14,fontWeight:'600',color:theme.colors.map.text,textAlign:'center'},
    primaryText:{fontSize:14,fontWeight:'700',color:theme.colors.map.actionText,textAlign:'center'},
    rejectText:{fontSize:14,fontWeight:'600',color:theme.colors.map.dangerText,textAlign:'center'},
    rejectConfirm:{backgroundColor:theme.colors.map.dangerSurface},
    confirm:{gap:9},
    confirmTitle:{fontSize:15,fontWeight:'700',color:theme.colors.map.text},
    disabled:{opacity:0.45},
}));
