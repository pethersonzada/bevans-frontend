import { themedStyles } from '../../styles/themedStyles';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { theme } from '../../styles/theme';
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { PainelNavegacaoLayout } from '../../styles/layoutNavegacao';

type Manobra = { instrucao: string; tipo: string };

type PainelManobraProps = {
    manobraAtual: Manobra | null;
    mensagemSemManobra?: string;
    distanciaManobra?: number | null;
    velocidadeAtual?: number;
    onBack?: () => void;
    online?: boolean;
    direcaoAtual?: string;
    horarioAtual?: string;
    children?: ReactNode;
    layoutPainel: PainelNavegacaoLayout;
    paisagem: boolean;
    onMedirPainel?: (altura: number) => void;
};

function iconePorManobra(tipo: string): keyof typeof Ionicons.glyphMap {
    if (tipo.includes('left')) return 'arrow-back';
    if (tipo.includes('right')) return 'arrow-forward';
    if (tipo.includes('roundabout')) return 'sync';
    if (tipo.includes('arrive')) return 'flag-outline';
    return 'arrow-up';
}

export function PainelManobra({
    manobraAtual, distanciaManobra, mensagemSemManobra = 'Calculando rota…', onBack, online = true, direcaoAtual, children, layoutPainel, paisagem, onMedirPainel,
}: PainelManobraProps) {
    useThemeRevision();
    const sentido = direcaoAtual?.toLowerCase() === 'volta' ? 'Viagem de volta' : 'Viagem de ida';

    const corpo = <>
        <View style={styles.manobra}>
            <View style={styles.icone}>
                <Ionicons name={manobraAtual ? iconePorManobra(manobraAtual.tipo) : 'navigate-outline'}
                    size={30} color={theme.colors.map.text} />
            </View>
            <View style={{flex:1}}>
                {manobraAtual && typeof distanciaManobra==='number' && Number.isFinite(distanciaManobra) &&
                    <Text style={styles.distancia}>{distanciaManobra>=1000?(distanciaManobra/1000).toFixed(1).replace('.',',')+' km':Math.round(distanciaManobra)+' m'}</Text>}
                <Text style={styles.instrucao} numberOfLines={2}>{manobraAtual?.instrucao || mensagemSemManobra}</Text>
            </View>
        </View>
        {children ? <View style={styles.detalhes}>{children}</View> : null}
    </>;
    return (
        <View style={[styles.painel, layoutPainel]}
            onLayout={onMedirPainel ? event => onMedirPainel(Math.ceil(event.nativeEvent.layout.height)) : undefined}>
            <View style={styles.cabecalho}>
                {onBack && (
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Voltar ao início"
                        onPress={onBack} activeOpacity={0.75} style={styles.voltar}>
                        <Ionicons name="arrow-back" size={22} color={theme.colors.map.text} />
                    </TouchableOpacity>
                )}
                <Text style={styles.sentido} numberOfLines={1}>{sentido}</Text>
                <View style={styles.status} accessibilityLabel={online ? 'Conectado' : 'Sem conexão'}>
                    <View style={[styles.ponto, { backgroundColor: online ? theme.colors.map.success : theme.colors.map.dangerText }]} />
                    {!online && <Text style={styles.offline}>Sem conexão</Text>}
                </View>
            </View>
            <ScrollView style={{ flexGrow: paisagem ? 1 : 0, flexShrink: 1 }} nestedScrollEnabled
                showsVerticalScrollIndicator contentContainerStyle={{ paddingBottom: 6 }}>{corpo}</ScrollView>
        </View>
    );
}

const styles = themedStyles(() => StyleSheet.create({
    painel: {
        position: 'absolute', zIndex: 30, overflow: 'hidden',
        backgroundColor: theme.colors.map.surface, borderRadius: 18,
        paddingHorizontal: 12, paddingTop: 0, paddingBottom: 6,
        elevation: 2, shadowColor: '#000000', shadowOpacity: 0.12,
    },
    cabecalho: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 5 },
    voltar: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -8 },
    sentido: { color: theme.colors.map.textLight, fontSize: 13, fontWeight: '500', flex: 1 },
    status: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    ponto: { width: 7, height: 7, borderRadius: 4 },
    hora: { color: theme.colors.map.textLight, fontSize: 12 },
    offline: { color: theme.colors.map.dangerText, fontSize: 12, fontWeight: '600' },
    manobra: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 3, minHeight: 48 },
    icone: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    distancia: {color:theme.colors.map.text,fontSize:22,fontWeight:'700',fontVariant:['tabular-nums']},
    instrucao: { color: theme.colors.map.text, fontSize: 18, lineHeight: 23, fontWeight: '600', flex: 1 },
    detalhes: { marginTop: 2, paddingTop: 3, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.map.border },
}));
