import { apiFetch, ApiError, readApiError, readApiJson } from '../config/api';
import { validarRoteiroOperacional } from './roteiroNavegacao';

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

async function lerSnapshot(resposta: Response) {
    const dados = await readApiJson<{ painel?: import('./conclusaoParada').PainelParadas; roteiro?: unknown; paradasConcluidas?: unknown }>(resposta);
    const painel = dados?.painel;
    if (!painel || !Number.isSafeInteger(painel.ordemRevisao) || painel.ordemRevisao! < 0)
        throw new Error('Revisão do roteiro oficial inválida.');
    const pontos = validarRoteiroOperacional(dados?.roteiro);
    if (dados?.paradasConcluidas !== undefined) {
        const chaves = dados.paradasConcluidas;
        if (!Array.isArray(chaves) || chaves.length >= pontos.length ||
            chaves.some((chave, i) => typeof chave !== 'string' || chave !== pontos[i + 1].chave))
            throw new Error('Conclusões do roteiro oficial inválidas.');
        painel.paradasConcluidas = chaves;
    }
    return { painel, pontos };
}

export async function registrarConclusaoOficial(viagemId: number, revisao: number, chave: string, concluida: boolean, signal?: AbortSignal) {
    if (!Number.isSafeInteger(viagemId) || viagemId <= 0 || !Number.isSafeInteger(revisao) || revisao < 0)
        throw new Error('Viagem ou revisão inválida.');
    const resposta = await apiFetch(`/operacoes/VIAGEM/${viagemId}/paradas/conclusao`, {
        method: 'PUT', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisao, chave, concluida }),
    });
    const snapshot = await lerSnapshot(resposta);
    if (snapshot.painel.referenciaId !== viagemId || snapshot.painel.ordemRevisao !== revisao ||
        !snapshot.painel.paradasConcluidas || snapshot.painel.paradasConcluidas.includes(chave) !== concluida)
        throw new Error('A confirmação não corresponde ao pedido. Atualize o roteiro.');
    return snapshot;
}
