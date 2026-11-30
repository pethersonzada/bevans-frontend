import type { MotivoGps } from './motorNavegacao';
import type { FonteGps } from './navigationLocation';

type Etapa = 'amostra' | 'apresentacao' | 'desvio' | 'directions' | 'publicacao';
type Resultado = 'ok' | 'cancelada' | 'erro' | 'fora' | 'contramao' |
    'permissao-aproximada' | 'somente-cache' | MotivoGps;

export function medirNavegacao(etapa: Etapa, duracaoMs: number, resultado: Resultado = 'ok', fonte?: FonteGps) {
    if (process.env.EXPO_PUBLIC_NAV_DIAGNOSTICS === '1') {
        console.info('[BeVans navegação]', { etapa, ms: Number.isFinite(duracaoMs) ? Math.max(0, Math.round(duracaoMs)) : null,
            resultado, ...(fonte ? { fonte } : {}) });
    }
}
