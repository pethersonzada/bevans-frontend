import { useSyncExternalStore } from 'react';
import { getThemeMode, getThemeKey, subscribeTheme } from '../styles/theme';

export function useThemeRevision() {
    useSyncExternalStore(subscribeTheme, getThemeKey, () => 'light:blue');
    return getThemeMode();
}
