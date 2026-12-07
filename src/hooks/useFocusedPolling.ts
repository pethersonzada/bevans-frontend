import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { createPolling } from '../services/polling';
import { getApiSession, isApiSessionActive } from '../config/api';

export function useFocusedPolling(task: (signal: AbortSignal) => Promise<void>, intervalMs: number, enabled: string | false, immediate = true, onOffline?: () => void) {
    const latest = useRef(task);
    latest.current = task;
    const key = useRef(enabled); key.current=enabled;
    const offlineCallback = useRef(onOffline);
    offlineCallback.current = onOffline;
    useFocusEffect(useCallback(() => {
        if (!enabled) return;
        const session=getApiSession();
        if(!session)return;
        const active=()=>isApiSessionActive(session);
        const polling = createPolling(signal => key.current===enabled&&active()?latest.current(signal):Promise.resolve(), intervalMs, immediate);
        const stop=()=>polling.stop();
        session.signal.addEventListener('abort',stop,{once:true});
        let foreground = !AppState.currentState || AppState.currentState === 'active';
        let online = true;
        const synchronize = () => { if (foreground && online && active()) polling.start(); else polling.stop(); };
        synchronize();
        const subscription = AppState.addEventListener('change', state => {
            foreground = state === 'active';
            synchronize();
        });
        const unsubscribeNetwork = NetInfo.addEventListener(state => {
            const wasOnline = online;
            online = state.isConnected !== false && state.isInternetReachable !== false;
            synchronize();
            if (wasOnline && !online && key.current===enabled && active()) offlineCallback.current?.();
        });
        return () => { session.signal.removeEventListener('abort',stop);polling.stop(); subscription.remove(); unsubscribeNetwork(); };
    }, [enabled, intervalMs, immediate]));
}
