type Etapa = 'amostra' | 'apresentacao' | 'desvio' | 'directions' | 'publicacao';
type Resultado = 'ok' | 'cancelada' | 'erro' | 'coordenada' | 'instante' | 'precisao' | 'salto' | 'fora' | 'contramao';

export function medirNavegacao(etapa: Etapa, duracaoMs: number, resultado: Resultado = 'ok') {
    if (process.env.EXPO_PUBLIC_NAV_DIAGNOSTICS === '1') {
        console.info('[BeVans navegação]', { etapa, ms: Math.max(0, Math.round(duracaoMs)), resultado });
    }
}
