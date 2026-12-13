import { EditorOrdemInline } from '../components/EditorOrdemRoteiro';
import { themedStyles } from '../styles/themedStyles';
import { useThemeRevision } from '../hooks/useThemeRevision';
﻿import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, Text, Pressable, View, TextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { apiAccountUid } from '../config/api';
import { useRemoteResource } from '../hooks/useRemoteResource';
import { consultarOperacao, alterarEstadoOperacional, confirmarIndisponibilidadeOperacao, mensagemErroOperacao, rotulosEstado, type RegistroOperacional, type EstadoOperacional } from '../services/operacoes';
import { AsyncState } from '../components/AsyncState';
import { RastreamentoViagem } from '../components/RastreamentoViagem';
import { theme } from '../styles/theme';
import { buscarExecucaoExcursao } from '../services/excursoes';
import { RoteiroExecucaoExcursao } from '../components/excursoes/RoteiroExecucaoExcursao';

export default function ControleViagem() {
    useThemeRevision();
    const { tipo, id, excursaoId, finalidade, turmaId } = useLocalSearchParams<{ tipo: string; id: string; excursaoId?:string; finalidade?:string; turmaId?:string }>();
    const { user } = useAuth();
    return <Painel key={`${user.id}:${tipo}:${id}:${turmaId??''}`} tipo={tipo} id={id} turmaId={turmaId} excursaoId={excursaoId} finalidade={finalidade} motorista={user.tipo === 'MOTORISTA'} />;
}
type Acao = { registro: RegistroOperacional; estado: EstadoOperacional; correcao: boolean };
export function Painel({ tipo, id, motorista, excursaoId, finalidade, turmaId }: { tipo: string; id: string; motorista: boolean; excursaoId?:string; finalidade?:string; turmaId?:string }) {
    useThemeRevision();
    const router = useRouter();
    const [indisponivel, setIndisponivel] = useState(false);
    const terminalRef = useRef(false);
    const escritaRef = useRef<AbortController|null>(null);
    const terminal = (e:unknown) => tipo==='VIAGEM' && (e as {resource?:string;resourceId?:string})?.resource==='viagem' &&
        (e as {resourceId?:string})?.resourceId===id;
    const invalidar = () => {
        if(!mounted.current || terminalRef.current) return;
        terminalRef.current=true;
        escritaRef.current?.abort();
        setIndisponivel(true);
        if(motorista) {const uid=apiAccountUid?.();void import('../services/navigationLocation').then(m=>m.pararPublicacaoNativa(tipo,id,uid)).catch(()=>{});}
        router.replace('/(tabs)/home');
    };
    const { data, error, reload } = useRemoteResource(indisponivel?false:`operacao:${tipo}:${id}:${motorista}`, async signal => {
        try { return await consultarOperacao(tipo, id, motorista, signal, turmaId); }
        catch (e) {
            // Preserva status, código e escopo mesmo ao contextualizar a mensagem.
            if(e instanceof Error){e.message=mensagemErroOperacao(e,'consulta');throw e;}
            throw Object.assign(new Error(mensagemErroOperacao(e,'consulta')), e);
        }
    }, 10000, undefined, {terminal,onTerminal:invalidar});
    const execucao=useRemoteResource(tipo==='EXCURSAO'&&motorista&&excursaoId?`snapshot-excursao:${excursaoId}:${id}`:false,signal=>buscarExecucaoExcursao(Number(excursaoId),Number(id),signal),10000);
    const [editandoOrdem, setEditandoOrdem] = useState(finalidade === 'editar-ordem');
    const [arrastando, setArrastando] = useState(false);
    const scrollControle = useRef<ScrollView>(null);
    const scrollY = useRef(0);
    const [finalizada,setFinalizada]=useState(false);
    const operacaoBloqueada=indisponivel||finalizada||(tipo==='EXCURSAO'&&motorista&&(!execucao.data||execucao.data.estado!=='EM_ANDAMENTO'));
    const [busy, setBusy] = useState(false), [feedback, setFeedback] = useState('');
    const [motivo, setMotivo] = useState(''), [confirmacao, setConfirmacao] = useState<Acao | null>(null);
    const [correcaoAberta, setCorrecaoAberta] = useState<number | null>(null);
    const [historicoAberto, setHistoricoAberto] = useState(false);
    const pending = useRef(false), mounted = useRef(true);
    const bloqueada=useRef(operacaoBloqueada);bloqueada.current=operacaoBloqueada;
    const aoFinalizar=useCallback(()=>{bloqueada.current=true;setFinalizada(true);setConfirmacao(null);},[]);
    useEffect(() => { mounted.current=true; return () => { mounted.current = false; escritaRef.current?.abort(); }; }, []);
    const alterar = async (acao: Acao) => {
        if (pending.current||bloqueada.current||terminalRef.current||editandoOrdem) return;
        pending.current = true; setBusy(true); setFeedback('');
        const controller=new AbortController(); escritaRef.current=controller;
        const vigente=()=>mounted.current && !terminalRef.current && escritaRef.current===controller && !controller.signal.aborted;
        try {
            await alterarEstadoOperacional(tipo, id, acao.registro, motorista, acao.estado, acao.correcao ? motivo.trim() : undefined,controller.signal);
            if (vigente()) { setFeedback('Confirmação recebida. Consultando o estado oficial…'); setMotivo(''); setCorrecaoAberta(null); }
        } catch (e) {
            if(vigente()){
                const erro=(e as {status?:number})?.status===404
                    ? await confirmarIndisponibilidadeOperacao(e,tipo,id,motorista,controller.signal,turmaId) : e;
                if(vigente()) {if(terminal(erro)) invalidar(); else setFeedback(mensagemErroOperacao(erro));}
            }
        } finally {
            if(vigente()) { setConfirmacao(null); reload(); setBusy(false); }
            if(escritaRef.current===controller) {escritaRef.current=null;pending.current=false;}
        }
    };
    const solicitar = (registro: RegistroOperacional, estado: EstadoOperacional, correcao = false) => {
        if(bloqueada.current || terminalRef.current || pending.current || editandoOrdem)return;
        const acao = { registro, estado, correcao };
        if (estado === 'EMBARCADO') void alterar(acao); else setConfirmacao(acao);
    };
    const voltaPrivada = motorista && tipo === 'VIAGEM' && !!data && 'registros' in data && data.modalidade === 'PRIVADA' && data.sentido === 'VOLTA';
    const registros = data ? ('registros' in data ? [...data.registros].sort((a,b) => a.ordem - b.ordem) : [data]) : [];
    const botao = (titulo: string, onPress: () => void, disabled = false) => <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} style={[styles.button, (disabled || busy) && styles.disabled]} onPress={onPress}><Text style={styles.buttonText}>{titulo}</Text></Pressable>;
    const acaoOperacional=(titulo:string,onPress:()=>void,disabled=false)=>botao(titulo,onPress,disabled||operacaoBloqueada||editandoOrdem);
    // O motorista precisa ver as pendências reais, não uma grade de ações inválidas.
    // A tela individual do passageiro e o controle de excursão mantêm seus fluxos.
    if (motorista && tipo === 'VIAGEM') {
        const operacao = data && 'registros' in data ? data : null;
        const naVan = registros.filter(r => r.estado === 'EMBARCADO');
        const aguardando = registros.filter(r => r.estado === 'AGUARDANDO');
        const resolvidos = registros.filter(r => r.estado === 'DESEMBARCADO' || r.estado === 'NAO_EMBARCOU');
        const cancelamento = finalidade === 'cancelar';
        const pendentes = voltaPrivada ? [...aguardando, ...naVan].sort((a,b) => a.ordem - b.ordem) : aguardando;
        const quantidadeNaVan = Math.max(naVan.length, operacao?.contadores.naVan ?? 0);
        const acaoPendente = (r: RegistroOperacional, estado: EstadoOperacional, correcao = false) => {
            if (!operacaoBloqueada && !pending.current && !editandoOrdem) setConfirmacao({ registro: r, estado, correcao });
        };
        const linha = (r: RegistroOperacional, posicao = r.ordem, alca?: ReactNode) => {
            const corrigindo = correcaoAberta === r.id;
            const acao = confirmacao?.registro.id === r.id ? confirmacao : null;
            const indisponivel = operacaoBloqueada || busy || !!confirmacao || editandoOrdem;
            const primeira = !editandoOrdem && !cancelamento && !operacaoBloqueada && pendentes[0]?.id === r.id;
            const resolvido = r.estado === 'DESEMBARCADO' || r.estado === 'NAO_EMBARCOU';
            return <View key={r.id} style={[styles.driverCard, primeira && styles.driverCardNext, editandoOrdem && styles.driverCardEditing]}>
                <View style={styles.driverRow}>
                    {posicao > 0 && <View style={[styles.driverNumber, primeira && styles.driverNumberNext]}>
                        <Text accessibilityLabel={`Parada ${posicao}`} style={[styles.driverNumberText, primeira && styles.driverNumberTextNext]}>{posicao}</Text>
                    </View>}
                    <View style={styles.driverFlex}>
                        {primeira && <Text style={styles.driverNextLabel}>PRIMEIRA PENDÊNCIA</Text>}
                        <Text style={styles.driverName}>{r.nome}</Text>
                        <View style={styles.driverStatus}>
                            <View style={[styles.driverStatusDot, (r.estado === 'EMBARCADO' || r.estado === 'DESEMBARCADO') && {backgroundColor:theme.colors.success}, r.estado === 'NAO_EMBARCOU' && {backgroundColor:theme.colors.textLight}]} />
                            <Text style={styles.driverSecondary}>
                                {voltaPrivada && !resolvido ? 'Desembarque pendente' : rotulosEstado[r.estado]}
                            </Text>
                        </View>
                    </View>
                    {alca}
                    {!editandoOrdem && !operacaoBloqueada && <Pressable accessibilityRole="button" accessibilityLabel={`Corrigir registro de ${r.nome}`}
                        disabled={busy || !!confirmacao || editandoOrdem} onPress={() => { setCorrecaoAberta(corrigindo ? null : r.id); setMotivo(''); }}
                        style={styles.driverGear}>
                        <Ionicons name="ellipsis-horizontal" size={22} color={theme.colors.textLight} />
                    </Pressable>}
                </View>
                {!editandoOrdem && !acao && !corrigindo && !operacaoBloqueada && <>
                    {r.estado === 'EMBARCADO' && acaoOperacional('Confirmar desembarque', () => acaoPendente(r, 'DESEMBARCADO'), indisponivel)}
                    {r.estado === 'AGUARDANDO' && !cancelamento && <View style={styles.driverActions}>
                        <Pressable accessibilityRole="button" accessibilityLabel={voltaPrivada ? 'Confirmar desembarque' : 'Confirmar embarque'}
                            disabled={indisponivel} style={[styles.button, styles.driverPrimary, styles.driverFlex, indisponivel && styles.disabled]}
                            onPress={() => voltaPrivada ? acaoPendente(r, 'DESEMBARCADO') : solicitar(r, 'EMBARCADO')}>
                            <Text style={[styles.buttonText, styles.driverActionText]}>{voltaPrivada ? 'Confirmar desembarque' : 'Confirmar embarque'}</Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" disabled={indisponivel} style={[styles.driverOutline, indisponivel && styles.disabled]}
                            onPress={() => acaoPendente(r, 'NAO_EMBARCOU')}><Text style={styles.driverOutlineText}>Não embarcou</Text></Pressable>
                    </View>}
                </>}
                {!editandoOrdem && corrigindo && !acao && !operacaoBloqueada && <>
                    <Text style={styles.driverSecondary}>Use apenas para corrigir uma confirmação registrada por engano.</Text>
                    <TextInput style={styles.input} accessibilityLabel="Motivo da correção" placeholder="Motivo da correção" placeholderTextColor={theme.colors.textLight}
                        value={motivo} maxLength={500} onChangeText={setMotivo} editable={!busy && !confirmacao} />
                    {r.estado !== 'AGUARDANDO' && acaoOperacional('Corrigir para aguardando', () => acaoPendente(r, 'AGUARDANDO', true), !motivo.trim() || !!confirmacao)}
                    <Pressable accessibilityRole="button" onPress={() => { setCorrecaoAberta(null); setMotivo(''); }} style={styles.driverOutline}><Text style={styles.driverOutlineText}>Fechar correção</Text></Pressable>
                </>}
                {acao && <View style={styles.driverConfirm} accessibilityLiveRegion="polite">
                    <Text style={styles.driverName}>{acao.estado === 'DESEMBARCADO' ? 'O passageiro já saiu da van?' : acao.estado === 'NAO_EMBARCOU' ? 'O passageiro não embarcou?' : 'Confirma a correção do registro?'}</Text>
                    <Text style={styles.driverSecondary}>{acao.correcao ? `Motivo: ${motivo}` : 'Registre apenas o que aconteceu nesta viagem.'}</Text>
                    <View style={styles.driverActions}>
                        <Pressable accessibilityRole="button" disabled={busy || operacaoBloqueada} style={[styles.button, styles.driverFlex, (busy || operacaoBloqueada) && styles.disabled]}
                            onPress={() => void alterar(acao)}><Text style={styles.buttonText}>{busy ? 'Confirmando…' : 'Sim, confirmar'}</Text></Pressable>
                        <Pressable accessibilityRole="button" disabled={busy} style={styles.driverOutline} onPress={() => setConfirmacao(null)}><Text style={styles.driverOutlineText}>Voltar</Text></Pressable>
                    </View>
                </View>}
            </View>;
        };
        return <SafeAreaView style={styles.screen}>
            <View style={styles.driverHeader}>
                <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()} style={styles.driverGear}>
                    <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
                </Pressable>
                <View style={styles.driverFlex}>
                    <Text accessibilityRole="header" style={styles.driverTitle}>Controle da viagem</Text>
                    <Text style={styles.driverSecondary}>Viagem #{id}{operacao?.sentido ? ` · ${operacao.sentido === 'VOLTA' ? 'Volta' : 'Ida'}` : ''}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel="Atualizar passageiros" onPress={reload} disabled={busy || editandoOrdem} style={styles.driverGear}>
                    <Ionicons name="refresh-outline" size={22} color={theme.colors.text} />
                </Pressable>
            </View>
            <ScrollView ref={scrollControle} scrollEnabled={!arrastando}
                onScroll={e => { scrollY.current = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
                contentContainerStyle={styles.driverContent} keyboardShouldPersistTaps="handled">
            {!!feedback && <View style={styles.driverFeedback}><Text accessibilityLiveRegion="polite" style={styles.driverSecondary}>{feedback}</Text></View>}
            {error ? <AsyncState message={error} onRetry={indisponivel?undefined:reload} /> : !operacao ? <AsyncState loading /> : <>
                <View style={styles.driverSummary}>
                    {([['Na van', quantidadeNaVan, 'people-outline'], ['Pendentes', voltaPrivada ? pendentes.length : aguardando.length, 'time-outline'], ['Desembarcados', operacao.contadores.desembarcados, 'checkmark-circle-outline']] as const).map(([label,total,icone]) => (
                        <View key={label} style={styles.driverStat} accessible accessibilityLabel={`${label}: ${total}`}>
                            <Ionicons name={icone} size={18} color={label === 'Desembarcados' ? theme.colors.success : theme.colors.textLight}/>
                            <Text style={styles.driverStatValue}>{total}</Text>
                            <Text style={styles.driverStatLabel}>{label}</Text>
                        </View>
                    ))}
                </View>
                {!operacaoBloqueada && (operacao.alteracoesPendentes ?? 0) > 0 && <View style={styles.driverNotice}>
                    <Text style={styles.driverNoticeTitle}>{operacao.alteracoesPendentes} pedido(s) de mudança</Text>
                    <Text style={styles.driverSecondary}>Volte ao mapa da viagem com a van parada para analisar os pedidos de presença ou endereço. O GPS precisa estar atualizado.</Text>
                </View>}
                {(operacaoBloqueada || cancelamento) && <View style={styles.driverNotice}>
                    <Text style={styles.driverNoticeTitle}>{operacaoBloqueada ? 'Viagem encerrada' : quantidadeNaVan > 0 ? 'Desembarques necessários' : 'Cancelamento disponível'}</Text>
                    <Text style={styles.driverSecondary}>{operacaoBloqueada ? 'Os registros estão disponíveis para consulta.' :
                        quantidadeNaVan > 0 ? 'O cancelamento fica bloqueado até confirmar a saída real de todos os passageiros.' : 'Volte à tela inicial para cancelar a viagem.'}</Text>
                    {!operacaoBloqueada && cancelamento && quantidadeNaVan === 0 && botao('Voltar para cancelar a viagem', () => router.back(), busy || !!confirmacao)}
                </View>}
                {!cancelamento && (!!pendentes.length || editandoOrdem) && <>
                    <View style={styles.driverSectionRow}>
                        <View style={styles.driverFlex}>
                            <Text accessibilityRole="header" style={styles.driverSection}>{voltaPrivada ? 'Entregas pendentes' : 'Embarques pendentes'}</Text>
                            <Text style={styles.driverSecondary}>{pendentes.length} {pendentes.length === 1 ? 'passageiro' : 'passageiros'} · {editandoOrdem ? 'Editando sequência' : 'Ordem da rota'}</Text>
                        </View>
                        {!operacaoBloqueada && !editandoOrdem && <Pressable accessibilityRole="button" accessibilityLabel="Editar ordem das paradas"
                            disabled={busy || !!confirmacao} style={[styles.driverEdit, (busy || !!confirmacao) && styles.disabled]}
                            onPress={() => { setCorrecaoAberta(null); setConfirmacao(null); setEditandoOrdem(true); }}>
                            <Ionicons name="reorder-three" size={21} color={theme.colors.text}/>
                            <Text style={styles.driverOutlineText}>Reordenar</Text>
                        </Pressable>}
                    </View>
                    {editandoOrdem && !operacaoBloqueada ? <EditorOrdemInline path={`/operacoes/VIAGEM/${id}/ordem`}
                        registros={pendentes} renderCartao={linha} scroll={scrollControle} scrollY={scrollY}
                        onDrag={setArrastando} onClose={() => setEditandoOrdem(false)}
                        onSaved={reload} /> : pendentes.map(r => linha(r))}
                </>}
                {!!naVan.length && (!voltaPrivada || cancelamento) && <>
                    <View style={styles.driverSectionRow}>
                        <View style={styles.driverFlex}>
                            <Text accessibilityRole="header" style={styles.driverSection}>{cancelamento ? 'Desembarques necessários' : 'Passageiros na van'}</Text>
                            <Text style={styles.driverSecondary}>Confirme o desembarque somente após a saída.</Text>
                        </View>
                    </View>
                    {naVan.map(r => linha(r))}
                </>}
                {!cancelamento && !operacaoBloqueada && !pendentes.length && !editandoOrdem &&
                    <View style={styles.driverNotice}><Text style={styles.driverNoticeTitle}>Nenhuma parada de passageiro pendente</Text>
                        <Text style={styles.driverSecondary}>{operacao.sentido === 'IDA' ? 'A ida ainda exige chegar ao destino.' : 'Siga até o destino final da viagem.'}</Text>
                    </View>}
                {cancelamento && !!aguardando.length && <Text style={styles.driverSecondary}>{aguardando.length} aguardando não bloqueiam o cancelamento.</Text>}
                {!!resolvidos.length && <>
                    <Pressable accessibilityRole="button" accessibilityState={{expanded: historicoAberto}} onPress={() => setHistoricoAberto(v => !v)} style={styles.driverHistory}>
                        <Text style={styles.driverSection}>Registros concluídos ({resolvidos.length})</Text>
                        <Ionicons name={historicoAberto ? 'chevron-up' : 'chevron-down'} color={theme.colors.textLight} size={20} />
                    </Pressable>
                    {historicoAberto && resolvidos.map(r => linha(r))}
                </>}
                {!registros.length && <AsyncState status="empty" title="Nenhum passageiro nesta operação" />}
            </>}
            {!indisponivel && <RastreamentoViagem key={`${tipo}:${id}`} tipo={tipo} id={id} motorista={motorista} somenteEstado onFinalizada={aoFinalizar} onIndisponivel={invalidar} />}
        </ScrollView></SafeAreaView>;
    }
    return <SafeAreaView style={styles.screen}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {botao('Voltar', () => router.back())}
        <Text style={styles.title} accessibilityRole="header">Controle da viagem</Text>
        <Text style={{ color: theme.colors.text }}>{tipo === 'EXCURSAO' ? 'Excursão' : 'Viagem'} #{id}{data && 'sentido' in data ? ` · ${data.sentido}` : ''}</Text>
        <Text style={{ color: theme.colors.text }}>{voltaPrivada ? 'Confirme apenas o desembarque ou a ausência de cada passageiro.' : 'GPS e presença planejada não confirmam embarque.'}</Text>
        <Text style={{ color: theme.colors.text }} accessibilityLiveRegion="polite">{feedback}</Text>
        {tipo==='EXCURSAO'&&motorista&&<>
            {!excursaoId&&<Text style={{ color: theme.colors.text }}>Reabra o controle pela excursão para consultar sua execução.</Text>}
            {!!excursaoId&&!execucao.data&&!execucao.error&&<AsyncState loading/>}
            {execucao.error&&<AsyncState message={execucao.error} onRetry={execucao.reload}/>}
            {execucao.data&&<><Text style={{ color: theme.colors.text }}>{execucao.data.estado==='EM_ANDAMENTO'?'Execução em andamento':execucao.data.estado==='FINALIZADA'?'Execução finalizada':'Execução cancelada'}</Text><RoteiroExecucaoExcursao execucao={execucao.data}/></>}
        </>}
        {error ? <AsyncState message={error} onRetry={indisponivel?undefined:reload} /> : !data ? <AsyncState loading /> : <>
            {'contadores' in data && <View style={styles.counters}>{([
                ['Esperados', data.contadores.esperados], [voltaPrivada ? 'Desembarques pendentes' : 'Aguardando', data.contadores.aguardando], ['Na van', data.contadores.naVan],
                ['Não embarcaram', data.contadores.naoEmbarcaram], ['Desembarcados', data.contadores.desembarcados],
            ] as const).map(([label, total]) => <View key={label} style={styles.counter} accessible accessibilityLabel={`${label}: ${total}`}><Text style={styles.total}>{total}</Text><Text style={{ color: theme.colors.text }}>{label}</Text></View>)}</View>}
            <Text style={{ color: theme.colors.text }}>A lista segue a ordem planejada; passageiros aguardando estão destacados.</Text>
            {motorista && <TextInput style={styles.input} accessibilityLabel="Motivo da correção" placeholder="Motivo obrigatório para corrigir" placeholderTextColor={theme.colors.textLight} value={motivo} maxLength={500} onChangeText={setMotivo} editable={!busy && !confirmacao} />}
            {confirmacao && <View style={styles.confirmation} accessibilityLiveRegion="polite">
                <Text style={{ color: theme.colors.text }} accessibilityRole="header">Confirmar {rotulosEstado[confirmacao.estado].toLowerCase()}?</Text>
                <Text style={{ color: theme.colors.text }}>{motorista ? confirmacao.registro.nome : 'Seu registro'}{confirmacao.correcao ? ` · Correção auditada: ${motivo}` : ''}. Confirme apenas o que ocorreu nesta viagem.</Text>
                {acaoOperacional('Confirmar alteração', () => void alterar(confirmacao))}{botao('Cancelar alteração', () => setConfirmacao(null))}
            </View>}
            {!registros.length && <AsyncState status="empty" title="Nenhum passageiro nesta operação" />}
            {registros.map(r => <View key={r.id} style={[styles.card, r.estado === 'AGUARDANDO' && styles.waiting]}>
                <Text style={styles.name} accessibilityRole="header">{motorista ? r.nome : 'Meu embarque'}</Text>
                <Text style={styles.state}>{voltaPrivada && r.estado === 'AGUARDANDO' ? 'Desembarque pendente' : rotulosEstado[r.estado] || 'Estado indisponível'}</Text>
                {motorista && <Text style={{ color: theme.colors.text }}>Ordem planejada: {r.ordem}</Text>}
                <Text style={{ color: theme.colors.text }}>Confirmado por: {r.autor || 'Ainda sem confirmação'}</Text>
                {r.atualizadoEm && <Text style={{ color: theme.colors.text }}>{new Date(r.atualizadoEm).toLocaleString('pt-BR')}</Text>}
                {!voltaPrivada && acaoOperacional(motorista ? 'Confirmar embarque' : 'Embarquei', () => solicitar(r, 'EMBARCADO'), r.estado !== 'AGUARDANDO' || !!confirmacao)}
                {acaoOperacional(motorista ? 'Confirmar desembarque' : 'Desembarquei', () => solicitar(r, 'DESEMBARCADO'), (r.estado !== 'EMBARCADO' && !(voltaPrivada && r.estado === 'AGUARDANDO')) || !!confirmacao)}
                {motorista ? <>
                    {acaoOperacional('Não embarcou', () => solicitar(r, 'NAO_EMBARCOU'), r.estado !== 'AGUARDANDO' || !!confirmacao)}
                    {acaoOperacional('Corrigir para aguardando', () => solicitar(r, 'AGUARDANDO', true), !motivo.trim() || !!confirmacao)}
                </> : <Text style={{ color: theme.colors.text }}>Em caso de toque acidental, peça uma correção ao motorista.</Text>}
            </View>)}
        </>}
        {!indisponivel && (tipo === 'VIAGEM' || motorista) && <RastreamentoViagem key={`${tipo}:${id}`} tipo={tipo} id={id} motorista={motorista} onFinalizada={aoFinalizar} onIndisponivel={invalidar} />}
    </ScrollView></SafeAreaView>;
}
const styles = themedStyles(() => StyleSheet.create({
    driverContent: { width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 12, gap: 10, paddingBottom: 32 },
    driverHeader: { width: '100%', maxWidth: 960, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border, backgroundColor: theme.colors.background },
    driverTitle: { fontSize: 21, fontWeight: '700', color: theme.colors.text },
    driverFeedback: { padding: 10, borderRadius: 10, backgroundColor: theme.colors.subtle },
    driverSectionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
    driverEdit: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, backgroundColor: theme.colors.surface },
    driverFlex: { flex: 1, minWidth: 0 },
    driverGear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    driverNotice: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: 14, padding: 14, gap: 8, backgroundColor: theme.colors.surface },
    driverNoticeTitle: { color: theme.colors.text, fontWeight: '800', fontSize: 17 },
    driverSecondary: { color: theme.colors.textLight, fontSize: 13, lineHeight: 19 },
    driverSummary: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    driverStat: { flex: 1, minWidth: 88, paddingHorizontal: 10, paddingVertical: 9, gap: 2, borderRadius: 12, backgroundColor: theme.colors.surface },
    driverStatValue: { fontSize: 23, fontWeight: '700', color: theme.colors.text, fontVariant: ['tabular-nums'] },
    driverStatLabel: { color: theme.colors.textLight, fontSize: 12 },
    driverSection: { color: theme.colors.text, fontSize: 16, fontWeight: '700' },
    driverCard: { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1, borderRadius: 14, padding: 10, gap: 6 },
    driverCardNext: { borderColor: theme.colors.primary },
    driverCardEditing: { paddingVertical: 8 },
    driverRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    driverNumber: { minWidth: 36, height: 36, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.subtle },
    driverNumberNext: { backgroundColor: theme.colors.primary },
    driverNumberText: { fontSize: 15, fontWeight: '700', color: theme.colors.text, fontVariant: ['tabular-nums'] },
    driverNumberTextNext: { color: theme.colors.surface },
    driverNextLabel: { color: theme.colors.textLight, fontSize: 10, fontWeight: '700', letterSpacing: 0.5, marginBottom: 2 },
    driverStatus: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    driverStatusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.colors.secondary },
    driverPrimary: { minHeight: 48, paddingHorizontal: 8, paddingVertical: 8 },
    driverActionText: { fontSize: 14 },
    driverName: { fontSize: 16, fontWeight: '700', color: theme.colors.text },
    driverActions: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
    driverOutline: { minHeight: 48, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center', borderRadius: 8, borderWidth: 1, borderColor: theme.colors.border },
    driverOutlineText: { color: theme.colors.text, fontSize: 13, fontWeight: '600' },
    driverConfirm: { gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: theme.colors.border },
    driverHistory: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 },
    screen: { flex: 1, backgroundColor: theme.colors.background }, content: { padding: 16, gap: 12, paddingBottom: 32 },
    title: { fontSize: 24, fontWeight: '700', color: theme.colors.text }, counters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    counter: { flexGrow: 1, flexBasis: '45%', padding: 16, backgroundColor: theme.colors.surface, borderRadius: 12 },
    total: { fontSize: 28, fontWeight: '700', color: theme.colors.primary },
    card: { padding: 16, gap: 10, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, backgroundColor: theme.colors.surface },
    waiting: { borderLeftWidth: 5, borderLeftColor: theme.colors.primary }, name: { fontSize: 20, fontWeight: '700', color: theme.colors.text },
    state: { fontSize: 18, fontWeight: '600', color: theme.colors.text },
    input: { minHeight: 52, borderWidth: 1, borderColor: theme.colors.border, padding: 12, borderRadius: 8, color: theme.colors.text, backgroundColor: theme.colors.surface },
    confirmation: { padding: 16, gap: 12, borderWidth: 2, borderColor: theme.colors.primary, borderRadius: 12 },
    button: { minHeight: 52, padding: 12, justifyContent: 'center', alignItems: 'center', borderRadius: 8, backgroundColor: theme.colors.primary },
    buttonText: { color: theme.colors.surface, fontSize: 16, fontWeight: '600', textAlign: 'center' }, disabled: { opacity: 0.45 },
}));
