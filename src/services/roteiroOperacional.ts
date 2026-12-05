import { apiFetch, ApiError, readApiError, readApiJson } from '../config/api';
import { validarRoteiroOperacional, type PontoNavegacao } from './roteiroNavegacao';

export async function consultarRoteiroOperacional(viagemId: number, signal?: AbortSignal) {
    if (!Number.isSafeInteger(viagemId) || viagemId <= 0) throw new Error('Viagem inválida.');
    const resposta = await apiFetch(`/operacoes/VIAGEM/${viagemId}/roteiro`, {
        signal, headers: { 'Cache-Control': 'no-store' },
    });
    if (resposta.status === 409 || resposta.status === 503) {
        const erro = await readApiError(resposta);
        const orientacao = resposta.status === 409
            ? 'Roteiro indisponível ou viagem antiga sem snapshot completo. Não é seguro reconstruir os pontos pelo cadastro atual.'
            : 'O snapshot operacional está indisponível no servidor. Tente atualizar em instantes.';
        throw new ApiError(`${orientacao} ${erro.message}`, 'http', resposta.status);
    }
    return validarRoteiroOperacional(await readApiJson<unknown>(resposta));
}

/** Painel e pontos pertencem à mesma leitura transacional do servidor. */
export async function consultarSnapshotOperacional(viagemId: number, signal?: AbortSignal) {
    if (!Number.isSafeInteger(viagemId) || viagemId <= 0) throw new Error('Viagem inválida.');
    const resposta = await apiFetch(`/operacoes/VIAGEM/${viagemId}/snapshot`, {
        signal, headers: { 'Cache-Control': 'no-store' },
    });
    if (resposta.status === 409 || resposta.status === 503) {
        const erro = await readApiError(resposta);
        const orientacao = resposta.status === 409
            ? 'Roteiro indisponível ou viagem antiga sem snapshot completo. Confira a execução atual.'
            : 'O snapshot operacional está indisponível no servidor. Tente atualizar em instantes.';
        throw new ApiError(`${orientacao} ${erro.message}`, 'http', resposta.status, erro.code);
    }
    return lerSnapshot(resposta);
}

export function chaveParadaServidor(ponto: PontoNavegacao): string {
    if (ponto.tipo === 'ORIGEM' || ponto.tipo === 'DESTINO') return ponto.tipo;
    if (ponto.paradaId !== null) return `PARADA:${ponto.paradaId}`;
    if (ponto.passageiros.length === 1) return `PASSAGEIRO:${ponto.passageiros[0].id}`;
    throw new Error('Parada sem identificador oficial.');
}

async function lerSnapshot(resposta: Response) {
    const dados = await readApiJson<{ painel?: import('./conclusaoParada').PainelParadas; roteiro?: unknown; paradasConcluidas?: unknown }>(resposta);
    const painel = dados?.painel;
    if (!painel || !Number.isSafeInteger(painel.ordemRevisao) || painel.ordemRevisao! < 0)
        throw new Error('Revisão do roteiro oficial inválida.');
    const pontos = validarRoteiroOperacional(dados?.roteiro);
    if (dados?.paradasConcluidas !== undefined) {
        const chaves = dados.paradasConcluidas;
        const oficiais = pontos.slice(1).map(chaveParadaServidor);
        if (!Array.isArray(chaves) || new Set(oficiais).size !== oficiais.length ||
            chaves.length > oficiais.length || chaves.some((k, i) => k !== oficiais[i])) {
            throw new Error('Conclusões do roteiro oficial inválidas.');
        }
        painel.conclusoesServidor = pontos.slice(1, chaves.length + 1).map(p => p.chave);
    }
    return { painel, pontos };
}

export async function alterarConclusaoParada(viagemId: number, revisao: number, ponto: PontoNavegacao, concluida: boolean, signal?: AbortSignal) {
    if (!Number.isSafeInteger(viagemId) || viagemId <= 0 || !Number.isSafeInteger(revisao) || revisao < 0 || ponto.tipo === 'ORIGEM')
        throw new Error('Viagem ou parada inválida.');
    const resposta = await apiFetch(`/operacoes/VIAGEM/${viagemId}/paradas/conclusao`, {
        method: 'PUT', signal, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        body: JSON.stringify({ revisao, chave: chaveParadaServidor(ponto), concluida }),
    });
    const snapshot = await lerSnapshot(resposta);
    if (!snapshot.painel.conclusoesServidor || snapshot.painel.ordemRevisao !== revisao)
        throw new Error('Conclusão não confirmada pelo servidor.');
    return snapshot;
}
