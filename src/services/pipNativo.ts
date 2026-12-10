import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { mapaCompactoVigente, type ResumoCompacto, type MapaCompacto } from './navegacaoCompacta';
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
        // Reconciliar se a Activity já entrou em PiP antes da inscrição.
        fn(pipNativo.ativo());
        return () => sub?.remove();
    },
    configurar(ativo: boolean, _resumo: ResumoCompacto | null, online=true, mapa?: MapaCompacto | null) {
        // A validade cartográfica independe de haver uma manobra disponível.
        const agora = Date.now(), m = mapaCompactoVigente(mapa, agora);
        return modulo?.configurar(ativo,m ? Math.max(0,m.validoAte-agora) : 0,online).catch(() => false) ?? Promise.resolve(false);
    },
    entrar: () => modulo?.entrar().catch(() => false) ?? Promise.resolve(false),
};
