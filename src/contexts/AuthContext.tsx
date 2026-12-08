import { useThemeRevision } from '../hooks/useThemeRevision';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, errorMessage, onSessionExpired, beginApiLogout, getApiSession, isApiSessionActive, assertApiSession, type ApiSession } from '../config/api';
import { auth } from '../config/firebase';
import { EMPTY_USER, SESSION_KEYS, fetchSessionUser, type SessionUser } from '../services/session';
import { definirSessaoPush, prepararSessaoPush, encerrarSessaoPush } from '../services/push';
import { definirSessaoConvites } from '../services/convitesCompartilhamento';
import { pararPublicacaoNativa, limparPublicacaoDeOutraConta } from '../services/navigationLocation';
import { chaveIdentidadeNavegacao, persistenciaIdentidade } from '../services/sessaoNavegacao';

type AuthContextData = {
    user: SessionUser;
    isLoading: boolean;
    sessionError: string | null;
    sessionGeneration: number;
    retrySession: () => void;
    signIn: (userData: SessionUser, session: ApiSession) => Promise<void>;
    signOut: () => Promise<void>;
    updateAddress: (address: string) => Promise<void>;
};
const AuthContext = createContext<AuthContextData | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
    useThemeRevision();
    const [user, setUser] = useState<SessionUser>(EMPTY_USER);
    const currentUserRef=useRef(user);currentUserRef.current=user;
    const [isLoading, setIsLoading] = useState(true);
    const [sessionError, setSessionError] = useState<string | null>(null);
    const [retry, setRetry] = useState(0);
    const [sessionGeneration,setSessionGeneration]=useState(0);
    const firebaseOwnerRef=useRef<typeof auth.currentUser>(null);
    const revision = useRef(0);
    const storageQueue = useRef(Promise.resolve());
    const logoutTask = useRef<Promise<void> | null>(null);
    const persist = useCallback((operation: () => Promise<void>) => {
        const next = storageQueue.current.catch(() => {}).then(operation);
        storageQueue.current = next;
        return next;
    }, []);

    const signOut = useCallback(async () => {
        if (logoutTask.current) return logoutTask.current;
        const owner=currentUserRef.current.id;
        const firebaseOwner=auth.currentUser;
        const revokePush=beginApiLogout(firebaseOwner);
        firebaseOwnerRef.current=null;
        setSessionGeneration(value=>value+1);
        const gpsCleanup=pararPublicacaoNativa().catch(()=>{});
        const navCleanup=owner?persistenciaIdentidade.executar(()=>AsyncStorage.removeItem(chaveIdentidadeNavegacao(owner))).catch(()=>{}):Promise.resolve();
        definirSessaoPush(null);
        definirSessaoConvites(null);
        currentUserRef.current=EMPTY_USER;
        revision.current++;
        setUser(EMPTY_USER);
        setSessionError(null);
        setIsLoading(false);
        const task=(async()=>{
            await Promise.all([gpsCleanup,navCleanup]);
            if(owner&&firebaseOwner&&auth.currentUser===firebaseOwner){
                try { await encerrarSessaoPush(owner,revokePush); } catch { /* Keep pending cleanup; the next account cannot register until native deletion succeeds. */ }
            }
            // Never sign out a new Firebase identity that appeared during cleanup.
            if(auth.currentUser!==firebaseOwner)return;
            const results = await Promise.allSettled([
                firebaseSignOut(auth), persist(() => AsyncStorage.multiRemove(SESSION_KEYS)),
            ]);
            const failure = results.find(result => result.status === 'rejected');
            if (failure?.status === 'rejected') throw failure.reason;
        })();
        logoutTask.current=task;
        try { await task; } finally { if(logoutTask.current===task)logoutTask.current=null; }
    }, [persist]);

    useEffect(() => {
        let initializing = true;
        void (async () => {
            const marca = '@bevans:migracao:vanbora:v1';
            if (await AsyncStorage.getItem(marca) === '1') return;
            const antigas = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith('@vanbora:'));
            if (antigas.length) await AsyncStorage.multiRemove(antigas);
            await AsyncStorage.setItem(marca, '1');
        })().catch(() => { /* Repetir no próximo início somente se falhou. */ });
        const unsubscribeExpired = onSessionExpired(() => {
            void signOut().catch(() => console.error('Erro ao encerrar sessao'));
        });
        const unsubscribeAuth = onAuthStateChanged(auth, async firebaseUser => {
            if(auth.currentUser!==firebaseUser)return;
            if(firebaseOwnerRef.current!==firebaseUser){firebaseOwnerRef.current=firebaseUser;setSessionGeneration(value=>value+1);}
            definirSessaoConvites(firebaseUser?.uid||null);
            void limparPublicacaoDeOutraConta(firebaseUser?.uid||null).catch(()=>{});
            const firebaseSession=getApiSession();
            const currentRevision = ++revision.current;
            const active = () => revision.current === currentRevision && auth.currentUser === firebaseUser && (!firebaseUser || isApiSessionActive(firebaseSession));
            currentUserRef.current=EMPTY_USER;
            setUser(EMPTY_USER);
            definirSessaoPush(null);
            const restaurandoSessao = initializing;

            if (restaurandoSessao) setIsLoading(true);

            initializing = false;
            setSessionError(null);
            try {
                if (!firebaseUser) {
                    await persist(() => AsyncStorage.multiRemove(SESSION_KEYS));
                    return;
                }
                const entries = Object.fromEntries(await AsyncStorage.multiGet(['userId', 'firebaseUid']));
                if (!active()) return;
                // Restore identity from the server, never from a cached numeric ID.
                // A new registration/login establishes its profile explicitly.
                if (entries.firebaseUid &&
                    entries.firebaseUid !== firebaseUser.uid) return;

                if (!restaurandoSessao || !firebaseSession) return;

                const restored = await fetchSessionUser(firebaseUser.uid,firebaseSession);

                if (!active()) return;

                await prepararSessaoPush(restored.id!);

                if (!active()) return;

                await persist(async () => {
                    if (!active()) return;

                    await AsyncStorage.multiRemove(['userName', 'userTipo', 'userEndereco']);
                    if (!active()) return;
                    await AsyncStorage.multiSet([
                        ['userId', restored.id!],
                        ['firebaseUid', firebaseUser.uid],
                    ]);
                });

                if (active()) {
                    currentUserRef.current=restored;
                    setUser(restored);
                }
            } catch (error) {
                if (active()) setSessionError(errorMessage(error, 'Não foi possível restaurar sua sessão.'));
            } finally {
                if (active()) setIsLoading(false);
            }
        });
        return () => {
            revision.current++;
            unsubscribeAuth();
            unsubscribeExpired();
        };
    }, [persist, retry, signOut]);

    const signIn = useCallback(async (userData: SessionUser, session: ApiSession) => {
        assertApiSession(session);
        if(logoutTask.current)await logoutTask.current;
        assertApiSession(session);
        const firebaseUser = session.owner;
        if (!firebaseUser || !userData.id || !/^[1-9]\d*$/.test(userData.id)) {
            throw new Error('Sessão inválida. Entre novamente.');
        }
        const currentRevision = ++revision.current;
        if(firebaseOwnerRef.current!==firebaseUser){firebaseOwnerRef.current=firebaseUser;setSessionGeneration(value=>value+1);}
        definirSessaoConvites(firebaseUser.uid);
        await prepararSessaoPush(userData.id);
        const active=()=>revision.current===currentRevision && isApiSessionActive(session);
        const ensureActive=()=>{if(!active())throw new ApiError('Sua sessão mudou. Entre novamente.','session');};
        ensureActive();
        await persist(async () => {
            if(!active())return;
            await AsyncStorage.multiRemove(['userName', 'userTipo', 'userEndereco']);
            if(!active())return;
            await AsyncStorage.multiSet([['userId', userData.id!], ['firebaseUid', firebaseUser.uid]]);
        });
        ensureActive();
        currentUserRef.current=userData;
        setUser(userData);
        setSessionError(null);
        setIsLoading(false);
    }, [persist]);

    const updateAddress = useCallback(async (address: string) => {
        if (!user.id || !auth.currentUser) throw new Error('Sessão inválida. Entre novamente.');
        const currentRevision = revision.current;
        await persist(() => AsyncStorage.removeItem('userEndereco'));
        if (revision.current === currentRevision) setUser(previous => ({ ...previous, endereco: address }));
    }, [persist, user.id]);

    return (
        <AuthContext.Provider value={{ user, isLoading, sessionError, sessionGeneration, retrySession: () => setRetry(value => value + 1), signIn, signOut, updateAddress }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) throw new Error('useAuth requires AuthProvider.');
    return context;
}

