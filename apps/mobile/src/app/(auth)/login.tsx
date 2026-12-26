import { themedStyles } from '../../styles/themedStyles';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { useAppAlert } from '../../contexts/AppAlertContext';
import { useLocalSearchParams,useRouter } from 'expo-router';
import { sendPasswordResetEmail, signInWithEmailAndPassword, signOut as firebaseSignOut } from 'firebase/auth';
import { entrarComGoogle } from '../../services/loginGoogle';
import { useCallback, useRef, useState } from 'react';
import {
    Image,
    Platform,
    KeyboardAvoidingView,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
    useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FormLogin } from '../../components/FormLogin';
import { FormFeedback } from '../../components/FormFeedback';
import { ApiError, errorMessage, getApiSession, assertApiSession } from '../../config/api';
import { fetchSessionUser } from '../../services/session';
import { auth } from '../../config/firebase';
import { globalStyles } from '../../styles/globalStyles';
import { theme } from '../../styles/theme';
import { useAuth } from '../../contexts/AuthContext';

export default function Login() {
    const darkMode = useThemeRevision() === 'dark';
    const {exclusao}=useLocalSearchParams<{exclusao?:string}>();
    const Alert = useAppAlert();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const lateral = width >= 580 && width > height;
    const { signIn } = useAuth();

    const [email, setEmail] = useState('');
    const [senha, setSenha] = useState('');
    const [loading, setLoading] = useState(false);
    const [erroFormulario, setErroFormulario] = useState<string | null>(null);
    const enviando = useRef(false);
    const [carregandoSenha, setCarregandoSenha] = useState(false);
    const [carregandoGoogle, setCarregandoGoogle] = useState(false);

    const handleLogin = useCallback(async () => {
        if (enviando.current) return;
        setErroFormulario(null);
        if (!email || !senha) {
            setErroFormulario('Preencha o e-mail e a senha para continuar.');
            return;
        }

        enviando.current = true;
        setLoading(true);
        try {
            const emailFormatado = email.trim().toLowerCase();

            const userCredential = await signInWithEmailAndPassword(auth, emailFormatado, senha);
            const firebaseUid = userCredential.user.uid;

            const session=getApiSession();
            if(!session || session.owner!==userCredential.user)throw new ApiError('Sua sessão mudou. Entre novamente.','session');
            await signIn(await fetchSessionUser(firebaseUid,session),session);
            assertApiSession(session);
            router.replace('/(tabs)/home');
        } catch (error: any) {
            let mensagemErro = error instanceof ApiError
                ? errorMessage(error)
                : "Não foi possível entrar. Tente novamente.";
            if (error?.code === 'auth/user-not-found' || error?.code === 'auth/wrong-password' || error?.code === 'auth/invalid-credential') {
                mensagemErro = "E-mail ou senha incorretos.";
            } else if (error?.code === 'auth/invalid-email') {
                mensagemErro = "Formato de e-mail inválido.";
            } else if (error?.code === 'auth/network-request-failed') {
                mensagemErro = 'Não foi possível conectar. Verifique sua conexão e tente novamente.';
            }
            setErroFormulario(mensagemErro);
        } finally {
            enviando.current = false;
            setLoading(false);
        }
    }, [email, senha, signIn, router]);

    const handleGoogle = useCallback(async () => {
        if (enviando.current) return;
        enviando.current = true;
        setErroFormulario(null);
        setCarregandoGoogle(true);
        let googleUser: typeof auth.currentUser = null;
        try {
            const credential = await entrarComGoogle();
            if (!credential) return; // O usuário cancelou o seletor de contas.
            googleUser = credential.user;
            const session = getApiSession();
            if (!session || session.owner !== googleUser) throw new ApiError('Sua sessão mudou. Entre novamente.', 'session');
            const profile = await fetchSessionUser(googleUser.uid, session);
            await signIn(profile, session);
            assertApiSession(session);
            router.replace('/(tabs)/home');
        } catch (error: any) {
            // Não deixar uma conta Google sem perfil autenticada no aplicativo.
            if (googleUser && auth.currentUser === googleUser) {
                await firebaseSignOut(auth).catch(() => {});
            }
            if (error instanceof ApiError && error.status === 404) {
                setErroFormulario('Esta conta Google ainda não possui cadastro no BeVans. Entre com a conta já cadastrada ou procure o suporte para vinculação.');
            } else if (error instanceof ApiError) {
                setErroFormulario(errorMessage(error));
            } else if (error?.message === 'Google OAuth ainda não configurado.') {
                setErroFormulario('Login Google indisponível nesta versão. Entre com e-mail e senha.');
            } else if (error?.message === 'Google Play Services indisponível.') {
                setErroFormulario('Google Play Services indisponível. Atualize os serviços do Google e tente novamente.');
            } else if (error?.code === 'auth/account-exists-with-different-credential') {
                setErroFormulario('Esta conta já usa outro método de entrada. Entre com e-mail e senha.');
            } else {
                setErroFormulario('Não foi possível entrar com Google. Confira sua conexão e tente novamente.');
            }
        } finally {
            enviando.current = false;
            setCarregandoGoogle(false);
        }
    }, [router, signIn]);

    const handleEsqueciSenha = useCallback(async () => {
        if (enviando.current || carregandoSenha) return;
        if (!email.trim()) {
            Alert.alert("Atenção", "Informe seu e-mail no campo acima para recuperar a senha.");
            return;
        }

        setCarregandoSenha(true);
        try {
            const emailFormatado = email.trim().toLowerCase();
            await sendPasswordResetEmail(auth, emailFormatado);
            Alert.alert(
                "E-mail Enviado",
                `Enviamos as instruções de redefinição para ${emailFormatado}.`
            );
        } catch (error: any) {
            if (error?.code === 'auth/user-not-found') {
                Alert.alert("Erro", "Não há conta cadastrada com este e-mail.");
            } else {
                Alert.alert("Erro", "Não foi possível enviar o e-mail de recuperação.");
            }
        } finally {
            setCarregandoSenha(false);
        }
    }, [email, carregandoSenha]);

    return (
        <KeyboardAvoidingView
            style={[globalStyles.container, { padding: 0 }]}
            behavior="padding"
        >
            <StatusBar barStyle={darkMode ? "light-content" : "dark-content"} backgroundColor="transparent" translucent />

            <ScrollView
                contentContainerStyle={[styles.content, { paddingTop: insets.top + (lateral ? 8 : 20), paddingBottom: insets.bottom + (lateral ? 8 : 20), paddingHorizontal: Math.max(insets.left, insets.right) + 16 }]}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                style={{ flex: 1 }}
                bounces={false}
            >
                <View style={[styles.loginLayout, lateral && styles.loginLateral]}>
                <View style={[styles.headerArea, lateral && styles.headerLateral]}>
                    <View style={styles.logoContainer}>
                        <Image
                            accessible
                            accessibilityLabel="BeVans"
                            source={darkMode
                                ? require('../../../assets/images/vetor-com-nome-tema-escuro.png')
                                : require('../../../assets/images/logo-app-sem-fundo-sem-titulo-claro.png')}
                            style={[styles.logoImage, lateral && { maxWidth: 160 }]}
                        />
                    </View>

                    <Text style={[styles.title, lateral && { fontSize: 23 }]}>Bem-vindo de volta!</Text>
                    <Text style={styles.subtitle}>Entre com seus dados para continuar.</Text>
                </View>

                <View style={[styles.formColumn, lateral && styles.formLateral]}>
                <View style={[styles.formCard, lateral && { padding: 16 }]}>
                    {exclusao==='pendente'&&<Text style={{ color: theme.colors.text }} accessibilityLiveRegion="polite">Solicitação de exclusão registrada. A exclusão da identidade de acesso ainda está pendente de processamento.</Text>}
                    <FormFeedback message={erroFormulario} />
                    <FormLogin
                        compact={lateral}
                        email={email}
                        setEmail={setEmail}
                        senha={senha}
                        setSenha={setSenha}
                        loading={loading || carregandoGoogle}
                        onLogin={handleLogin}
                        onEsqueciSenha={handleEsqueciSenha}
                        carregandoSenha={carregandoSenha}
                    />
                    {Platform.OS === 'android' && !!process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID && <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Entrar com Google"
                        disabled={loading || carregandoGoogle || carregandoSenha}
                        onPress={handleGoogle}
                        style={{ marginTop: 16, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, alignItems: 'center', opacity: loading || carregandoGoogle ? 0.6 : 1 }}
                    >
                        <Text style={{ color: theme.colors.text, fontWeight: '700' }}>
                            {carregandoGoogle ? 'Conectando ao Google...' : 'Continuar com Google'}
                        </Text>
                    </TouchableOpacity>}
                </View>

                <View style={[styles.registerContainer, lateral && { marginTop: 10 }]}>
                    <Text style={styles.text}>Ainda não tem conta?</Text>
                    <View style={styles.row}>
                        <Text style={styles.text}>Cadastre-se como</Text>
                        <TouchableOpacity
                            onPress={() => router.push({ pathname: '/(auth)/cadastro', params: { tipo: 'PASSAGEIRO' } })}
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        >
                            <Text style={styles.linkText}>Passageiro</Text>
                        </TouchableOpacity>
                        <Text style={styles.text}>ou</Text>
                        <TouchableOpacity
                            onPress={() => router.push({ pathname: '/(auth)/cadastro', params: { tipo: 'MOTORISTA' } })}
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        >
                            <Text style={styles.linkText}>Motorista</Text>
                        </TouchableOpacity>
                    </View>
                </View>
                </View>
                </View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = themedStyles(() => StyleSheet.create({
    content: {
        flexGrow: 1,
        justifyContent: 'center',
        paddingHorizontal: theme.spacing.lg,
    },
    loginLayout: { width: '100%', maxWidth: (theme.layout?.formMaxWidth ?? 440), alignSelf: 'center' },
    loginLateral: { maxWidth: 720, flexDirection: 'row', alignItems: 'center', gap: 20 },
    headerLateral: { flex: 1, minWidth: 0, marginBottom: 0 },
    formColumn: { width: '100%', maxWidth: (theme.layout?.formMaxWidth ?? 440) },
    formLateral: { flex: 1.4, minWidth: 0, width: 'auto' },
    headerArea: {
        alignItems: 'center',
        marginBottom: theme.spacing.xl,
    },
    logoContainer: {
        alignItems: 'center',
        marginBottom: theme.spacing.lg,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 10,
        elevation: 5,
    },
    logoImage: {
        width: '100%',
        maxWidth: 240,
        aspectRatio: 534 / 228,
        resizeMode: 'contain',
    },
    title: {
        fontSize: 28,
        fontWeight: '800',
        color: theme.colors.text,
        textAlign: 'center',
        marginBottom: theme.spacing.xs,
        letterSpacing: -0.5,
    },
    subtitle: {
        fontSize: theme.typography.size.regular,
        color: theme.colors.textLight,
        textAlign: 'center',
    },
    formCard: {
        backgroundColor: theme.colors.surface,
        padding: theme.spacing.xl,
        borderRadius: 24,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.05,
        shadowRadius: 20,
        elevation: 3,
        borderWidth: 1,
        borderColor: theme.colors.border,
    },
    registerContainer: {
        alignItems: 'center',
        marginTop: theme.spacing.xl + theme.spacing.md,
        gap: theme.spacing.xs,
    },
    row: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 6,
    },
    text: {
        fontSize: theme.typography.size.regular,
        color: theme.colors.textLight,
    },
    linkText: {
        fontSize: theme.typography.size.regular,
        fontWeight: '700',
        color: theme.colors.primary,
    },
}));
