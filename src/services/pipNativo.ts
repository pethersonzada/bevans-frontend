import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { resumoVigente, RECUPERANDO, type ResumoCompacto } from './navegacaoCompacta';
type Modulo = {
    disponivel(): Promise<boolean>;
    configurar(ativo: boolean, texto: string, validadeMs: number, croqui: string, online: boolean): Promise<boolean>;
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
        const texto = r ? [r.instrucao, r.distanciaManobra === null ? '' : Math.round(r.distanciaManobra)+' m',
            (r.paradaOficial??'Próxima parada oficial')+' · '+r.paradasRestantes+' restantes',
            r.eta === null ? '' : 'ETA '+(r.destinoEta==='parada'?'parada':'viagem')+': '+r.eta+' min',
            online ? 'Conectado' : 'Sem conexão'].filter(Boolean).join('\n') : RECUPERANDO;
        return modulo?.configurar(ativo, texto, r ? Math.max(0,r.validoAte-agora) : 0, r?.croqui?JSON.stringify(r.croqui):'',online).catch(() => false) ?? Promise.resolve(false);
    },
    entrar: () => modulo?.entrar().catch(() => false) ?? Promise.resolve(false),
};
