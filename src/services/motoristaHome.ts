import { apiFetch, apiRequest, readApiError } from '../config/api';
import { recursoId } from './catalogo';
import type { PassageiroTurma, SolicitacaoTurma } from '../types/turma';
export { listarTurmasMotorista as fetchTurmasMotorista } from './turmas';

async function fetchList<T>(path: string): Promise<T[]> {
    const data = await apiRequest<T[]>(path);
    if (!Array.isArray(data)) throw new Error('O servidor retornou uma lista inválida. Tente novamente.');
    return data;
}

export async function fetchPassageirosTurma(turmaId: number) {
    const lista = await fetchList<PassageiroTurma>(`/turmas/${recursoId(turmaId)}/passageiros`);
    const ids = new Set<number>();
    for (const p of lista) {
        if (!p || !Number.isSafeInteger(p.id) || p.id <= 0 || ids.has(p.id) ||
            typeof p.nome !== 'string' || (p.status != null && typeof p.status !== 'string'))
            throw new Error('O servidor retornou uma lista de passageiros inválida.');
        ids.add(p.id);
    }
    return lista;
}

/** O resumo só usa passageiros e estados oficiais da consulta atual. */
export function resumoPresencas(lista: PassageiroTurma[]) {
    const resultado = { total: lista.length, ida: 0, volta: 0, ausentes: 0, pendentes: 0 };
    for (const p of lista) {
        switch (p.status) {
            case 'AMBOS': resultado.ida++; resultado.volta++; break;
            case 'IDA': resultado.ida++; break;
            case 'VOLTA': resultado.volta++; break;
            case 'NAO_VOU': resultado.ausentes++; break;
            default: resultado.pendentes++;
        }
    }
    return resultado;
}

/** Compara identidade e resposta, não apenas a quantidade nem a ordem do JSON. */
export function assinaturaPresencas(lista: PassageiroTurma[]) {
    return JSON.stringify(lista.map(p => [p.id, p.status ?? null] as const).sort((a,b) => a[0] - b[0]));
}
export function fetchSolicitacoesTurma(turmaId: number) {
    return fetchList<SolicitacaoTurma>(`/turmas/${recursoId(turmaId)}/pendentes`);
}

export async function removerPassageiroTurma(turmaId: number, passageiroId: number): Promise<void> {
    const response = await apiFetch(`/turmas/${recursoId(turmaId)}/alunos/${recursoId(passageiroId)}`, { method: 'DELETE' });
    if (!response.ok) throw await readApiError(response);
}
