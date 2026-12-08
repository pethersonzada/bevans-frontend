import type { MotivoGps, MotivoOrientacao } from './motorNavegacao';
import type { FonteGps } from './navigationLocation';
import type { CodigoDirecoes, EtapaDirecoes } from './direcoesNavegacao';

type Etapa = 'amostra' | 'apresentacao' | 'desvio' | 'directions' | 'directions-tentativa' | 'confianca' | 'publicacao' | 'transicao-parada' | 'directions-bloqueio' | 'geometria-candidata' | 'orientacao-restaurada' | 'episodio-restaurado';
type Resultado = 'ok' | 'cancelada' | 'erro' | 'fora' | 'contramao' |
    'permissao-aproximada' | 'somente-cache' | 'cache-sessao' | MotivoGps | MotivoOrientacao | CodigoDirecoes;
type Detalhes = { precisaoM?: number; lateralM?: number | null; angulo?: number | null;
    velocidadeKmh?: number; orientacaoEstimada?: boolean; etapaDirecoes?: EtapaDirecoes; http?: number; raioM?: number; motivoDirecoes?: string; consultasDirecoes?: number; bloqueioDirecoes?: string; tentativasEpisodio?: number; primeiraTentativaMs?: number | null;
    temDistancia?: boolean; temEta?: boolean; temManobra?: boolean; tentativaId?: string; revisao?: number; esperaMs?: number };

export function medirNavegacao(etapa: Etapa, duracaoMs: number, resultado: Resultado = 'ok', fonte?: FonteGps, detalhes?: Detalhes) {
    if (process.env.EXPO_PUBLIC_NAV_DIAGNOSTICS === '1') {
        console.info('[BeVans navegação]', { build: process.env.EXPO_PUBLIC_NAV_REVISION || 'nao-identificado', etapa, ms: Number.isFinite(duracaoMs) ? Math.max(0, Math.round(duracaoMs)) : null,
            resultado, ...(fonte ? { fonte } : {}), ...detalhes });
    }
}
