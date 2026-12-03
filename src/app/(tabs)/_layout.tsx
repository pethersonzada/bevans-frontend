import { useThemeRevision } from '../../hooks/useThemeRevision';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import { useAuth } from '../../contexts/AuthContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../../styles/theme';

export default function TabLayout() {
    useThemeRevision();
    const insets = useSafeAreaInsets();
    const { user } = useAuth();
    const { width, height } = useWindowDimensions();
    const paisagem = user.tipo === 'MOTORISTA' && width >= 500 && width > height;
    const margemHorizontal = Math.max(insets.left, insets.right, Math.floor((width - 520) / 2));

    return (
        <Tabs backBehavior="history" screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: theme.colors.primary,
            tabBarInactiveTintColor: theme.colors.textLight,
            tabBarPosition: 'bottom',
            tabBarVariant: 'uikit',
            tabBarLabelPosition: paisagem ? 'beside-icon' : undefined,
            tabBarHideOnKeyboard: paisagem,
            tabBarLabelStyle: paisagem ? { fontSize: 12 } : undefined,
            tabBarStyle: paisagem ? {
                backgroundColor: theme.colors.surface,
                borderTopWidth: 1,
                borderTopColor: theme.colors.border,
                height: 48 + insets.bottom,
                paddingBottom: insets.bottom,
                paddingHorizontal: margemHorizontal,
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
                    tabBarIcon: ({color, size}) => <Ionicons name="person" size={size} color={color} />
                }}
            />
        </Tabs>
    );
}
