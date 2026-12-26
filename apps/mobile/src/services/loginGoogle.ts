import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { Platform } from 'react-native';
import { auth } from '../config/firebase';

/** O Google ID token é validado pelo Firebase, nunca pelo cliente ou por e-mail. */
export async function entrarComGoogle() {
    if (Platform.OS !== 'android') throw new Error('Login Google disponível apenas no Android.');
    const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    if (!webClientId) throw new Error('Google OAuth ainda não configurado.');
    const { GoogleSignin, isSuccessResponse, isCancelledResponse, statusCodes } = await import('@react-native-google-signin/google-signin');
    GoogleSignin.configure({ webClientId, offlineAccess: false });
    try {
        const available = await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        if (!available) throw new Error('Google Play Services indisponível.');
    } catch {
        throw new Error('Google Play Services indisponível.');
    }
    let result;
    try {
        result = await GoogleSignin.signIn();
    } catch (error: unknown) {
        // Algumas versões nativas rejeitam a Promise ao cancelar o seletor.
        if ((error as { code?: unknown })?.code === statusCodes.SIGN_IN_CANCELLED) return null;
        throw error;
    }
    if (isCancelledResponse(result)) return null;
    if (!isSuccessResponse(result) || !result.data?.idToken) throw new Error('Token Google indisponível.');
    return signInWithCredential(auth, GoogleAuthProvider.credential(result.data.idToken));
}
