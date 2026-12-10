import { themedStyles } from '../../styles/themedStyles';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { theme } from '../../styles/theme';
import { acaoAlternarCamera, type ModoCamera } from '../../services/cameraNavegacao';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DeslizarConfirmacao } from './DeslizarConfirmacao';

type AcaoPrincipal = {
    label: string;
    onPress: () => void | Promise<void>;
    disabled?: boolean;
    deslize?: string;
    chave?: string;
    processando?: boolean;
};

type ControlesViagemProps = {
    distanciaRestante: number | null;
    etaMinutos: number | null;
    distanciaProximaParada?: number | null;
    etaProximaParadaMinutos?: number | null;
    viagemAtiva: boolean;
    onIniciarViagem: () => void;
    onEncerrarViagem: () => void;
    encerrando?: boolean;
    desembarqueColetivo?: boolean;
    onCentralizar?: () => void;
    onAlternarCamera?: () => void;
    modoCamera?: ModoCamera;
    onZoomIn?: () => void;
    onZoomOut?: () => void;
    velocidadeAtual?: number;
    onRecalcularTrajeto?: () => void;
    recalculandoTrajeto?: boolean;
    destacarRecalculo?: boolean;
    recalculoDesabilitado?: boolean;
    acaoPrincipal?: AcaoPrincipal;
    onConfigurarParada?: () => void;
    inicioPaisagem?: number;
    onMedirPainel?: (altura: number) => void;
};

export function ControlesViagem({
    distanciaRestante, etaMinutos, distanciaProximaParada = null, etaProximaParadaMinutos = null, viagemAtiva, onIniciarViagem, onEncerrarViagem,
    encerrando = false, desembarqueColetivo = false, onCentralizar, onZoomIn, onZoomOut,
    onAlternarCamera, modoCamera = 'ACOMPANHAMENTO', velocidadeAtual, acaoPrincipal, onConfigurarParada, inicioPaisagem, onMedirPainel,
    onRecalcularTrajeto, recalculandoTrajeto = false, destacarRecalculo = false, recalculoDesabilitado = false,
}: ControlesViagemProps) {
    useThemeRevision();
    const acaoCamera = acaoAlternarCamera(modoCamera);
    const insets = useSafeAreaInsets();
    const paisagem = inicioPaisagem !== undefined;
    const parcial = distanciaRestante === null && distanciaProximaParada !== null && Number.isFinite(distanciaProximaParada);
    const eta = parcial ? etaProximaParadaMinutos : etaMinutos;
    const etaValida = eta !== null && Number.isFinite(eta) && eta >= 0;
    const minutos = etaValida ? Math.round(eta!) : null;
    const chegada = minutos !== null ? new Date(Date.now() + minutos * 60000) : null;
    const horario = chegada ? `${String(chegada.getHours()).padStart(2, '0')}:${String(chegada.getMinutes()).padStart(2, '0')}` : '—';
    const distanciaExibida = parcial ? distanciaProximaParada : distanciaRestante;
    const distancia = distanciaExibida !== null && Number.isFinite(distanciaExibida)
        ? `${(Math.max(0, distanciaExibida) / 1000).toFixed(1).replace('.', ',')} ${parcial ? 'km até próxima parada' : 'km restantes'}` : 'Distância indisponível';
    const acaoParada = viagemAtiva ? acaoPrincipal : undefined;
    const exibirRecalculo = viagemAtiva && !!onRecalcularTrajeto;
    const bloquearRecalculo = recalculandoTrajeto || recalculoDesabilitado || encerrando;
    const labelEncerrar = encerrando ? 'Encerrando…' : 'Encerrar viagem';
    const dicaEncerrar = desembarqueColetivo ? 'Confirme que todos desembarcaram. Quem ainda aguarda será registrado como não embarcou.' : undefined;

    return (
        <View pointerEvents="box-none" style={[styles.rodape, {
            left: inicioPaisagem ?? 0, right: paisagem ? insets.right : 0, gap: paisagem ? 4 : 10,
        }]}>
            <View pointerEvents="box-none" style={[styles.controlesFlutuantes, paisagem && styles.flutuantesPaisagem]}>
                <View pointerEvents="box-none" style={styles.colunaVelocidade}>
                    {exibirRecalculo && (
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Recalcular trajeto"
                            accessibilityHint="Solicita atualização do trajeto quando disponível"
                            accessibilityState={{ busy: recalculandoTrajeto, disabled: bloquearRecalculo }}
                            disabled={bloquearRecalculo} activeOpacity={0.75}
                            onPress={() => { if (!bloquearRecalculo) onRecalcularTrajeto?.(); }}
                            style={[styles.botaoMapa, styles.gps, styles.recalcular,
                                destacarRecalculo && styles.recalcularDestaque,
                                bloquearRecalculo && !recalculandoTrajeto && styles.desabilitado]}>
                            {recalculandoTrajeto
                                ? <ActivityIndicator size="small" color={destacarRecalculo ? theme.colors.map.dangerText : theme.colors.map.route} />
                                : <Ionicons name="refresh" size={24} color={destacarRecalculo ? theme.colors.map.dangerText : theme.colors.map.route} />}
                        </TouchableOpacity>
                    )}
                    {typeof velocidadeAtual === 'number' && Number.isFinite(velocidadeAtual) && (
                        <View style={styles.velocidade} accessibilityLabel={`${Math.max(0, Math.round(velocidadeAtual))} quilômetros por hora`}>
                            <Text style={styles.valorVelocidade}>{Math.max(0, Math.round(velocidadeAtual))}</Text>
                            <Text style={styles.unidade}>km/h</Text>
                        </View>
                    )}
                </View>
                <View style={styles.espaco} pointerEvents="none" />
                <View pointerEvents="box-none" style={[styles.colunaMapa, paisagem && styles.colunaPaisagem]}>
                    {(onZoomIn || onZoomOut) && (
                        <View style={[styles.zoom, paisagem && styles.zoomPaisagem]}>
                            {onZoomIn && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Aumentar zoom"
                                onPress={onZoomIn} activeOpacity={0.75} style={styles.botaoMapa}>
                                <Ionicons name="add" size={25} color={theme.colors.map.text} />
                            </TouchableOpacity>}
                            {onZoomIn && onZoomOut && <View style={[styles.divisor, paisagem && styles.divisorPaisagem]} />}
                            {onZoomOut && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Diminuir zoom"
                                onPress={onZoomOut} activeOpacity={0.75} style={styles.botaoMapa}>
                                <Ionicons name="remove" size={25} color={theme.colors.map.text} />
                            </TouchableOpacity>}
                        </View>
                    )}
                    {onAlternarCamera && <TouchableOpacity accessibilityRole="button" accessibilityLabel={acaoCamera.label}
                        accessibilityHint={modoCamera === 'ACOMPANHAMENTO' ? 'Enquadra o roteiro completo' : 'Retorna à câmera de navegação em 3D'}
                        onPress={onAlternarCamera} activeOpacity={0.75} style={[styles.botaoMapa, styles.gps, modoCamera !== 'ACOMPANHAMENTO' && styles.modoRetorno]}>
                        <Ionicons name={acaoCamera.icone} size={23} color={modoCamera === 'ACOMPANHAMENTO' ? theme.colors.map.text : theme.colors.map.actionText} />
                    </TouchableOpacity>}
                    {onCentralizar && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Centralizar na van" accessibilityState={{selected:modoCamera==='ACOMPANHAMENTO'}}
                        onPress={onCentralizar} activeOpacity={0.75} style={[styles.botaoMapa, styles.gps]}>
                        <Ionicons name="locate" size={23} color={theme.colors.map.text} />
                    </TouchableOpacity>}
                </View>
            </View>
            <View onLayout={onMedirPainel ? event => onMedirPainel(Math.max(0, Math.ceil(event.nativeEvent.layout.height) - insets.bottom)) : undefined}
                style={[styles.painel, { paddingBottom: insets.bottom + 6 }, paisagem && styles.painelPaisagem]}>
                <View style={styles.metricas}>
                    <View style={styles.espaco}>
                        <Text style={styles.tempo}>{minutos !== null ? `${minutos} min` : '—'}</Text>
                        <Text style={styles.secundario}>{distancia}</Text>
                    </View>
                    <View style={styles.chegada}>
                        <Text style={styles.hora}>{horario}</Text>
                        <Text style={styles.secundario}>{parcial ? 'Chegada à próxima parada' : 'Chegada estimada'}</Text>
                    </View>
                    {onConfigurarParada && (
                        <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel="Configurações da parada"
                            onPress={onConfigurarParada}
                            disabled={encerrando}
                            style={styles.configurarParada}
                        >
                            <Ionicons
                                name="settings-outline"
                                size={22}
                                color={theme.colors.map.text}
                            />
                        </TouchableOpacity>
                    )}
                </View>

                {!viagemAtiva ? (
                    <TouchableOpacity accessibilityRole="button" onPress={onIniciarViagem}
                        activeOpacity={0.8} style={styles.primario}>
                        <Text style={styles.textoPrimario}>Iniciar viagem</Text>
                    </TouchableOpacity>
                ) : (
                    <View style={styles.acoesRodape}>
                        {acaoParada?.deslize ? <DeslizarConfirmacao key={acaoParada.chave} label={acaoParada.deslize} accessibilityLabel={acaoParada.label}
                            disabled={!!acaoParada.disabled || encerrando} processando={acaoParada.processando}
                            onConfirm={acaoParada.onPress}/> : acaoParada && <TouchableOpacity accessibilityRole="button" accessibilityLabel={acaoParada.label}
                            accessibilityState={{ disabled: !!acaoParada.disabled || encerrando }}
                            disabled={!!acaoParada.disabled || encerrando} onPress={acaoParada.onPress}
                            activeOpacity={0.8} style={[styles.primario, styles.acaoFlex, (acaoParada.disabled || encerrando) && styles.desabilitado]}>
                            <Text style={styles.textoPrimario}>{acaoParada.label}</Text>
                        </TouchableOpacity>}
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Encerrar viagem"
                            accessibilityHint={dicaEncerrar} accessibilityState={{ disabled: encerrando, busy: encerrando }}
                            disabled={encerrando} onPress={onEncerrarViagem} activeOpacity={0.8}
                            style={[styles.encerrar, acaoParada ? styles.encerrarCompacto : styles.encerrarPrincipal, encerrando && styles.desabilitado]}>
                            <Ionicons name="stop" size={16} color={theme.colors.map.dangerText} />
                            <Text style={styles.textoEncerrar}>{acaoParada && !encerrando ? 'Encerrar' : labelEncerrar}</Text>
                        </TouchableOpacity>
                    </View>
                )}
            </View>
        </View>
    );
}

const styles = themedStyles(() => StyleSheet.create({
    rodape: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 20, gap: 10 },
    controlesFlutuantes: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 14, gap: 10 },
    flutuantesPaisagem: { paddingHorizontal: 6, gap: 4, alignItems: 'center' },
    colunaPaisagem: { flexDirection: 'row', gap: 6 },
    zoomPaisagem: { flexDirection: 'row' },
    divisorPaisagem: { width: StyleSheet.hairlineWidth, height: 'auto', marginHorizontal: 0, marginVertical: 8 },
    painelPaisagem: { borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 6, paddingHorizontal: 8, gap: 4 },
    espaco: { flex: 1 },
    colunaMapa: { gap: 8 },
    zoom: { backgroundColor: theme.colors.map.surface, borderRadius: 15, overflow: 'hidden', elevation: 3 },
    divisor: { height: StyleSheet.hairlineWidth, backgroundColor: theme.colors.map.border, marginHorizontal: 10 },
    botaoMapa: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
    gps: { borderRadius: 24, backgroundColor: theme.colors.map.surface, elevation: 3 },
    modoRetorno: { backgroundColor: theme.colors.map.action },
    colunaVelocidade: { alignSelf: 'flex-end', alignItems: 'center', gap: 8 },
    recalcular: { borderWidth: 1, borderColor: theme.colors.map.border },
    recalcularDestaque: { backgroundColor: theme.colors.map.dangerSurface, borderColor: theme.colors.map.dangerText },
    velocidade: { width: 54, height: 54, borderRadius: 27, backgroundColor: theme.colors.map.surface, justifyContent: 'center', alignItems: 'center', elevation: 3 },
    valorVelocidade: { color: theme.colors.map.text, fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
    unidade: { color: theme.colors.map.textLight, fontSize: 10 },
    painel: { backgroundColor: theme.colors.map.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 10, paddingHorizontal: 12, gap: 6, elevation: 4 },
    configurarParada: {
        width: 44,
        height: 44,
        borderRadius: 12,
        backgroundColor: theme.colors.map.input,
        justifyContent: 'center',
        alignItems: 'center',
    },

    metricas: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    tempo: { color: theme.colors.map.text, fontSize: 23, fontWeight: '700', fontVariant: ['tabular-nums'] },
    chegada: { alignItems: 'flex-end' },
    hora: { color: theme.colors.map.text, fontSize: 19, fontWeight: '600', fontVariant: ['tabular-nums'] },
    secundario: { color: theme.colors.map.textLight, fontSize: 12, marginTop: 2 },
    primario: { minHeight: 48, backgroundColor: theme.colors.map.action, borderRadius: 12, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
    textoPrimario: { color: theme.colors.map.actionText, fontSize: 15, fontWeight: '700', textAlign: 'center' },
    encerrar: { minHeight: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, borderRadius: 12 },
    acoesRodape: {
        flexDirection: 'row',
        alignItems: 'stretch',
        gap: 8,
    },
    acaoFlex: {
        flex: 1,
    },
    encerrarCompacto: {
        paddingHorizontal: 12,
        backgroundColor: theme.colors.map.dangerSurface,
    },
    encerrarPrincipal: {
        flex: 1,
        backgroundColor: theme.colors.map.dangerSurface,
    },
    textoEncerrar: { color: theme.colors.map.dangerText, fontSize: 14, fontWeight: '600' },
    desabilitado: { opacity: 0.45 },
}));
