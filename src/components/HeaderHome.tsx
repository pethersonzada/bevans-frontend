import { themedStyles } from '../styles/themedStyles';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useState } from 'react';
import { useFocusedPolling } from '../hooks/useFocusedPolling';
import { AtalhoNotificacoes } from './AtalhoNotificacoes';
import { theme } from '../styles/theme';

export function HeaderHome({ nome }: { nome: string }) {
    useThemeRevision();
    const insets = useSafeAreaInsets();
    const margem = Math.max(insets.left, insets.right, 20);
    const [agora, setAgora] = useState(() => new Date());
    useFocusedPolling(async () => setAgora(new Date()), 60000, 'header:data');
    return <View style={[styles.header, {
        paddingTop: insets.top + theme.spacing.md,
        paddingHorizontal: margem,
    }]}>
        <View style={[styles.headerContent, { maxWidth: (theme.layout?.contentMaxWidth ?? 600) - margem * 2 }]}>
        <View style={styles.textGroup}>
            <Text style={styles.dateText}>{agora.toLocaleDateString('pt-BR', { weekday: 'short', month: 'short', day: 'numeric' })}</Text>
            <Text accessibilityRole="header" style={styles.welcome}>Olá, {nome.trim() || 'Boas-vindas'}</Text>
        </View>
        <AtalhoNotificacoes />
        </View>
    </View>;
}

const styles = themedStyles(() => StyleSheet.create({
    header: { paddingBottom: theme.spacing.lg, alignItems: 'center',
        backgroundColor: theme.colors.surface, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
    headerContent: { width: '100%', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    textGroup: { flex: 1, minWidth: 0, gap: 2 },
    dateText: { fontSize: theme.typography.size.small, color: theme.colors.textLight,
        textTransform: 'uppercase', fontWeight: '600', letterSpacing: 0.5 },
    welcome: { fontSize: 22, fontWeight: theme.typography.weight.bold, color: theme.colors.text, flexShrink: 1 },
}));
