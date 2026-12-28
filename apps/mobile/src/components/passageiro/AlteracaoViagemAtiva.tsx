import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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

type Acao = 'atual' | 'volta' | 'cancelar';

export function AlteracaoViagemAtiva({ viagemId, enderecos }: { viagemId: number; enderecos: EnderecoPresenca[] }) {
    useThemeRevision();
    const insets = useSafeAreaInsets();
    const resource = useRemoteResource(`alteracao-minha:${viagemId}`, signal => consultarMinhaAlteracao(viagemId, signal), 10000);
    const [acao, setAcao] = useState<Acao | null>(null);
    const [endereco, setEndereco] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [feedback, setFeedback] = useState('');
    const pending = useRef(false), mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

    const data = resource.data, pedido = data?.solicitacao;
    const pendente = pedido?.estado === 'PENDENTE';
    const sentido = data?.sentido === 'VOLTA' ? 'volta' : 'ida';
    const podeCancelar = data?.podeCancelarPresenca === true && !pendente;
    const podeAlterar = data?.habilitada === true && !pendente;
    const podePlanejar = data?.podePlanejarVolta === true && !pendente;
    const bloqueado = busy || !!resource.error || !data;
    const status = pendente
        ? pedido.cancelamento ? 'Cancelamento aguardando motorista.' : 'Pedido aguardando motorista.'
        : pedido?.estado === 'APROVADA' && pedido.cancelamento ? 'Presença cancelada na ' + sentido + '.'
        : pedido?.estado === 'APROVADA' ? 'Pedido aprovado.'
        : pedido?.estado === 'RECUSADA' ? 'Pedido recusado.' : '';

    const abrir = (nova: Acao) => {
        if (bloqueado || pending.current) return;
        setEndereco(nova === 'volta' ? data?.enderecoVoltaPlanejadoId ?? null : null);
        setFeedback(''); setAcao(nova);
    };
    const fechar = () => { if (!pending.current) { setAcao(null); setEndereco(null); setFeedback(''); } };
    const executar = async (operacao: () => Promise<unknown>, mensagem: string) => {
        if (pending.current || bloqueado) return;
        pending.current = true; setBusy(true); setFeedback('');
        try {
            await operacao();
            if (mounted.current) { setAcao(null); setEndereco(null); setFeedback(mensagem); }
        } catch (e) { if (mounted.current) setFeedback(errorMessage(e)); }
        finally { pending.current = false; if (mounted.current) { setBusy(false); resource.reload(); } }
    };
    const link = (titulo: string, destino: Acao) => (
        <Pressable accessibilityRole="button" accessibilityLabel={titulo} accessibilityState={{ disabled: bloqueado }} disabled={bloqueado}
            onPress={() => abrir(destino)} style={styles.link}>
            <Text style={[styles.linkText, bloqueado && styles.disabled]}>{titulo}</Text>
        </Pressable>
    );

    return <View style={styles.container}>
        {!!resource.error && !acao && <>
            <Text style={styles.caption}>{resource.error}</Text>
            <ActionButton title="Tentar novamente" disabled={busy} onPress={resource.reload}/>
        </>}
        {!resource.data && !resource.error && <ActivityIndicator accessibilityLabel="Consultando presença" color={theme.colors.primary}/>}
        {resource.data && !data && <Text style={styles.caption}>Alteração indisponível nesta viagem.</Text>}
        {!!feedback && !acao && <Text accessibilityLiveRegion="polite" style={styles.caption}>{feedback}</Text>}
        {data && <>
            {!!status && <Text accessibilityLiveRegion="polite" style={styles.caption}>{status}</Text>}
            {pendente && pedido && <>
                {pedido.cancelamento && <Text style={styles.caption}>Sua presença continua confirmada até a aprovação.</Text>}
                <ActionButton title="Retirar pedido" busy={busy && !acao} disabled={bloqueado}
                    onPress={() => void executar(() => cancelarAlteracao(viagemId, pedido.id), 'Pedido retirado.')}/>
            </>}
            {podeCancelar && <ActionButton title={'Não vou na ' + sentido} variant="danger" disabled={bloqueado} onPress={() => abrir('cancelar')}/>}
            {!podeCancelar && podeAlterar && <ActionButton title={'Vou na ' + sentido} variant="primary" disabled={bloqueado} onPress={() => abrir('atual')}/>}
            {podeCancelar && podeAlterar && link('Mudar endereço da ' + sentido, 'atual')}
            {podePlanejar && link(data.enderecoVoltaPlanejadoId == null ? 'Confirmar volta' : 'Mudar endereço da volta', 'volta')}
            {!pendente && !podeCancelar && !podeAlterar && !podePlanejar && <Text style={styles.caption}>{data.motivo || 'Alteração indisponível nesta viagem.'}</Text>}
        </>}
        {acao && <AppModal visible transparent animationType="slide" onRequestClose={fechar}>
            <View style={[styles.overlay, { paddingTop: insets.top + 12 }]}>
                <View style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
                    <Text accessibilityRole="header" style={styles.title}>{acao === 'cancelar' ? 'Não vai na ' + sentido + '?' : acao === 'volta' ? 'Endereço da volta' : sentido === 'ida' ? 'Endereço de embarque' : 'Endereço de desembarque'}</Text>
                    <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                        {!!resource.error && <><Text style={styles.caption}>{resource.error}</Text><ActionButton title="Tentar novamente" disabled={busy} onPress={resource.reload}/></>}
                        {!!feedback && <Text accessibilityLiveRegion="polite" style={styles.caption}>{feedback}</Text>}
                        {acao === 'cancelar' ? <>
                            <Text style={styles.caption}>O motorista precisa aprovar. A presença do outro sentido será mantida.</Text>
                            <ActionButton title="Confirmar cancelamento" variant="danger" busy={busy} disabled={bloqueado || !podeCancelar}
                                onPress={() => void executar(() => solicitarCancelamentoPresenca(viagemId), 'Cancelamento solicitado.')}/>
                        </> : <>
                            {acao === 'atual' && <Text style={styles.caption}>O motorista precisa aprovar o pedido.</Text>}
                            {!enderecos.length && <Text style={styles.caption}>Cadastre um endereço no perfil.</Text>}
                            {enderecos.map(e => <Choice key={e.id} label={e.apelido || e.rua || 'Endereço cadastrado'}
                                description={[e.rua, e.numero, e.bairro].filter(Boolean).join(' · ')} selected={endereco === e.id} disabled={bloqueado} onPress={() => setEndereco(e.id)}/>)}
                            <ActionButton title={acao === 'volta' ? 'Salvar volta' : 'Enviar pedido'} variant="primary" busy={busy}
                                disabled={bloqueado || endereco === null || !enderecos.some(e => e.id === endereco) || (acao === 'atual' ? !podeAlterar : !podePlanejar || endereco === data?.enderecoVoltaPlanejadoId)}
                                onPress={() => { if (endereco !== null) void executar(() => acao === 'atual' ? solicitarAlteracao(viagemId, endereco) : planejarVoltaDuranteIda(viagemId, endereco), acao === 'atual' ? 'Pedido enviado.' : 'Volta confirmada.'); }}/>
                        </>}
                        <ActionButton title="Voltar" disabled={busy} onPress={fechar}/>
                    </ScrollView>
                </View>
            </View>
        </AppModal>}
    </View>;
}

const styles = themedStyles(() => StyleSheet.create({
    container: { gap: 6 },
    overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: theme.colors.map.overlay },
    sheet: { backgroundColor: theme.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 20, maxHeight: '100%', width: '100%', maxWidth: 560, alignSelf: 'center' },
    title: { fontSize: 19, fontWeight: '700', color: theme.colors.text, marginBottom: 12 },
    content: { gap: 10, paddingBottom: 8 },
    caption: { color: theme.colors.textLight, fontSize: 13, lineHeight: 19 },
    link: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
    linkText: { color: theme.colors.primary, fontSize: 14, fontWeight: '600', textAlign: 'center' },
    disabled: { opacity: 0.45 },
}));
