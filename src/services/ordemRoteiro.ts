import { apiRequest } from '../config/api';

export type ItemOrdem = { chave: string; nome: string; identificacao: string; estado: string; editavel: boolean };
export type OrdemRoteiro = { versao: string; origem: string; emMovimento: boolean; preferenciaSalva: boolean; fonteSugestao?: 'VIARIA' | 'APROXIMADA' | 'ORDEM_UNICA' | 'ORIGINAL'; itens: ItemOrdem[]; sugerida: string[] };
export type AcaoOrdem = 'SALVAR' | 'PREFERIDA' | 'AUTOMATICA' | 'USAR_PREFERIDA';

export function moverOrdem(itens: ItemOrdem[], chave: string, alvo: number): ItemOrdem[] {
    const atual = itens.findIndex(item => item.chave === chave);
    if (atual < 0 || atual === alvo || !itens[atual].editavel || !itens[alvo]?.editavel ||
        itens.slice(Math.min(atual, alvo), Math.max(atual, alvo) + 1).some(item => !item.editavel)) return itens;
    const nova = [...itens];
    const [item] = nova.splice(atual, 1);
    nova.splice(alvo, 0, item);
    return nova;
}

export async function consultarOrdem(path: string, signal: AbortSignal) {
    const ordem = await apiRequest<OrdemRoteiro>(path, { signal });
    if (!ordem || typeof ordem.versao !== 'string' || !Array.isArray(ordem.itens) || !Array.isArray(ordem.sugerida) ||
        ordem.itens.length < 2 || new Set(ordem.itens.map(p => p.chave)).size !== ordem.itens.length ||
        ordem.sugerida.length !== ordem.itens.length || new Set(ordem.sugerida).size !== ordem.itens.length ||
        ordem.sugerida.some(chave => !ordem.itens.some(p => p.chave === chave))) {
        throw new Error('O servidor não confirmou a ordem operacional.');
    }
    return ordem;
}

export async function salvarOrdem(path: string, ordem: OrdemRoteiro, itens: ItemOrdem[], acao: AcaoOrdem, signal: AbortSignal) {
    await apiRequest(path, {
        signal, method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versao: ordem.versao, chaves: itens.map(p => p.chave), acao }),
    });
}
