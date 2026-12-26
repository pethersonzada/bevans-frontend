import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { useRemoteResource } from '../hooks/useRemoteResource';
import { AsyncState, ResourceFreshness } from './AsyncState';
import { consultarHistoricoTurma, dataRegistroHistorico, rotuloHistoricoPassageiro, TAMANHO_HISTORICO } from '../services/historicoTurma';
import { theme } from '../styles/theme';
import { themedStyles } from '../styles/themedStyles';

export function HistoricoTurma({turmaId,owner,motorista=false,initialOpen=false}:{turmaId:number;owner:string;motorista?:boolean;initialOpen?:boolean}){
    useThemeRevision();
    const [aberto,setAberto]=useState(initialOpen);
    const [cursores,setCursores]=useState<(number|null)[]>([null]);
    const cursor=cursores.at(-1)??null;
    const {data,error,reload,lastUpdatedAt,isFetching}=useRemoteResource(
        aberto?`historico-turma:${owner}:${turmaId}:${cursor??'inicio'}`:false,
        signal=>consultarHistoricoTurma(turmaId,cursor,signal),300000,undefined,{trackFetching:true});
    const lista=data?.registros??[];
    const fecharOuAbrir=()=>{setCursores([null]);setAberto(v=>!v);};
    return <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityState={{expanded:aberto}} onPress={fecharOuAbrir} style={styles.linha}>
            <Ionicons name="time-outline" size={23} color={theme.colors.primary}/>
            <Text style={styles.titulo}>{motorista?'Histórico de viagens':'Minhas viagens'}</Text>
            <Ionicons name={aberto?'chevron-up':'chevron-down'} size={19} color={theme.colors.textLight}/>
        </Pressable>
        {aberto&&<>
            <ResourceFreshness lastUpdatedAt={lastUpdatedAt} fetching={isFetching}/>
            {error?<AsyncState title="Não foi possível consultar o histórico" message={error} onRetry={reload}/>:!data?
                <AsyncState loading title="Consultando viagens…"/>:data.indisponivel?
                <AsyncState status="empty" title="Histórico indisponível" message="Não há viagens concluídas disponíveis para esta conta." onAction={reload} actionLabel="Atualizar"/>:lista.length===0?
                <AsyncState status="empty" title="Nenhuma viagem nesta página"/>:lista.map(r=>
                    <View key={r.viagemId} style={styles.registro}>
                        <Text style={styles.nome}>{r.sentido==='IDA'?'Ida':'Volta'} · {r.modalidade==='PRIVADA'?'Privada':r.modalidade==='PUBLICA'?'Pública':r.modalidade??'Modalidade não informada'}</Text>
                        <Text style={styles.detalhe}>Registro: {dataRegistroHistorico(r.dataCriacao)}</Text>
                        <Text style={styles.detalhe}>{motorista?'Viagem concluída':rotuloHistoricoPassageiro(r.estadoPassageiro)}</Text>
                    </View>
                )}
            <View style={styles.linha}>
                {cursores.length>1&&<Pressable accessibilityRole="button" disabled={isFetching} onPress={()=>setCursores(c=>c.slice(0,-1))} style={styles.acao}><Text style={styles.acaoTexto}>Anterior</Text></Pressable>}
                <View style={{flex:1}}/>
                {data&&!error&&lista.length===TAMANHO_HISTORICO&&<Pressable accessibilityRole="button" disabled={isFetching} onPress={()=>setCursores(c=>[...c,lista[lista.length-1].viagemId])} style={styles.acao}><Text style={styles.acaoTexto}>Mais antigas</Text></Pressable>}
            </View>
        </>}
    </View>;
}
const styles=themedStyles(()=>StyleSheet.create({
    card:{backgroundColor:theme.colors.surface,borderRadius:theme.borderRadius.md,padding:theme.spacing.md,gap:8},
    linha:{flexDirection:'row',alignItems:'center',gap:8,minHeight:48},
    titulo:{flex:1,color:theme.colors.text,fontSize:theme.typography.size.regular,fontWeight:'700'},
    registro:{borderTopWidth:1,borderColor:theme.colors.border,paddingVertical:10,gap:3},
    nome:{color:theme.colors.text,fontWeight:'700'},
    detalhe:{color:theme.colors.textLight,fontSize:theme.typography.size.small},
    acao:{paddingHorizontal:12,minHeight:48,justifyContent:'center'},
    acaoTexto:{color:theme.colors.primary,fontWeight:'700'}
}));
