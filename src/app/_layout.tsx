import { useThemeRevision } from '../hooks/useThemeRevision';
import { Stack } from 'expo-router';
import { ThemeProvider } from '../contexts/ThemeContext';
import { theme } from '../styles/theme';
import { AppAlertProvider } from '../contexts/AppAlertContext';
import { StatusBar, View, Button } from 'react-native';
import { AsyncState } from '../components/AsyncState';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import { AberturaPush } from '../components/AberturaPush';

function RootLayoutNav() {
    useThemeRevision();
    const { user, isLoading, sessionError, retrySession, signOut } = useAuth();
    if (isLoading) return <AsyncState loading />;
    if (sessionError) return (
        <View style={{ flex: 1, justifyContent: 'center' }}>
            <AsyncState message={sessionError} onRetry={retrySession} />
            <Button title="Voltar ao login" onPress={() => { void signOut().catch(console.error); }} />
        </View>
    );
    const signedIn = Boolean(user.id);
    const motorista = signedIn && user.tipo === 'MOTORISTA';
    return (
        <><AberturaPush/><Stack screenOptions={{ headerShown: false, orientation: motorista ? 'default' : 'portrait_up', contentStyle: { backgroundColor: theme.colors.background } }}>
            <Stack.Screen name="index" />
            <Stack.Protected guard={!signedIn}>
                <Stack.Screen name="(auth)" />
            </Stack.Protected>
            <Stack.Protected guard={signedIn}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="detalhe-rota" />
                <Stack.Screen name="controle-viagem" />
                <Stack.Screen name="notificacoes" />
                <Stack.Screen name="solicitacoes" />
                <Stack.Screen name="configuracoes-notificacoes" />
                <Stack.Screen name="coleta-privada" />
                <Stack.Screen name="gerenciar-enderecos" options={{ orientation: 'portrait_up' }} />
                <Stack.Screen name="cadastro-endereco" options={{ orientation: 'portrait_up' }} />
                <Stack.Screen name="editar-endereco" options={{ orientation: 'portrait_up' }} />
                <Stack.Screen name="entrar-turma" options={{ orientation: 'portrait_up' }} />
                <Stack.Screen name="home-passageiro" options={{ orientation: 'portrait_up' }} />
            </Stack.Protected>
            <Stack.Protected guard={signedIn && user.tipo === 'MOTORISTA'}>
                <Stack.Screen name="editar-excursao" />
                <Stack.Screen name="contato-comercial" />
                <Stack.Screen name="rotas-publicas" />
                <Stack.Screen name="editar-rota-publica" />
                <Stack.Screen name="home-motorista" />
                <Stack.Screen name="cadastro-turma" />
                <Stack.Screen name="editar-turma" />
                <Stack.Screen name="configuracoes-turma" />
                <Stack.Screen name="selecionar-rota-mapa" />
                <Stack.Screen name="mapa" />
            </Stack.Protected>
        </Stack></>
    );
}

export default function RootLayout() {
    const darkMode = useThemeRevision() === 'dark';
    return (
        <SafeAreaProvider><ThemeProvider>
            <StatusBar barStyle={darkMode ? "light-content" : "dark-content"} backgroundColor="transparent" translucent />
            <AppAlertProvider><AuthProvider>
                <RootLayoutNav />
            </AuthProvider></AppAlertProvider>
        </ThemeProvider></SafeAreaProvider>
    );
}
