import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useEffect } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { createPolling } from '../services/polling';
import { getApiSession, isApiSessionActive } from '../config/api';

function useInicioPolling(task: (signal: AbortSignal) => Promise<void>, intervalMs: number, enabled: string | false, immediate = true, onOffline?: () => void, visibilidadePip = false) {
    const latest = useRef(task);
    latest.current = task;
    const key = useRef(enabled); key.current=enabled;
    const offlineCallback = useRef(onOffline);
    offlineCallback.current = onOffline;
    const iniciar = useCallback(() => {
        if (!enabled) return;
        const session=getApiSession();
        if(!session)return;
        const active=()=>isApiSessionActive(session);
        const polling = createPolling(signal => key.current===enabled&&active()?latest.current(signal):Promise.resolve(), intervalMs, immediate);
        const stop=()=>polling.stop();
        session.signal.addEventListener('abort',stop,{once:true});
        let foreground = !AppState.currentState || AppState.currentState === 'active' || visibilidadePip;
        let online = true;
        const synchronize = () => { if (foreground && online && active()) polling.start(); else polling.stop(); };
        synchronize();
        const subscription = AppState.addEventListener('change', state => {
            foreground = state === 'active' || visibilidadePip;
            synchronize();
        });
        const unsubscribeNetwork = NetInfo.addEventListener(state => {
            const wasOnline = online;
            online = state.isConnected !== false && state.isInternetReachable !== false;
            synchronize();
            if (wasOnline && !online && key.current===enabled && active()) offlineCallback.current?.();
        });
        return () => { session.signal.removeEventListener('abort',stop);polling.stop(); subscription.remove(); unsubscribeNetwork(); };
    }, [enabled, intervalMs, immediate, visibilidadePip]);
    return iniciar;
}
export function useFocusedPolling(task: (signal: AbortSignal) => Promise<void>, intervalMs: number, enabled: string | false, immediate = true, onOffline?: () => void, continuarSemFoco = false, visibilidadePip = false) {
    const iniciar=useInicioPolling(task,intervalMs,enabled,immediate,onOffline,visibilidadePip);
    useFocusEffect(useCallback(()=>continuarSemFoco?undefined:iniciar(),[continuarSemFoco,iniciar]));
    useEffect(()=>continuarSemFoco?iniciar():undefined,[continuarSemFoco,iniciar]);
}
export function useSessionPolling(task: (signal:AbortSignal)=>Promise<void>,intervalMs:number,enabled:string|false,immediate=true,onOffline?:()=>void,visibilidadePip=false){
    const iniciar=useInicioPolling(task,intervalMs,enabled,immediate,onOffline,visibilidadePip);
    useEffect(iniciar,[iniciar]);
}
