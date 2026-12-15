import { useThemeRevision } from '../../hooks/useThemeRevision';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../../styles/theme';
import {useAtualizacaoDisponivel} from '../../components/AtualizacaoAndroid';

export default function TabLayout() {
    useThemeRevision();
    const atualizacaoDisponivel=useAtualizacaoDisponivel();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const paisagem = width >= 500 && width > height;
    // O conteúdo interno da barra lateral começa no topo. Reserve margens
    // iguais na área segura para centralizar o grupo de quatro abas.
    const alturaUtil = Math.max(0, height - insets.top - insets.bottom);
    const alturaItem = Math.min(64, Math.floor(alturaUtil / 4));
    const margemVertical = Math.max(0, (alturaUtil - alturaItem * 4) / 2);

    return (
        <Tabs backBehavior="history" screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: theme.colors.primary,
            tabBarInactiveTintColor: theme.colors.textLight,
            tabBarPosition: paisagem ? 'left' : 'bottom',
            tabBarVariant: paisagem ? 'material' : 'uikit',
            tabBarLabelPosition: paisagem ? 'below-icon' : undefined,
            tabBarHideOnKeyboard: paisagem,
            tabBarLabelStyle: paisagem ? { fontSize: 11 } : undefined,
            tabBarItemStyle: paisagem ? {
                height: alturaItem, flex: 0, marginVertical: 0,
            } : undefined,
            tabBarStyle: paisagem ? {
                backgroundColor: theme.colors.surface,
                borderRightWidth: 1,
                borderRightColor: theme.colors.border,
                width: 112 + insets.left,
                paddingStart: insets.left + 6,
                paddingEnd: 6,
                paddingTop: insets.top + margemVertical,
                paddingBottom: insets.bottom + margemVertical,
            } : {
                backgroundColor: theme.colors.surface,
                borderTopWidth: 1,
                borderTopColor: theme.colors.border,
                height: 60 + (insets.bottom > 0 ? insets.bottom : 10),
                paddingBottom: insets.bottom > 0 ? insets.bottom : 8,
                paddingTop: 8,
            }
        }}>
            <Tabs.Screen
                name="home"
                options={{
                    title: 'Rota Privada',
                    tabBarIcon: ({color, size}) => <MaterialCommunityIcons name="van-passenger" size={size} color={color} />
                }}
            />
            <Tabs.Screen name="rotas" options={{ title: 'Rota Pública', tabBarAccessibilityLabel: 'Rotas públicas',
                tabBarIcon: ({ color, size }) => <Ionicons name="bus" size={size} color={color} /> }} />
            <Tabs.Screen name="excursoes" options={{ title: 'Excursões',
                tabBarIcon: ({ color, size }) => <Ionicons name="compass-outline" size={size} color={color} /> }} />
            <Tabs.Screen
                name="perfil"
                options={{
                    title: 'Perfil',
                    tabBarBadge: atualizacaoDisponivel?'!':undefined,
                    tabBarAccessibilityLabel: atualizacaoDisponivel?'Perfil, atualização disponível':'Perfil',
                    tabBarIcon: ({color, size}) => <Ionicons name="person" size={size} color={color} />
                }}
            />
        </Tabs>
    );
}
