import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppModal } from '../AppModal';
import { useRemoteResource } from '../../hooks/useRemoteResource';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { themedStyles } from '../../styles/themedStyles';
import { theme } from '../../styles/theme';
import { cancelarAlteracao, consultarMinhaAlteracao, planejarVoltaDuranteIda, solicitarAlteracao, solicitarCancelamentoPresenca } from '../../services/alteracaoViagem';
import type { EnderecoPresenca } from '../../types/presenca';
import { ActionButton, Choice } from '../ui/Primitives';
import { errorMessage } from '../../config/api';

type Etapa = 'menu' | 'atual' | 'volta' | 'cancelar';

export function AlteracaoViagemAtiva({ viagemId, enderecos }: { viagemId: number; enderecos: EnderecoPresenca[] }) {
    useThemeRevision();
    const insets = useSafeAreaInsets();
    const resource = useRemoteResource(`alteracao-minha:${viagemId}`, signal => consultarMinhaAlteracao(viagemId, signal), 10000);
    const [aberto, setAberto] = useState(false);
    const [etapa, setEtapa] = useState<Etapa>('menu');
    const [endereco, setEndereco] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [feedback, setFeedback] = useState('');
    const pending = useRef(false), mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const data = resource.data, pedido = data?.solicitacao;
    const pendente = pedido?.estado === 'PENDENTE';
    const sentido = data?.sentido === 'VOLTA' ? 'volta' : 'ida';
    const statusPedido = pedido?.estado === 'PENDENTE' ? 'Aguardando motorista'
        : pedido?.estado === 'APROVADA' ? pedido.cancelamento ? 'Presença cancelada' : 'Pedido aprovado'
        : pedido?.estado === 'RECUSADA' ? 'Pedido recusado' : '';
    const bloqueado = busy || !!resource.error;
    const escolher = (nova: Etapa) => {
        setEtapa(nova); setEndereco(nova === 'volta' ? data?.enderecoVoltaPlanejadoId ?? null : null); setFeedback('');
    };
    const fechar = () => { if (!pending.current) { setAberto(false); setEtapa('menu'); setFeedback(''); } };
    const executar = async (acao: () => Promise<unknown>, mensagem: string) => {
        if (pending.current || resource.error) return;
        pending.current = true; setBusy(true); setFeedback('');
        try {
            await acao();
            if (mounted.current) { setFeedback(mensagem); setEtapa('menu'); setEndereco(null); }
        } catch (e) { if (mounted.current) setFeedback(errorMessage(e)); }
        finally { pending.current = false; if (mounted.current) { setBusy(false); resource.reload(); } }
    };
    const opcao = (titulo: string, descricao: string, icone: 'location-outline' | 'arrow-back-outline' | 'close-circle-outline', destino: Etapa, perigo = false) =>
        <Pressable accessibilityRole="button" disabled={bloqueado} onPress={() => escolher(destino)} style={[styles.opcao, bloqueado && styles.disabled]}>
            <Ionicons name={icone} size={21} color={perigo ? theme.colors.danger : theme.colors.primary}/>
            <View style={styles.flex}>
                <Text style={[styles.opcaoTitulo, perigo && { color: theme.colors.danger }]}>{titulo}</Text>
                <Text style={styles.caption}>{descricao}</Text>
            </View>
            <Ionicons name="chevron-forward" size={17} color={theme.colors.textLight}/>
        </Pressable>;

    return <View style={{ gap: 6 }}>
        <ActionButton title="Alterar presença" icon="pencil-outline" onPress={() => { escolher('menu'); setAberto(true); resource.reload(); }}/>
        {!!statusPedido && <Text accessibilityLiveRegion="polite" style={styles.status}>{statusPedido} · {sentido}</Text>}
        {aberto && <AppModal visible transparent animationType="slide" onRequestClose={fechar}>
            <View style={[styles.overlay, { paddingTop: insets.top + 12 }]}>
                <View style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
                    <View style={styles.handle}/>
                    <View style={styles.header}>
                        {etapa !== 'menu' && <Pressable accessibilityRole="button" accessibilityLabel="Voltar" disabled={busy} onPress={() => escolher('menu')} style={styles.icon}>
                            <Ionicons name="arrow-back" size={22} color={theme.colors.text}/>
                        </Pressable>}
                        <Text accessibilityRole="header" style={styles.title}>{etapa === 'atual' ? sentido === 'ida' ? 'Embarque na ida' : 'Desembarque na volta' : etapa === 'volta' ? 'Desembarque na volta' : etapa === 'cancelar' ? 'Cancelar presença' : 'Alterar presença'}</Text>
                        <Pressable accessibilityRole="button" accessibilityLabel="Fechar" disabled={busy} onPress={fechar} style={styles.icon}><Ionicons name="close" size={24} color={theme.colors.text}/></Pressable>
                    </View>
                    <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                        {!!resource.error && <><Text style={styles.caption}>{resource.error}</Text><ActionButton title="Tentar novamente" onPress={resource.reload}/></>}
                        {!!feedback && <Text accessibilityLiveRegion="polite" style={styles.message}>{feedback}</Text>}
                        {!data && !resource.error && (resource.data === null ? <Text style={styles.caption}>Alteração indisponível nesta viagem.</Text> : <ActivityIndicator color={theme.colors.primary}/>)}
                        {etapa === 'menu' && data && <>
                            {!!pedido && <View style={styles.summary}>
                                <Text style={styles.opcaoTitulo}>{statusPedido || 'Pedido cancelado'}</Text>
                                <Text style={styles.caption}>{pedido.cancelamento ? 'Cancelamento de presença' : pedido.enderecoNome}</Text>
                                {pendente && <>
                                    <Text style={styles.caption}>{pedido.cancelamento ? 'Sua presença continua confirmada até a aprovação.' : 'Aguarde a aprovação antes de usar o novo ponto.'}</Text>
                                    <ActionButton title="Retirar pedido" disabled={bloqueado} onPress={() => void executar(() => cancelarAlteracao(viagemId, pedido.id), 'Pedido retirado. Consultando servidor…')}/>
                                </>}
                            </View>}
                            {data.habilitada && !pendente && opcao(data.podeCancelarPresenca ? 'Mudar endereço da ' + sentido : 'Confirmar ou mudar a ' + sentido, 'Solicitar ao motorista', 'location-outline', 'atual')}
                            {data.podePlanejarVolta && opcao(data.enderecoVoltaPlanejadoId == null ? 'Confirmar volta' : 'Mudar endereço da volta', 'Atualizar a próxima viagem', 'arrow-back-outline', 'volta')}
                            {data.podeCancelarPresenca && !pendente && <ActionButton title={'Cancelar presença na ' + sentido} variant="danger" icon="close-circle-outline" disabled={bloqueado} onPress={() => escolher('cancelar')}/>}
                            {!data.habilitada && !data.podePlanejarVolta && !pendente && <Text style={styles.caption}>{data.motivo || 'Alteração indisponível nesta viagem.'}</Text>}
                        </>}
                        {(etapa === 'atual' || etapa === 'volta') && <>
                            <Text style={styles.caption}>{etapa === 'atual' ? 'Escolha o endereço. O motorista precisa aprovar.' : 'Escolha onde deseja desembarcar na próxima viagem.'}</Text>
                            {!enderecos.length && <Text style={styles.caption}>Cadastre um endereço no perfil.</Text>}
                            {enderecos.map(e => <Choice key={e.id} label={e.apelido || e.rua || 'Endereço cadastrado'} description={[e.rua, e.numero, e.bairro].filter(Boolean).join(' · ')} selected={endereco === e.id} disabled={busy} onPress={() => setEndereco(e.id)}/>)}
                            <ActionButton title={etapa === 'atual' ? 'Enviar pedido' : 'Salvar volta'} variant="primary" busy={busy}
                                disabled={bloqueado || endereco === null || !enderecos.some(e => e.id === endereco) || (etapa === 'atual' ? !data?.habilitada || pendente : !data?.podePlanejarVolta || endereco === data.enderecoVoltaPlanejadoId)}
                                onPress={() => { if (endereco !== null) void executar(() => etapa === 'atual' ? solicitarAlteracao(viagemId, endereco) : planejarVoltaDuranteIda(viagemId, endereco), etapa === 'atual' ? 'Pedido enviado. Aguarde o motorista.' : 'Volta confirmada.'); }}/>
                        </>}
                        {etapa === 'cancelar' && <>
                            <Text style={styles.opcaoTitulo}>Não vai mais na {sentido}?</Text>
                            <Text style={styles.caption}>O motorista precisa aprovar. A presença do outro sentido será mantida.</Text>
                            <ActionButton title="Solicitar cancelamento" variant="danger" busy={busy} disabled={bloqueado || !data?.podeCancelarPresenca || pendente}
                                onPress={() => void executar(() => solicitarCancelamentoPresenca(viagemId), 'Cancelamento solicitado. Aguarde o motorista.')}/>
                        </>}
                    </ScrollView>
                </View>
            </View>
        </AppModal>}
    </View>;
}

const styles = themedStyles(() => StyleSheet.create({
    status: { fontSize: 12, color: theme.colors.textLight, textAlign: 'center' },
    overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: theme.colors.map.overlay },
    sheet: { backgroundColor: theme.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 8, maxHeight: '100%', width: '100%', maxWidth: 560, alignSelf: 'center' },
    handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: theme.colors.border, alignSelf: 'center', marginBottom: 8 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 8 },
    title: { flex: 1, fontSize: 20, fontWeight: '700', color: theme.colors.text },
    icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    content: { gap: 10, paddingBottom: 8 },
    flex: { flex: 1, minWidth: 0, gap: 3 },
    opcao: { minHeight: 62, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, padding: 12, gap: 10, flexDirection: 'row', alignItems: 'center' },
    opcaoTitulo: { color: theme.colors.text, fontSize: 15, fontWeight: '600' },
    caption: { color: theme.colors.textLight, fontSize: 13, lineHeight: 19 },
    summary: { backgroundColor: theme.colors.subtle, padding: 12, borderRadius: 12, gap: 8 },
    message: { color: theme.colors.text, fontSize: 13, lineHeight: 19, padding: 12, backgroundColor: theme.colors.subtle, borderRadius: 10 },
    disabled: { opacity: 0.45 },
}));
