import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from '../AppModal';
import { themedStyles } from '../../styles/themedStyles';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { filterTurmas } from '../../services/turmaSearch';
import { theme } from '../../styles/theme';

type TurmaPassageiro = {
    id: number; nome?: string; turno?: string; codigoConvite?: string; codigo?: string;
    origemNome?: string; destinoNome?: string;
};
type Props = {
    turmas: TurmaPassageiro[];
    turmaSelecionadaId: number | null;
    refreshing?: boolean;
    onRefresh: () => void;
    onSelecionarTurma: (turma: TurmaPassageiro) => void;
    onEntrarTurma: () => void;
};
function nomeTurma(t: TurmaPassageiro) {
    return t.nome?.trim() || (t.origemNome && t.destinoNome ? t.origemNome + ' ➔ ' + t.destinoNome : t.destinoNome || 'Turma sem nome');
}

export function CardsTurmasPassageiro({turmas,turmaSelecionadaId,refreshing,onRefresh,onSelecionarTurma,onEntrarTurma}:Props) {
    useThemeRevision();
    const insets = useSafeAreaInsets();
    const [aberto,setAberto] = useState(false);
    const [pesquisa,setPesquisa] = useState('');
    const selecionada = turmas.find(t=>t.id===turmaSelecionadaId);
    const resultados = useMemo(()=>filterTurmas(turmas,pesquisa),[turmas,pesquisa]);
    const fechar = () => { setAberto(false); setPesquisa(''); };
    const selecionar = (turma:TurmaPassageiro) => { fechar(); onSelecionarTurma(turma); };
    if (!selecionada) return null;
    return <View style={styles.turmaBar}>
        <View style={styles.cabecalho}>
            <View style={styles.flex}>
                <Text style={styles.label}>TURMA ATUAL</Text>
                <Text style={styles.nome}>{nomeTurma(selecionada)}</Text>
                <Text style={styles.turno}>{selecionada.turno || 'Turno geral'}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Atualizar informações" disabled={refreshing}
                style={styles.iconButton} onPress={onRefresh}>
                {refreshing ? <ActivityIndicator color={theme.colors.primary}/> : <Ionicons name="refresh-outline" size={22} color={theme.colors.primary}/>}
            </Pressable>
        </View>
        <View style={styles.acoes}>
            <Pressable accessibilityRole="button" style={styles.trocar} onPress={()=>{setPesquisa('');setAberto(true);}}>
                <Text style={styles.trocarTexto}>Trocar turma</Text>
                <Ionicons name="chevron-down" size={17} color={theme.colors.background}/>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.entrar} onPress={onEntrarTurma}>
                <Ionicons name="add" size={21} color={theme.colors.primary}/>
                <Text style={styles.entrarTexto}>Entrar em turma</Text>
            </Pressable>
        </View>
        <AppModal visible={aberto} animationType="fade" transparent onRequestClose={fechar}>
            <View style={styles.overlay}>
                <Pressable accessibilityRole="button" accessibilityLabel="Fechar seleção de turma" onPress={fechar} style={styles.backdrop}/>
                <View style={[styles.sheet,{paddingBottom:Math.max(20,insets.bottom+12)}]}>
                    <View style={styles.cabecalho}>
                        <Text accessibilityRole="header" style={[styles.nome,styles.flex]}>Trocar turma</Text>
                        <Pressable accessibilityRole="button" accessibilityLabel="Fechar turmas" onPress={fechar} style={styles.iconButton}>
                            <Ionicons name="close" size={24} color={theme.colors.text}/>
                        </Pressable>
                    </View>
                    {turmas.length > 1 && <TextInput accessibilityLabel="Pesquisar turma pelo nome ou código" style={styles.search}
                        placeholder="Pesquisar turma ou código" placeholderTextColor={theme.colors.textLight} value={pesquisa}
                        onChangeText={setPesquisa} autoCorrect={false} autoCapitalize="none" returnKeyType="search"
                        onSubmitEditing={()=>{if(pesquisa.trim()&&resultados.length===1)selecionar(resultados[0]);}}/>}
                    <ScrollView keyboardShouldPersistTaps="handled">
                        {resultados.map(t=>{
                            const atual=t.id===turmaSelecionadaId;
                            return <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={'Selecionar turma '+nomeTurma(t)}
                                accessibilityState={{selected:atual}} style={[styles.opcao,atual&&styles.opcaoAtiva]} onPress={()=>selecionar(t)}>
                                <View style={styles.flex}>
                                    <Text style={styles.opcaoNome}>{nomeTurma(t)}</Text>
                                    <Text style={styles.turno}>{t.turno || 'Turno geral'}</Text>
                                </View>
                                <Ionicons name={atual?'checkmark-circle':'chevron-forward'} size={21} color={atual?theme.colors.primary:theme.colors.textLight}/>
                            </Pressable>;
                        })}
                        {!resultados.length&&<Text style={styles.turno}>Nenhuma turma encontrada.</Text>}
                    </ScrollView>
                </View>
            </View>
        </AppModal>
    </View>;
}
const styles=themedStyles(()=>StyleSheet.create({
    turmaBar:{gap:14,paddingVertical:4,paddingBottom:12},
    cabecalho:{flexDirection:'row',alignItems:'center',gap:8},
    flex:{flex:1,minWidth:0,gap:4},
    label:{color:theme.colors.textLight,fontSize:11,fontWeight:'700',letterSpacing:.8},
    nome:{fontSize:23,fontWeight:'700',color:theme.colors.text,marginTop:5},
    turno:{fontSize:14,color:theme.colors.textLight,marginTop:3},
    acoes:{flexDirection:'row',gap:10},
    trocar:{flex:1,minHeight:46,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,borderRadius:12,backgroundColor:theme.colors.primary},
    trocarTexto:{fontSize:14,fontWeight:'700',color:theme.colors.background},
    entrar:{flex:1,minHeight:46,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,borderRadius:12,borderWidth:1,borderColor:theme.colors.border,backgroundColor:theme.colors.surface},
    entrarTexto:{fontSize:14,fontWeight:'700',color:theme.colors.primary},
    iconButton:{width:46,height:46,borderRadius:12,borderWidth:1,borderColor:theme.colors.border,backgroundColor:theme.colors.surface,justifyContent:'center',alignItems:'center'},
    overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(0,0,0,0.45)'},
    backdrop:{position:'absolute',top:0,right:0,bottom:0,left:0},
    sheet:{maxHeight:'85%',backgroundColor:theme.colors.surface,borderTopLeftRadius:24,borderTopRightRadius:24,padding:20,gap:12},
    search:{minHeight:48,paddingHorizontal:14,borderWidth:1,borderColor:theme.colors.border,borderRadius:12,color:theme.colors.text,backgroundColor:theme.colors.background,fontSize:16},
    opcao:{flexDirection:'row',alignItems:'center',minHeight:68,paddingHorizontal:14,paddingVertical:10,gap:12,borderRadius:10},
    opcaoAtiva:{backgroundColor:theme.colors.subtle},
    opcaoNome:{fontSize:16,fontWeight:'700',color:theme.colors.text},
}));
