import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { errorMessage } from '../config/api';
import { consultarOrdem, moverOrdem, salvarOrdem, type AcaoOrdem, type ItemOrdem, type OrdemRoteiro } from '../services/ordemRoteiro';
import { theme } from '../styles/theme';
import { themedStyles } from '../styles/themedStyles';

const ALTURA = 88;
const TRANSICAO = LinearTransition.duration(140);
const ESTADOS: Record<string,string> = { PREVISTA:'Prevista', AGUARDANDO:'Pendente', EMBARCADO:'Na van',
    DESEMBARCADO:'Desembarcado', NAO_EMBARCOU:'Ausente', MISTO:'Parada com registros distintos' };

type Props = { path: string; previa?: boolean; emMovimento?: boolean; onClose: () => void; onSaved?: () => void };
export function EditorOrdemRoteiro({ path, previa, emMovimento, onClose, onSaved }: Props) {
    const [ordem, setOrdem] = useState<OrdemRoteiro | null>(null);
    const [itens, setItens] = useState<ItemOrdem[]>([]);
    const [erro, setErro] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const [ativo, setAtivo] = useState<string | null>(null);
    const [tentativa, setTentativa] = useState(0);
    const atual = useRef<ItemOrdem[]>([]);
    const lista = useRef<FlatList<ItemOrdem>>(null);
    const rolagem = useRef(0), altura = useRef(0), frame = useRef<number | null>(null);
    const gesto = useRef<{chave: string; y: number; origem: number; deslocamento: number} | null>(null);
    const request = useRef<AbortController | null>(null);
    const salvando = useRef(false);
    function atualizar(nova: ItemOrdem[]) { atual.current = nova; setItens(nova); }
    useEffect(() => {
        const controller = new AbortController(); request.current = controller;
        setOrdem(null); setErro('');
        void consultarOrdem(path, controller.signal).then(data => {
            if (!controller.signal.aborted) { setOrdem(data); atualizar(data.itens); }
        }).catch(e => { if (!controller.signal.aborted) setErro(errorMessage(e)); });
        return () => {
            controller.abort();
            request.current?.abort();
            if (frame.current !== null) cancelAnimationFrame(frame.current);
        };
    }, [path, tentativa]);
    function deslocar(chave: string, alvo: number) {
        const nova = moverOrdem(atual.current, chave, alvo);
        if (nova !== atual.current) atualizar(nova);
    }
    function moverGesto() {
        const g = gesto.current;
        if (g) deslocar(g.chave, Math.max(0, Math.min(atual.current.length - 1,
            Math.floor((g.origem + g.deslocamento + rolagem.current) / ALTURA))));
    }
    function rolarAoArrastar() {
        const g = gesto.current;
        if (!g) return;
        const limite = Math.max(0, atual.current.length * ALTURA - altura.current);
        const passo = g.y < 44 ? -7 : g.y > altura.current - 44 ? 7 : 0;
        const distancia = Math.max(0, Math.min(limite, rolagem.current + passo));
        if (distancia !== rolagem.current) {
            rolagem.current = distancia;
            lista.current?.scrollToOffset({ offset: distancia, animated: false });
            moverGesto();
        }
        frame.current = requestAnimationFrame(rolarAoArrastar);
    }
    function soltar() {
        gesto.current = null; setAtivo(null);
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        frame.current = null;
    }
    async function confirmar(acao: AcaoOrdem) {
        if (!ordem || ordem.emMovimento || emMovimento || salvando.current) return;
        salvando.current = true; setOcupado(true); setErro('');
        const controller = new AbortController(); request.current = controller;
        try {
            await salvarOrdem(path, ordem, atual.current, acao, controller.signal);
            if (!controller.signal.aborted) { onSaved?.(); onClose(); }
        } catch (e) {
            if (!controller.signal.aborted) {
                setErro(errorMessage(e));
                // A versão antiga permanece visível para revisão, mas a API não a aceita.
            }
        } finally {
            salvando.current = false;
            if (!controller.signal.aborted) setOcupado(false);
        }
    }
    const bloqueado = ocupado || !!ordem?.emMovimento || !!emMovimento;
    const acao = (texto: string, executar: () => void, desativada = false) =>
        <Pressable accessibilityRole="button" accessibilityState={{disabled:desativada}}
            disabled={desativada} style={[styles.acao, desativada && styles.desativada]} onPress={executar}>
            <Text style={styles.textoAcao}>{texto}</Text></Pressable>;

    return <Modal visible onRequestClose={() => { if (!salvando.current) onClose(); }}>
        <SafeAreaView style={styles.tela}>
            <Text style={styles.titulo}>Ordem das paradas</Text>
            {ordem?.origem === 'RASCUNHO_DESATUALIZADO' &&
                <Text accessibilityLiveRegion="polite" style={styles.secundario}>A lista de passageiros mudou. Revise e salve a nova ordem.</Text>}
            {(ordem?.fonteSugestao === 'APROXIMADA' || ordem?.origem === 'SUGERIDA_LOCAL') &&
                <Text style={styles.secundario}>Sugestão aproximada por distância em linha reta. Custo viário indisponível.</Text>}
            {ordem?.fonteSugestao === 'VIARIA' && <Text style={styles.secundario}>Sugestão oficial por custo viário.</Text>}
            {(ordem?.emMovimento || emMovimento) && <Text accessibilityLiveRegion="polite" style={styles.secundario}>Pare a van e atualize a ordem para editar.</Text>}
            {!!erro && <Text accessibilityLiveRegion="polite" style={styles.erro}>{erro}</Text>}
            {!ordem && !erro && <ActivityIndicator color={theme.colors.primary}/>}
            {(!ordem || erro || ordem.emMovimento) && acao('Atualizar ordem', () => setTentativa(v => v+1), ocupado)}
            <Animated.FlatList ref={lista} itemLayoutAnimation={TRANSICAO} data={itens} keyExtractor={item => item.chave} extraData={ativo}
                style={styles.lista} getItemLayout={(_, index) => ({ length:ALTURA, offset:ALTURA*index, index })}
                onLayout={e => { altura.current = e.nativeEvent.layout.height; }}
                onScroll={e => { rolagem.current = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
                scrollEnabled={!ativo} removeClippedSubviews={false}
                renderItem={({item,index}) => <Linha item={item} index={index} ativo={ativo === item.chave}
                    bloqueado={bloqueado} aoMover={deslocar} aoSoltar={soltar}
                    aoIniciar={() => {
                        gesto.current = { chave:item.chave, y:(index+.5)*ALTURA-rolagem.current,
                            origem:(index+.5)*ALTURA-rolagem.current, deslocamento:0 };
                        setAtivo(item.chave); rolarAoArrastar();
                    }} aoArrastar={dy => {
                        if (gesto.current) { gesto.current.deslocamento=dy; gesto.current.y=gesto.current.origem+dy; moverGesto(); }
                    }}/>}
            />
            <View style={styles.acoes}>
                {acao('Cancelar', onClose, ocupado)}
                {ordem && acao('Restaurar ordem sugerida', () => {
                    const porChave = new Map(atual.current.map(p => [p.chave,p]));
                    atualizar(ordem.sugerida.map(chave => porChave.get(chave)!));
                }, bloqueado)}
                {previa && ordem && acao('Usar otimização automática na partida', () => void confirmar('AUTOMATICA'), bloqueado)}
                {previa && ordem?.preferenciaSalva && ordem.origem !== 'PREFERIDA' &&
                    acao('Usar rota preferida', () => void confirmar('USAR_PREFERIDA'), bloqueado)}
                {previa && ordem && ['SUGERIDA_LOCAL', 'SUGERIDA_OFICIAL'].includes(ordem.origem) && acao('Manter ordem proposta', () => { atualizar(ordem.itens); void confirmar('SALVAR'); }, bloqueado)}
                {ordem && acao('Salvar alterações', () => void confirmar('SALVAR'), bloqueado)}
                {ordem && acao('Salvar como rota preferida', () => void confirmar('PREFERIDA'), bloqueado)}
            </View>
        </SafeAreaView>
    </Modal>;
}

function Linha({item,index,ativo,bloqueado,aoMover,aoSoltar,aoIniciar,aoArrastar}: {
    item:ItemOrdem; index:number; ativo:boolean; bloqueado:boolean; aoMover:(chave:string,alvo:number)=>void;
    aoSoltar:()=>void; aoIniciar:()=>void; aoArrastar:(dy:number)=>void;
}) {
    const callbacks = useRef({aoSoltar,aoIniciar,aoArrastar});
    callbacks.current = {aoSoltar,aoIniciar,aoArrastar};
    const gestos = useMemo(() => PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => callbacks.current.aoIniciar(),
        onPanResponderMove: (_, g) => callbacks.current.aoArrastar(g.dy),
        onPanResponderRelease: () => callbacks.current.aoSoltar(),
        onPanResponderTerminate: () => callbacks.current.aoSoltar(),
        onPanResponderTerminationRequest: () => false,
    }), []);
    return <View style={[styles.linha, ativo && styles.ativa]}>
        <Text style={styles.posicao}>{index+1}</Text>
        <View style={styles.nome}>
            <Text numberOfLines={1} style={styles.textoAcao}>{item.nome}</Text>
            {item.identificacao !== item.nome && <Text numberOfLines={1} style={styles.secundario}>{item.identificacao}</Text>}
            <Text style={styles.secundario}>{ESTADOS[item.estado] ?? item.estado}{!item.editavel ? ' · Posição fixa' : ''}</Text>
        </View>
        {item.editavel && !bloqueado && <>
            <Pressable accessibilityRole="button" accessibilityLabel={`Mover ${item.nome} para cima`} onPress={() => aoMover(item.chave,index-1)}>
                <Ionicons name="chevron-up" size={23} color={theme.colors.primary}/></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Mover ${item.nome} para baixo`} onPress={() => aoMover(item.chave,index+1)}>
                <Ionicons name="chevron-down" size={23} color={theme.colors.primary}/></Pressable>
            <View {...gestos.panHandlers} style={styles.alca}><Ionicons name="reorder-three" size={26} color={theme.colors.primary}/></View>
        </>}
    </View>;
}

const styles = themedStyles(() => StyleSheet.create({
    tela:{flex:1,padding:16,gap:8,backgroundColor:theme.colors.map.background},
    titulo:{fontSize:22,fontWeight:'700',color:theme.colors.map.text},
    lista:{flex:1}, acoes:{flexDirection:'row',flexWrap:'wrap',gap:8},
    linha:{height:ALTURA,flexDirection:'row',gap:10,alignItems:'center',padding:8,borderBottomWidth:1,borderBottomColor:theme.colors.map.border},
    ativa:{backgroundColor:theme.colors.map.input}, posicao:{fontWeight:'700',color:theme.colors.primary,minWidth:24},
    nome:{flex:1}, alca:{width:40,height:50,alignItems:'center',justifyContent:'center'},
    acao:{borderWidth:1,borderColor:theme.colors.map.border,borderRadius:8,padding:8},
    textoAcao:{fontWeight:'600',color:theme.colors.map.text}, secundario:{color:theme.colors.map.textLight},
    desativada:{opacity:.4},erro:{color:theme.colors.danger},
}));
