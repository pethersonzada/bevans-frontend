import { EmailAuthProvider, GoogleAuthProvider, linkWithCredential, reauthenticateWithCredential } from 'firebase/auth';
import { Platform } from 'react-native';
import { auth } from '../config/firebase';

/** Vincula somente à identidade autenticada, após confirmar a senha. */
export async function vincularGoogle(senha: string): Promise<boolean> {
    const user = auth.currentUser;
    if (Platform.OS !== 'android' || !process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || !user?.email || !senha) {
        throw new Error('Não foi possível iniciar a vinculação.');
    }
    if (user.providerData.some(provider => provider.providerId === 'google.com')) {
        throw new Error('Esta conta já possui Google vinculado.');
    }
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, senha));
    if (auth.currentUser !== user) throw new Error('Sua sessão mudou. Entre novamente.');
    const { GoogleSignin, isCancelledResponse, isSuccessResponse, statusCodes } = await import('@react-native-google-signin/google-signin');
    GoogleSignin.configure({ webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID, offlineAccess: false });
    if (!await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true })) throw new Error('Google Play Services indisponível.');
    let result;
    try { result = await GoogleSignin.signIn(); }
    catch (error: unknown) {
        if ((error as { code?: unknown })?.code === statusCodes.SIGN_IN_CANCELLED) return false;
        throw error;
    }
    if (isCancelledResponse(result)) return false;
    if (!isSuccessResponse(result) || !result.data?.idToken) throw new Error('Token Google indisponível.');
    if (auth.currentUser !== user) throw new Error('Sua sessão mudou. Entre novamente.');
    await linkWithCredential(user, GoogleAuthProvider.credential(result.data.idToken));
    return true;
}
