import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AsyncState } from '../components/AsyncState';
import { AppModal } from '../components/AppModal';
import EnderecoMapaPicker from '../components/EnderecoMapaPicker';
import MapaPreviaPublica from '../components/MapaPreviaPublica';
import { useAuth } from '../contexts/AuthContext';
import { useAppAlert } from '../contexts/AppAlertContext';
import { useRemoteResource } from '../hooks/useRemoteResource';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { consultarColetaPrivada, salvarColetaPrivada, escolherParadaPrivada, type ColetaPrivada, type ParadaPrivada } from '../services/coletaPrivada';
import { consultarEstadoViagem } from '../services/viagens';
import { apiRequest, errorMessage } from '../config/api';
import { theme } from '../styles/theme';
import { themedStyles } from '../styles/themedStyles';

type Sentido = 'IDA' | 'VOLTA';
type Icon = ComponentProps<typeof Ionicons>['name'];
type Ponto = { nome: string; latitude: number; longitude: number };
type Editor = { indice: number | null; nome: string; ponto: Ponto | null; mapa: boolean };
type Guard = { dirty: boolean; busy: boolean };
type Endereco = { id: number; apelido: string; rua: string };

function IconAction({ icon, label, onPress, disabled, danger }: { icon: Icon; label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
        onPress={onPress} style={({ pressed }) => [styles.iconAction, (disabled || pressed) && styles.dimmed]}>
        <Ionicons name={icon} size={21} color={danger ? theme.colors.danger : theme.colors.primary} />
    </Pressable>;
}

function MainButton({ title, icon, onPress, disabled, busy }: { title: string; icon?: Icon; onPress: () => void; disabled?: boolean; busy?: boolean }) {
    return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
        disabled={disabled || busy} onPress={onPress} style={({ pressed }) => [styles.mainButton, (pressed || disabled || busy) && styles.dimmed]}>
        {busy ? <ActivityIndicator color={theme.colors.surface} /> : icon && <Ionicons name={icon} size={20} color={theme.colors.surface} />}
        <Text style={styles.mainButtonText}>{title}</Text>
    </Pressable>;
}

function Status({ active, children }: { active?: boolean; children: string }) {
    return <View style={styles.status}><View style={[styles.dot, { backgroundColor: active ? theme.colors.danger : theme.colors.success }]} />
        <Text style={styles.caption}>{children}</Text></View>;
}

export default function ColetaPrivadaScreen() {
    useThemeRevision();
    const { turmaId } = useLocalSearchParams<{ turmaId: string }>();
    const { user, sessionGeneration } = useAuth();
    const router = useRouter();
    const Alert = useAppAlert();
    const motorista = user.tipo === 'MOTORISTA';
    const [sentido, setSentido] = useState<Sentido>('IDA');
    const [enderecoConsulta, setEnderecoConsulta] = useState('');
    const [editorRevision, setEditorRevision] = useState(0);
    const guard = useRef<Guard>({ dirty: false, busy: false });
    const enderecos = useRemoteResource<Endereco[]>(!motorista ? 'meus-enderecos-coleta' : false, async signal => {
        const r = await apiRequest<Endereco[]>(`/enderecos/usuario/${user.id}`, { signal });
        if (!Array.isArray(r)) throw new Error('Não foi possível consultar seus endereços.');
        return r;
    });
    const estado = useRemoteResource(`estado-coleta:${turmaId}`, () => consultarEstadoViagem(Number(turmaId)), 10000);
    const { data, error, reload } = useRemoteResource(`coleta:${turmaId}:${sentido}:${enderecoConsulta}`, signal => consultarColetaPrivada(turmaId, sentido, enderecoConsulta, signal));
    // Keep the draft mounted on transient polling errors. Writes remain disabled until fresh data returns.
    const cache = useRef<{ key: string; data: ColetaPrivada } | null>(null);
    const key = `${user.id}:${sessionGeneration}:${turmaId}:${sentido}:${editorRevision}:${enderecoConsulta}`;
    if (data) cache.current = { key, data };
    const atual = data ?? (cache.current?.key === key ? cache.current.data : null);
    const ativa = estado.data?.status === 'ATIVA' || !!atual?.viagemId;
    const bloqueado = ativa || !estado.data || !data || !!error || !!estado.error;

    function semPerderAlteracoes(action: () => void) {
        if (guard.current.busy) return;
        if (!guard.current.dirty) { action(); return; }
        Alert.alert('Alterações não salvas', 'Deseja descartar o rascunho deste sentido?', [
            { text: 'Continuar editando', style: 'cancel' },
            { text: 'Descartar', style: 'destructive', onPress: () => { if (!guard.current.busy) { guard.current.dirty = false; action(); } } },
        ]);
    }
    const voltarRef = useRef(() => {});
    voltarRef.current = () => semPerderAlteracoes(() => router.back());
    useFocusEffect(useCallback(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => { voltarRef.current(); return true; });
        return () => sub.remove();
    }, []));
    function recarregar() {
        semPerderAlteracoes(() => { setEditorRevision(v => v + 1); reload(); estado.reload(); });
    }
    function trocar(s: Sentido) {
        if (s === sentido) return;
        semPerderAlteracoes(() => { setSentido(s); setEnderecoConsulta(''); });
    }

    return <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.header}>
            <IconAction icon="arrow-back" label="Voltar" onPress={() => voltarRef.current()} />
            <View style={styles.flex}>
                <Text accessibilityRole="header" style={styles.title}>{motorista ? 'Coleta e trajetos' : 'Meu embarque'}</Text>
                <Text style={styles.caption}>{motorista ? 'Configuração da turma' : 'Pontos de embarque e desembarque'}</Text>
            </View>
            <IconAction icon="refresh-outline" label="Atualizar configuração" onPress={recarregar} />
        </View>
        <View style={styles.tabs}>
            {(['IDA', 'VOLTA'] as const).map(s => <Pressable key={s} accessibilityRole="tab" accessibilityLabel={s === 'IDA' ? 'Ida' : 'Volta'}
                accessibilityState={{ selected: sentido === s }} onPress={() => trocar(s)} style={[styles.tab, sentido === s && styles.tabActive]}>
                <Ionicons name={s === 'IDA' ? 'school-outline' : 'home-outline'} size={19} color={sentido === s ? theme.colors.surface : theme.colors.textLight} />
                <Text style={[styles.tabLabel, sentido === s && styles.tabLabelActive]}>{s === 'IDA' ? 'Ida' : 'Volta'}</Text>
            </Pressable>)}
        </View>
        {!atual ? <View style={styles.loading}>{error ? <AsyncState message={error} onRetry={reload} /> : <><ActivityIndicator color={theme.colors.primary} /><Text style={styles.caption}>Carregando configuração…</Text></>}</View> :
            <ColetaEditor key={key} data={atual} motorista={motorista} guard={guard} bloqueado={bloqueado} ativa={ativa}
                erroConsulta={error || estado.error} estadoConhecido={!!estado.data} enderecos={enderecos.data ?? []} erroEnderecos={enderecos.error}
                recarregarEnderecos={enderecos.reload} enderecoConsulta={enderecoConsulta} onEndereco={setEnderecoConsulta} recarregar={recarregar}
                reload={() => { guard.current = { dirty: false, busy: false }; setEditorRevision(v => v + 1); reload(); estado.reload(); }} />}
    </SafeAreaView>;
}

export function ColetaEditor({ data, motorista, guard, bloqueado, ativa, erroConsulta, estadoConhecido, enderecos, erroEnderecos, recarregarEnderecos, enderecoConsulta, onEndereco, recarregar, reload }: {
    data: ColetaPrivada; motorista: boolean; guard: { current: Guard }; bloqueado: boolean; ativa: boolean; erroConsulta: string; estadoConhecido: boolean;
    enderecos: Endereco[]; erroEnderecos: string; recarregarEnderecos: () => void; enderecoConsulta: string; onEndereco: (id: string) => void; recarregar: () => void; reload: () => void;
}) {
    useThemeRevision();
    const router = useRouter();
    const Alert = useAppAlert();
    const [modo, setModo] = useState(data.modo);
    const [paradas, setParadas] = useState(data.paradas);
    const [base] = useState({ modo: data.modo, paradas: data.paradas, versao: data.versao });
    const [feedback, setFeedback] = useState('');
    const [busy, setBusy] = useState(false);
    const [editor, setEditor] = useState<Editor | null>(null);
    const pending = useRef(false);
    const mudouVersao = data.versao !== base.versao;
    const dirty = motorista && (modo !== base.modo || (modo === 'PARADAS_DEFINIDAS' && JSON.stringify(paradas) !== JSON.stringify(base.paradas)));
    const travado = bloqueado || busy || (motorista && mudouVersao);
    guard.current = { dirty: dirty || !!editor, busy };
    const atual = useRef({ travado, dirty });
    atual.current = { travado, dirty };
    const ida = data.sentido === 'IDA';
    const pontos = motorista ? paradas : data.paradas;
    const modoVisivel = motorista ? modo : data.modo;
    const paradasValidas = paradas.length > 0 && paradas.length <= 50 && paradas.every(p =>
        p.nome.trim() && p.nome.trim().length <= 120 && Number.isFinite(p.latitude) && Number.isFinite(p.longitude) &&
        Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180 && (p.latitude !== 0 || p.longitude !== 0));

    async function run(task: () => Promise<unknown>) {
        if (pending.current || atual.current.travado) return;
        pending.current = true; guard.current.busy = true; setBusy(true); setFeedback('');
        try { await task(); reload(); }
        catch (e) { setFeedback(errorMessage(e)); }
        finally { pending.current = false; guard.current.busy = false; setBusy(false); }
    }
    function mover(i: number, delta: number) {
        if (travado || i + delta < 0 || i + delta >= paradas.length) return;
        setParadas(lista => { const next = [...lista]; [next[i], next[i + delta]] = [next[i + delta], next[i]]; return next; });
    }
    function abrirEditor(i: number | null) {
        if (travado || (i === null && paradas.length >= 50)) return;
        const p = i === null ? null : paradas[i];
        setEditor({ indice: i, nome: p?.nome ?? '', ponto: p ?? null, mapa: i === null });
    }
    function aplicarEditor() {
        if (travado || !editor?.ponto || !editor.nome.trim() || editor.nome.trim().length > 120) return;
        const p = { ...editor.ponto, nome: editor.nome.trim() };
        if (editor.indice === null) setParadas(lista => [...lista, { ...p, id: null, horario: null }]);
        else setParadas(lista => lista.map((v, i) => i === editor.indice ? { ...v, ...p } : v));
        setEditor(null);
    }
    function remover(i: number) {
        if (travado) return;
        const p = paradas[i];
        Alert.alert('Remover parada?', p.nome, [{ text: 'Cancelar', style: 'cancel' }, {
            text: 'Remover', style: 'destructive', onPress: () => { if (!atual.current.travado) setParadas(lista => lista.filter((_, j) => j !== i)); },
        }]);
    }
    function salvar() {
        if (travado || !dirty || (modo === 'PARADAS_DEFINIDAS' && !paradasValidas)) return;
        Alert.alert('Salvar configuração?', modo === 'PORTA_A_PORTA' ? 'A coleta será feita nos endereços dos passageiros. As paradas deste sentido serão removidas se o servidor permitir.' :
            `Serão salvas ${paradas.length} paradas para a ${ida ? 'ida' : 'volta'}. Escolhas e presenças existentes serão protegidas pelo servidor.`, [
            { text: 'Revisar', style: 'cancel' },
            { text: 'Salvar', onPress: () => { if (!atual.current.travado) void run(() => salvarColetaPrivada(String(data.turmaId), data.sentido, base.versao, modo, paradas)); } },
        ]);
    }

    return <View style={styles.flex}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.section}>
                <View style={styles.row}>
                    <Text style={styles.heading}>Como será a {ida ? 'ida' : 'volta'}?</Text>
                    <Status active={ativa}>{ativa ? 'Viagem ativa' : estadoConhecido ? 'Sem viagem ativa' : 'Consultando'}</Status>
                </View>
                {motorista ? <View style={styles.modeList}>
                    {(['PORTA_A_PORTA', 'PARADAS_DEFINIDAS'] as const).map(m => <Pressable key={m} accessibilityRole="radio" accessibilityState={{ checked: modo === m, disabled: travado }}
                        accessibilityLabel={m === 'PORTA_A_PORTA' ? 'Porta a porta' : 'Paradas definidas'} disabled={travado}
                        onPress={() => setModo(m)} style={[styles.modeRow, modo === m && styles.selected]}>
                        <View style={styles.modeIcon}><Ionicons name={m === 'PORTA_A_PORTA' ? 'home-outline' : 'bus-outline'} size={23} color={theme.colors.primary} /></View>
                        <View style={styles.flex}><Text style={styles.label}>{m === 'PORTA_A_PORTA' ? 'Porta a porta' : 'Paradas definidas'}</Text>
                            <Text style={styles.caption}>{m === 'PORTA_A_PORTA' ? 'Endereço de cada passageiro' : 'Pontos compartilhados em ordem'}</Text></View>
                        <Ionicons name={modo === m ? 'radio-button-on' : 'radio-button-off'} size={21} color={theme.colors.primary} />
                    </Pressable>)}
                </View> : <Text style={styles.label}>{data.modo === 'PORTA_A_PORTA' ? 'Porta a porta' : 'Paradas definidas'}</Text>}
                {!!erroConsulta && <View style={styles.notice}><Text style={styles.body} accessibilityRole="alert">{erroConsulta}</Text><Pressable onPress={recarregar} accessibilityRole="button"><Text style={styles.link}>Tentar novamente</Text></Pressable></View>}
                {ativa && <Text style={styles.body}>Configuração bloqueada durante a viagem.</Text>}
                {mudouVersao && motorista && <Text style={styles.body} accessibilityRole="alert">A configuração foi alterada em outro dispositivo. Atualize antes de salvar. Seu rascunho foi preservado.</Text>}
                {!!data.viagemId && <MainButton icon="navigate-outline" title={motorista ? 'Controle da viagem' : 'Acompanhar e confirmar embarque'} onPress={() => router.push({ pathname: '/controle-viagem', params: { tipo: 'VIAGEM', id: String(data.viagemId), turmaId: String(data.turmaId) } })} />}
            </View>

            {modoVisivel === 'PORTA_A_PORTA' ? <View style={styles.section}>
                <View style={styles.row}><Ionicons name="location-outline" size={22} color={theme.colors.primary} /><Text style={[styles.heading, styles.flex]}>{ida ? 'Endereços de embarque' : 'Endereços de desembarque'}</Text></View>
                <Text style={styles.body}>{motorista ? 'O roteiro é montado com os endereços dos passageiros que confirmaram presença neste sentido.' : 'Selecione o endereço deste sentido na confirmação de presença, na tela inicial.'}</Text>
                {motorista ? <Text style={styles.caption}>Nenhuma parada fixa precisa ser cadastrada.</Text> :
                    <Pressable accessibilityRole="button" onPress={() => router.push('/gerenciar-enderecos')} style={styles.textAction}><Text style={styles.link}>Gerenciar meus endereços</Text><Ionicons name="chevron-forward" size={18} color={theme.colors.primary} /></Pressable>}
            </View> : <View style={styles.section}>
                <View style={styles.row}><View style={styles.flex}><Text style={styles.heading}>{motorista ? 'Paradas do trajeto' : 'Escolha sua parada'}</Text><Text style={styles.caption}>{pontos.length} {pontos.length === 1 ? 'parada' : 'paradas'} · {ida ? 'Ida' : 'Volta'}</Text></View></View>
                {pontos.length > 0 && <View style={styles.mapFrame}><MapaPreviaPublica pontos={pontos.map(p => ({ ...p, paradaId: p.id, tipo: ida ? 'COLETA' : 'DESEMBARQUE' }))} /></View>}
                {!motorista && <View style={styles.suggestion}><Text style={styles.label}>Sugerir a parada mais próxima</Text><Text style={styles.caption}>Escolha um endereço para comparar as distâncias em linha reta.</Text>
                    {!!erroEnderecos ? <AsyncState message={erroEnderecos} onRetry={recarregarEnderecos} /> : enderecos.map(e => <Pressable key={e.id} accessibilityRole="radio" accessibilityState={{ checked: enderecoConsulta === String(e.id) }}
                        onPress={() => onEndereco(String(e.id))} style={styles.addressRow}><Ionicons name={enderecoConsulta === String(e.id) ? 'radio-button-on' : 'radio-button-off'} size={20} color={theme.colors.primary} /><Text style={[styles.body, styles.flex]}>{e.apelido || e.rua}</Text></Pressable>)}
                    <Pressable accessibilityRole="button" onPress={() => router.push('/gerenciar-enderecos')} style={styles.textAction}><Text style={styles.link}>Gerenciar meus endereços</Text></Pressable>
                    {data.sugestao && <Text style={styles.body}>Mais próxima: {data.sugestao.parada.nome} · {Math.round(data.sugestao.distanciaMetros)} m. Sua escolha atual permanece.</Text>}
                </View>}
                {!pontos.length && <View style={styles.empty}><Ionicons name="location-outline" size={32} color={theme.colors.textLight} /><Text style={styles.label}>Nenhuma parada cadastrada</Text><Text style={styles.caption}>{motorista ? 'Adicione o primeiro ponto pelo mapa ou pela busca.' : 'Aguarde a configuração do motorista.'}</Text></View>}
                {pontos.map((p, i) => <View key={p.id ?? `nova-${i}`} style={styles.stopRow}>
                    <View style={styles.number}><Text style={styles.numberText}>{i + 1}</Text></View>
                    {motorista ? <Pressable accessibilityRole="button" accessibilityLabel={`Editar ${p.nome}`} disabled={travado} onPress={() => abrirEditor(i)} style={styles.flex}>
                        <Text style={styles.label}>{p.nome}</Text><Text style={styles.caption}>{p.horario ? p.horario.slice(0, 5) : 'Sem horário fixo'} · {p.id ? 'Cadastrada' : 'Nova'}</Text>
                    </Pressable> : <Pressable accessibilityRole="radio" accessibilityLabel={p.nome} accessibilityState={{ checked: data.escolhidaId === p.id, disabled: travado }} disabled={travado || !p.id || data.escolhidaId === p.id}
                        onPress={() => void run(() => escolherParadaPrivada(String(data.turmaId), data.sentido, data.versao, p.id!))} style={styles.passengerStop}>
                        <View style={styles.flex}><Text style={styles.label}>{p.nome}</Text><Text style={styles.caption}>{data.escolhidaId === p.id ? 'Sua parada' : p.horario?.slice(0, 5) || 'Selecionar parada'}</Text></View>
                        <Ionicons name={data.escolhidaId === p.id ? 'checkmark-circle' : 'radio-button-off'} color={theme.colors.primary} size={23} /></Pressable>}
                    {motorista && <View style={styles.stopActions}>
                        <IconAction icon="chevron-up" label={`Subir ${p.nome}`} disabled={travado || i === 0} onPress={() => mover(i, -1)} />
                        <IconAction icon="chevron-down" label={`Descer ${p.nome}`} disabled={travado || i === pontos.length - 1} onPress={() => mover(i, 1)} />
                        <IconAction icon="trash-outline" label={`Remover ${p.nome}`} disabled={travado} danger onPress={() => remover(i)} />
                    </View>}
                </View>)}
                {motorista && <Pressable accessibilityRole="button" disabled={travado || pontos.length >= 50} onPress={() => abrirEditor(null)} style={[styles.addRow, (travado || pontos.length >= 50) && styles.dimmed]}><Ionicons name="add" size={22} color={theme.colors.primary} /><Text style={styles.link}>Adicionar parada</Text></Pressable>}
                {motorista && pontos.length > 0 && <Text style={styles.caption}>Toque no nome para editar o ponto. As setas definem a ordem das paradas.</Text>}
            </View>}
            {!!feedback && <View style={styles.notice}><Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.body}>{feedback}</Text></View>}
        </ScrollView>

        {motorista && <View style={styles.footer}>
            <Text style={styles.caption}>{mudouVersao ? 'Versão desatualizada' : dirty ? 'Alterações não salvas neste sentido' : 'Nenhuma alteração pendente'}</Text>
            <MainButton title={busy ? 'Salvando…' : 'Salvar configuração'} icon="checkmark" onPress={salvar} busy={busy} disabled={travado || !dirty || (modo === 'PARADAS_DEFINIDAS' && !paradasValidas)} />
        </View>}

        {editor && <AppModal visible animationType="slide" onRequestClose={() => setEditor(null)}>
            <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
                <View style={styles.header}><IconAction icon="close" label="Fechar edição" onPress={() => setEditor(null)} /><Text style={[styles.title, styles.flex]}>{editor.indice === null ? 'Nova parada' : 'Editar parada'}</Text></View>
                <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
                    {editor.mapa ? <EnderecoMapaPicker localizacaoInicial={editor.indice === null ? null : paradas[editor.indice]} onChange={p => setEditor(e => e ? { ...e, ponto: p, nome: e.nome || p?.nome || '' } : e)} /> :
                        <Pressable accessibilityRole="button" onPress={() => setEditor(e => e ? { ...e, mapa: true } : e)} style={styles.addRow}><Ionicons name="map-outline" size={22} color={theme.colors.primary} /><Text style={styles.link}>Alterar localização no mapa</Text></Pressable>}
                    <Text style={styles.label}>Nome da parada</Text>
                    <TextInput accessibilityLabel="Nome da parada" value={editor.nome} maxLength={120} onChangeText={nome => setEditor(e => e ? { ...e, nome } : e)} placeholder="Ex.: Praça central" placeholderTextColor={theme.colors.textLight} style={styles.input} />
                    <Text style={styles.caption}>{editor.ponto ? 'Ponto selecionado. Confira a localização antes de aplicar.' : 'Escolha um ponto no mapa ou na busca.'}</Text>
                </ScrollView>
                <View style={styles.footer}><MainButton title="Aplicar parada" icon="checkmark" disabled={travado || !editor.ponto || !editor.nome.trim()} onPress={aplicarEditor} /></View>
            </SafeAreaView>
        </AppModal>}
    </View>;
}

const styles = themedStyles(() => StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.background },
    flex: { flex: 1, minWidth: 0 },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
    title: { color: theme.colors.text, fontSize: 22, fontWeight: '700' },
    caption: { color: theme.colors.textLight, fontSize: 13, lineHeight: 19 },
    tabs: { flexDirection: 'row', marginHorizontal: 20, marginBottom: 8, padding: 4, borderRadius: 12, backgroundColor: theme.colors.subtle, gap: 4 },
    tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 9 },
    tabActive: { backgroundColor: theme.colors.primary },
    tabLabel: { fontSize: 15, fontWeight: '600', color: theme.colors.textLight },
    tabLabelActive: { color: theme.colors.surface },
    content: { width: '100%', maxWidth: 900, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 16, paddingBottom: 28, gap: 26 },
    section: { gap: 12 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
    heading: { fontSize: 17, fontWeight: '700', color: theme.colors.text },
    label: { fontSize: 15, fontWeight: '600', color: theme.colors.text },
    body: { fontSize: 14, color: theme.colors.text, lineHeight: 21 },
    status: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    dot: { width: 7, height: 7, borderRadius: 4 },
    modeList: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, overflow: 'hidden', backgroundColor: theme.colors.surface },
    modeRow: { flexDirection: 'row', alignItems: 'center', padding: 13, gap: 11, minHeight: 70, borderWidth: 1, borderColor: 'transparent' },
    selected: { backgroundColor: theme.colors.subtle, borderColor: theme.colors.primary },
    modeIcon: { width: 40, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.colors.background },
    iconAction: { minWidth: 40, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
    dimmed: { opacity: 0.4 },
    mapFrame: { borderRadius: 12, overflow: 'hidden' },
    stopRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    number: { width: 29, height: 29, borderRadius: 15, backgroundColor: theme.colors.subtle, alignItems: 'center', justifyContent: 'center' },
    numberText: { color: theme.colors.primary, fontSize: 14, fontWeight: '700' },
    stopActions: { flexDirection: 'row', alignItems: 'center' },
    passengerStop: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 10 },
    suggestion: { gap: 8, paddingVertical: 8 },
    addressRow: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 44 },
    addRow: { minHeight: 48, borderWidth: 1, borderColor: theme.colors.border, borderStyle: 'dashed', borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    textAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
    link: { color: theme.colors.primary, fontWeight: '600', fontSize: 14 },
    empty: { alignItems: 'center', gap: 8, padding: 20, backgroundColor: theme.colors.surface, borderRadius: 12 },
    notice: { padding: 12, borderRadius: 8, borderLeftWidth: 3, borderLeftColor: theme.colors.danger, backgroundColor: theme.colors.surface, gap: 8 },
    footer: { width: '100%', maxWidth: 900, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
    mainButton: { minHeight: 50, borderRadius: 10, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 12 },
    mainButtonText: { color: theme.colors.surface, fontSize: 15, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
    input: { borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, borderRadius: 10, minHeight: 48, paddingHorizontal: 12, fontSize: 16, color: theme.colors.text },
    loading: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 12 },
}));
