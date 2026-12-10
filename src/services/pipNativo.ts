import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { resumoVigente, type ResumoCompacto } from './navegacaoCompacta';
type Modulo = {
    disponivel(): Promise<boolean>;
    configurar(ativo: boolean, validadeMs: number, online: boolean): Promise<boolean>;
    entrar(): Promise<boolean>;
    ativo(): boolean;
    addListener(evento: 'mudouPip', fn: (e: { ativo: boolean }) => void): { remove(): void };
};
const modulo = Platform.OS === 'android' ? requireOptionalNativeModule<Modulo>('BevansNavigationPip') : null;
export const pipNativo = {
    disponivel: () => modulo?.disponivel().catch(() => false) ?? Promise.resolve(false),
    ativo: () => { try { return modulo?.ativo() === true; } catch { return false; } },
    assinar(fn: (ativo: boolean) => void) {
        const sub = modulo?.addListener('mudouPip', e => fn(e.ativo));
        return () => sub?.remove();
    },
    configurar(ativo: boolean, resumo: ResumoCompacto | null, online=true) {
        const agora = Date.now(), r = resumoVigente(resumo, agora);
        return modulo?.configurar(ativo,r ? Math.max(0,r.validoAte-agora) : 0,online).catch(() => false) ?? Promise.resolve(false);
    },
    entrar: () => modulo?.entrar().catch(() => false) ?? Promise.resolve(false),
};
