import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ActivityIndicator, FlatList, Modal, ScrollView, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { errorMessage } from '../config/api';
import { consultarOrdem, moverOrdem, salvarOrdem, type AcaoOrdem, type ItemOrdem, type OrdemRoteiro } from '../services/ordemRoteiro';
import type { RegistroOperacional } from '../services/operacoes';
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

    return <Modal supportedOrientations={['portrait','landscape-left','landscape-right']} visible onRequestClose={() => { if (!salvando.current) onClose(); }}>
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
            <ScrollView style={styles.acoesScroll} contentContainerStyle={styles.acoes} keyboardShouldPersistTaps="handled">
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
            </ScrollView>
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
    lista:{flex:1,minHeight:48}, acoesScroll:{flexGrow:0,flexShrink:1,maxHeight:'44%'}, acoes:{flexDirection:'row',flexWrap:'wrap',gap:8},
    linha:{height:ALTURA,flexDirection:'row',gap:10,alignItems:'center',padding:8,borderBottomWidth:1,borderBottomColor:theme.colors.map.border},
    ativa:{backgroundColor:theme.colors.map.input}, posicao:{fontWeight:'700',color:theme.colors.primary,minWidth:24},
    nome:{flex:1}, alca:{width:40,height:50,alignItems:'center',justifyContent:'center'},
    acao:{minHeight:44,justifyContent:'center',borderWidth:1,borderColor:theme.colors.map.border,borderRadius:8,padding:8},
    textoAcao:{fontWeight:'600',color:theme.colors.map.text}, secundario:{color:theme.colors.map.textLight},
    desativada:{opacity:.4},erro:{color:theme.colors.danger},
}));


type InlineProps = {
    path: string;
    registros: RegistroOperacional[];
    renderCartao: (r: RegistroOperacional, posicao?: number, alca?: ReactNode) => ReactNode;
    scroll: RefObject<ScrollView | null>;
    scrollY: RefObject<number>;
    onDrag: (ativo: boolean) => void;
    onClose: () => void;
    onSaved: () => void;
};

// A edição usa os cartões da operação e envia a permutação completa, incluindo
// pontos bloqueados invisíveis. Os registros de uma parada compartilhada movem juntos.
export function EditorOrdemInline({ path, registros, renderCartao, scroll, scrollY, onDrag, onClose, onSaved }: InlineProps) {
    const [ordem, setOrdem] = useState<OrdemRoteiro | null>(null);
    const [itens, setItens] = useState<ItemOrdem[]>([]);
    const [erro, setErro] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const [ativo, setAtivo] = useState<string | null>(null);
    const [tentativa, setTentativa] = useState(0);
    const atual = useRef<ItemOrdem[]>([]);
    const lista = useRef<View>(null);
    const layout = useRef(new Map<string, { y: number; height: number }>());
    const gesto = useRef<{ chave: string; y: number; listaY: number; scrollInicial: number; topo: number; fundo: number } | null>(null);
    const frame = useRef<number | null>(null);
    const request = useRef<AbortController | null>(null);
    const salvando = useRef(false);

    function atualizar(nova: ItemOrdem[]) { atual.current = nova; setItens(nova); }
    function soltar() {
        gesto.current = null;
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        frame.current = null;
        setAtivo(null);
        onDrag(false);
    }
    useEffect(() => {
        const controller = new AbortController();
        request.current = controller;
        setOrdem(null); setErro('');
        void consultarOrdem(path, controller.signal).then(data => {
            if (!controller.signal.aborted) { setOrdem(data); atualizar(data.itens); }
        }).catch(e => { if (!controller.signal.aborted) setErro(errorMessage(e)); });
        return () => {
            controller.abort(); request.current?.abort();
            if (frame.current !== null) cancelAnimationFrame(frame.current);
            gesto.current = null; onDrag(false);
        };
    }, [path, tentativa]);

    // A identidade é verificada além do índice: um painel de revisão diferente
    // não pode associar um cartão à parada errada.
    const grupos = new Map<string, RegistroOperacional[]>();
    let consistente = true;
    if (ordem) for (const registro of registros) {
        const item = ordem.itens[registro.ordem];
        const chave = registro.paradaId != null ? 'PARADA:' + registro.paradaId :
            registro.alunoId != null ? 'PASSAGEIRO:' + registro.alunoId : null;
        if (!item || !chave || item.chave !== chave) { consistente = false; continue; }
        const grupo = grupos.get(chave) ?? [];
        grupo.push(registro); grupos.set(chave, grupo);
    }
    const bloqueado = ocupado || !ordem || ordem.emMovimento || !consistente;
    function mover(chave: string, alvo: number) {
        const nova = moverOrdem(atual.current, chave, alvo);
        if (nova !== atual.current) atualizar(nova);
    }
    function moverGesto() {
        const g = gesto.current;
        if (!g) return;
        const y = g.y - g.listaY + scrollY.current - g.scrollInicial;
        const indice = atual.current.findIndex(p => p.chave === g.chave);
        const origem = layout.current.get(g.chave);
        if (!origem || indice < 0) return;
        // Cruza o centro de um cartão vizinho antes de trocar a posição.
        const sentido = y < origem.y + origem.height / 2 ? -1 : 1;
        let alvo = indice;
        for (let i = indice + sentido; i >= 0 && i < atual.current.length; i += sentido) {
            const item = atual.current[i], caixa = layout.current.get(item.chave);
            if (!item.editavel || !caixa) break;
            const centro = caixa.y + caixa.height / 2;
            if (sentido < 0 ? y <= centro : y >= centro) alvo = i;
            else break;
        }
        if (alvo !== indice) mover(g.chave, alvo);
    }
    function rolar() {
        const g = gesto.current;
        if (!g) return;
        const passo = g.y < g.topo + 52 ? -8 : g.y > g.fundo - 52 ? 8 : 0;
        if (passo) {
            scroll.current?.scrollTo({ y: Math.max(0, scrollY.current + passo), animated: false });
            moverGesto();
        }
        frame.current = requestAnimationFrame(rolar);
    }
    function iniciar(chave: string, y: number) {
        if (bloqueado || gesto.current) return;
        setAtivo(chave); onDrag(true);
        const g = { chave, y, listaY: 0, scrollInicial: scrollY.current, topo: -Infinity, fundo: Infinity };
        gesto.current = g;
        lista.current?.measureInWindow((_x, listaY) => {
            if (gesto.current !== g) return;
            g.listaY = listaY; g.scrollInicial = scrollY.current;
            scroll.current?.getNativeScrollRef()?.measureInWindow((_a, topo, _w, height) => {
                if (gesto.current !== g) return;
                g.topo = topo; g.fundo = topo + height;
                frame.current = requestAnimationFrame(rolar);
            });
        });
    }
    async function salvar(acao: AcaoOrdem) {
        if (!ordem || bloqueado || salvando.current || gesto.current) return;
        salvando.current = true; setOcupado(true); setErro('');
        const controller = new AbortController(); request.current = controller;
        try {
            await salvarOrdem(path, ordem, atual.current, acao, controller.signal);
            if (!controller.signal.aborted) { onClose(); onSaved(); }
        } catch (e) { if (!controller.signal.aborted) setErro(errorMessage(e)); }
        finally { salvando.current = false; if (!controller.signal.aborted) setOcupado(false); }
    }
    const botao = (texto: string, acao: () => void, desativado = false, principal = false) =>
        <Pressable accessibilityRole="button" disabled={desativado} accessibilityState={{disabled:desativado}}
            style={[inlineStyles.action, principal && inlineStyles.primary, desativado && styles.desativada]} onPress={acao}>
            <Text style={[inlineStyles.actionText, principal && inlineStyles.primaryText]}>{texto}</Text>
        </Pressable>;

    const alterada = !!ordem && itens.some((item,i) => item.chave !== ordem.itens[i]?.chave);
    return <View style={{gap:8}}>
        <View style={inlineStyles.banner}>
            <Text style={inlineStyles.bannerTitle}>{alterada ? 'Sequência alterada' : 'Organizar paradas'}</Text>
            <Text style={styles.secundario}>Segure a alça ou use as setas. Salve para aplicar à viagem.</Text>
        </View>
        {ordem?.emMovimento && <Text style={styles.erro}>Pare a van e atualize a ordem para editar.</Text>}
        {!consistente && <Text style={styles.erro}>A ordem mudou. Cancele e atualize o painel antes de editar.</Text>}
        {!!erro && <Text accessibilityLiveRegion="polite" style={styles.erro}>{erro}</Text>}
        {!ordem && !erro && <ActivityIndicator color={theme.colors.primary}/>}
        <View ref={lista} collapsable={false} style={{gap:8}}>
            {ordem && consistente ? itens.map((item, indice) => {
                const grupo = grupos.get(item.chave);
                if (!grupo?.length) return null;
                return <Animated.View key={item.chave} layout={TRANSICAO}
                    onLayout={e => { const {y,height} = e.nativeEvent.layout; layout.current.set(item.chave,{y,height}); }}
                    style={[{gap:8}, ativo === item.chave && inlineStyles.active]}>
                    {grupo.map((registro,i) => renderCartao(registro, indice,
                        i === 0 && item.editavel && !bloqueado ? <AlcaInline nome={item.nome}
                            subir={() => mover(item.chave,indice-1)} descer={() => mover(item.chave,indice+1)}
                            iniciar={y => iniciar(item.chave,y)} mover={y => {
                                if (gesto.current?.chave === item.chave && frame.current !== null) {
                                    gesto.current.y = y; moverGesto();
                                }
                            }} soltar={soltar}/> : undefined))}
                </Animated.View>;
            }) : registros.map(r => renderCartao(r))}
        </View>
        <View style={inlineStyles.footer}>
            <View style={inlineStyles.actions}>
                {botao('Cancelar', onClose, ocupado || !!ativo)}
                {botao(ocupado ? 'Salvando…' : 'Salvar alterações', () => void salvar('SALVAR'), bloqueado || !!ativo, true)}
            </View>
            <View style={inlineStyles.actions}>
                {(!ordem || erro || ordem.emMovimento) && botao('Atualizar ordem', () => setTentativa(v=>v+1), ocupado || !!ativo)}
                {botao('Restaurar sugestão', () => {
                    if (!ordem) return;
                    const mapa = new Map(atual.current.map(p=>[p.chave,p]));
                    atualizar(ordem.sugerida.map(chave=>mapa.get(chave)!));
                }, bloqueado || !!ativo)}
                {botao('Salvar como preferida', () => void salvar('PREFERIDA'), bloqueado || !!ativo)}
            </View>
        </View>
    </View>;
}

function AlcaInline(props: { nome: string; subir:()=>void; descer:()=>void;
    iniciar:(y:number)=>void; mover:(y:number)=>void; soltar:()=>void }) {
    const atual = useRef(props); atual.current = props;
    const gestos = useMemo(() => PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: e => atual.current.iniciar(e.nativeEvent.pageY),
        onPanResponderMove: (_,g) => atual.current.mover(g.moveY),
        onPanResponderRelease: () => atual.current.soltar(),
        onPanResponderTerminate: () => atual.current.soltar(),
        onPanResponderTerminationRequest: () => false,
    }), []);
    return <View style={inlineStyles.handleGroup}>
        <View>
            <Pressable accessibilityRole="button" accessibilityLabel={'Mover ' + props.nome + ' para cima'} style={inlineStyles.arrow} onPress={props.subir}>
                <Ionicons name="chevron-up" size={18} color={theme.colors.text}/>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={'Mover ' + props.nome + ' para baixo'} style={inlineStyles.arrow} onPress={props.descer}>
                <Ionicons name="chevron-down" size={18} color={theme.colors.text}/>
            </Pressable>
        </View>
        <View accessible accessibilityLabel={'Arrastar ' + props.nome} {...gestos.panHandlers} style={inlineStyles.handle}>
            <Ionicons name="reorder-three" size={26} color={theme.colors.text}/>
        </View>
    </View>;
}

const inlineStyles = themedStyles(() => StyleSheet.create({
    banner: { padding: 12, gap: 4, borderRadius: 12, backgroundColor: theme.colors.subtle },
    bannerTitle: { fontSize: 15, fontWeight: '700', color: theme.colors.text },
    footer: { paddingVertical: 8, gap: 6 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    action: { flexGrow: 1, flexBasis: '44%', minHeight: 48, paddingHorizontal: 8, paddingVertical: 8, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, borderRadius: 10 },
    primary: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
    actionText: { fontSize: 13, fontWeight: '600', color: theme.colors.text, textAlign: 'center' },
    primaryText: { color: theme.colors.surface, fontSize: 14 },
    active: { borderRadius: 14, backgroundColor: theme.colors.subtle },
    handleGroup: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    arrow: { width: 36, height: 32, justifyContent: 'center', alignItems: 'center' },
    handle: { width: 44, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.subtle, borderRadius: 10 },
}));
