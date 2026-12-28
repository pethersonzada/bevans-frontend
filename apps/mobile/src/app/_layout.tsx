import { useThemeRevision } from '../hooks/useThemeRevision';
import { Stack } from 'expo-router';
import { ThemeProvider } from '../contexts/ThemeContext';
import { theme } from '../styles/theme';
import { AppAlertProvider } from '../contexts/AppAlertContext';
import { StatusBar, View, Button } from 'react-native';
import { AsyncState } from '../components/AsyncState';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import { NavegacaoCompactaFlutuante } from '../components/mapa/NavegacaoCompactaFlutuante';
import {MonitorAtualizacoes} from '../components/AtualizacaoAndroid';
import { AberturaPush } from '../components/AberturaPush';
import { SessaoNavegacaoProvider } from '../contexts/SessaoNavegacaoContext';

function RootLayoutNav() {
    useThemeRevision();
    const { user, isLoading, sessionError, retrySession, signOut,sessionGeneration } = useAuth();
    if (isLoading) return <AsyncState loading />;
    if (sessionError) return (
        <View style={{ flex: 1, justifyContent: 'center' }}>
            <AsyncState message={sessionError} onRetry={retrySession} />
            <Button title="Voltar ao login" onPress={() => { void signOut().catch(console.error); }} />
        </View>
    );
    const signedIn = Boolean(user.id);
    return (
        <SessaoNavegacaoProvider key={`${user.id??'anonimo'}:${user.tipo??''}:${sessionGeneration}`} uid={signedIn&&user.tipo==='MOTORISTA'?user.id:null}><View style={{flex:1}}><AberturaPush/><Stack screenOptions={{ headerShown: false, orientation: 'default', contentStyle: { backgroundColor: theme.colors.background } }}>
            <Stack.Screen name="index" />
            <Stack.Protected guard={!signedIn}>
                <Stack.Screen name="(auth)" />
            </Stack.Protected>
            <Stack.Protected guard={signedIn}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="detalhe-rota" />
                <Stack.Screen name="controle-viagem" />
                <Stack.Screen name="notificacoes" />
                <Stack.Screen name="atualizacoes" />
                <Stack.Screen name="aparencia" />
                <Stack.Screen name="solicitacoes" />
                <Stack.Screen name="configuracoes-notificacoes" />
                <Stack.Screen name="coleta-privada" />
                <Stack.Screen name="gerenciar-enderecos" />
                <Stack.Screen name="cadastro-endereco" />
                <Stack.Screen name="editar-endereco" />
                <Stack.Screen name="entrar-turma" />
                <Stack.Screen name="home-passageiro" />
            </Stack.Protected>
            <Stack.Protected guard={signedIn && user.tipo === 'MOTORISTA'}>
                <Stack.Screen name="editar-excursao" />
                <Stack.Screen name="contato-comercial" />
                <Stack.Screen name="rotas-publicas" />
                <Stack.Screen name="editar-rota-publica" />
                <Stack.Screen name="home-motorista" />
                <Stack.Screen name="historico-motorista" />
                <Stack.Screen name="cadastro-turma" />
                <Stack.Screen name="editar-turma" />
                <Stack.Screen name="configuracoes-turma" />
                <Stack.Screen name="lembretes-turma" />
                <Stack.Screen name="selecionar-rota-mapa" />
                <Stack.Screen name="mapa" options={{freezeOnBlur:false}} />
            </Stack.Protected>
        </Stack>{user.id && user.tipo==='MOTORISTA' && <NavegacaoCompactaFlutuante uid={user.id}/>}</View></SessaoNavegacaoProvider>
    );
}

export default function RootLayout() {
    const darkMode = useThemeRevision() === 'dark';
    return (
        <SafeAreaProvider><ThemeProvider>
            <StatusBar barStyle={darkMode ? "light-content" : "dark-content"} backgroundColor="transparent" translucent />
            <AppAlertProvider><AuthProvider>
                <MonitorAtualizacoes/><RootLayoutNav />
            </AuthProvider></AppAlertProvider>
        </ThemeProvider></SafeAreaProvider>
    );
}
