import { apiFetch, readApiError, apiRequest } from '../config/api';
import {caminhoPosicao,criarAmostraPosicao} from '../../../../packages/tracking/index.ts';

// O servidor já confirmou o encerramento; falhas locais não revertem esse resultado.
async function encerrarGpsLocal(viagemId: number) {
    try { await (await import('./gpsSegundoPlano')).pararGpsSegundoPlano('VIAGEM', String(viagemId)); }
    catch { /* A task também revalida o estado oficial e não publica em viagem encerrada. */ }
}

function turmaIdValido(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Selecione uma turma válida.');
}

export async function iniciarViagem(turmaId: number, sentido: 'IDA' | 'VOLTA') {
    turmaIdValido(turmaId);
    if (sentido !== 'IDA' && sentido !== 'VOLTA') throw new Error('Sentido de viagem inv?lido.');
    const response = await apiFetch('/rota/iniciar', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ turmaId, sentido, modalidade: 'PRIVADA' }) });
    if (!response.ok) throw await readApiError(response);
}

// Publica??es possuem execu??o pr?pria e n?o devem iniciar viagens privadas.
export async function iniciarViagemPublica(rotaPublicaId: number, sentido: 'IDA' | 'VOLTA') {
    turmaIdValido(rotaPublicaId);
    if (sentido !== 'IDA' && sentido !== 'VOLTA') throw new Error('Sentido de viagem inv?lido.');
    const response = await apiFetch(`/rotas-publicas/${rotaPublicaId}/iniciar`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sentido }),
    });
    if (!response.ok) throw await readApiError(response);
}

export async function encerrarViagem(turmaId: number, viagemId: number) {
    turmaIdValido(turmaId);
    turmaIdValido(viagemId);
    const response = await apiFetch(`/rota/encerrar?turmaId=${turmaId}&viagemId=${viagemId}`, { method: 'POST' });
    if (!response.ok) throw await readApiError(response);
    await encerrarGpsLocal(viagemId);
}

import type {EstadoViagem} from '../../../../packages/types/index.ts';
import {criarViagens,finalizadaEsperada} from '../../../../packages/operations/viagens/index.ts';
export type {EstadoViagem};
const viagensCompartilhadas=criarViagens((path,options)=>apiRequest(path,options),async(path,options)=>{const response=await apiFetch(path,options);if(!response.ok)throw await readApiError(response);},encerrarGpsLocal);
export const consultarEstadoViagem=viagensCompartilhadas.consultarEstadoViagem;
export const encerrarViagemConferida=viagensCompartilhadas.encerrarViagemConferida;
export async function concluirIdaConferida(turmaId: number, viagemId: number, motivo?: string): Promise<void> {
    return concluirIda(turmaId, viagemId, 'concluir-ida', motivo);
}

export async function concluirIdaColetivaConferida(turmaId: number, viagemId: number): Promise<void> {
    return concluirIda(turmaId, viagemId, 'concluir-ida-coletiva');
}

async function concluirIda(turmaId: number, viagemId: number, acao: 'concluir-ida' | 'concluir-ida-coletiva', motivo?: string): Promise<void> {
    turmaIdValido(turmaId); turmaIdValido(viagemId);
    try {
        await apiRequest<void>(`/operacoes/VIAGEM/${viagemId}/${acao}`, {
            method: 'POST',
            ...(motivo !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ motivo }) } : {}),
        });
        await encerrarGpsLocal(viagemId);
    } catch (error) {
        // A resposta pode ter se perdido depois do commit. Não repetir a escrita.
        let estado: EstadoViagem;
        try { estado = await consultarEstadoViagem(turmaId); }
        catch { throw new Error('O encerramento não foi confirmado. Atualize o estado antes de tentar novamente.'); }
        if (finalizadaEsperada(estado, viagemId)) { await encerrarGpsLocal(viagemId); return; }
        throw error;
    }
}
export {TrocaViagemError} from '../../../../packages/operations/viagens/index.ts';
export const cancelarViagemConferida=viagensCompartilhadas.cancelarViagemConferida;
export const reiniciarViagem=viagensCompartilhadas.reiniciarViagem;

export async function enviarPosicaoVan(viagemId: number, latitude: number, longitude: number, signal?: AbortSignal,
    amostra?: { precisao: number; observadoEm: string; velocidade?: number }) {
    if (!Number.isSafeInteger(viagemId) || viagemId <= 0) throw new Error('Viagem inválida.');
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
        throw new Error('Coordenadas da van inválidas.');
    }
    if (!amostra || !Number.isFinite(amostra.precisao) || amostra.precisao < 0) throw new Error('Precisão GPS indisponível.');
    const response = await apiFetch(caminhoPosicao('VIAGEM',viagemId), { method: 'PUT', signal, timeoutMs: 8000, affectsData: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(criarAmostraPosicao({ latitude, longitude, ...amostra },`gps-${Date.now()}-${Math.random().toString(36).slice(2)}`)),
    });
    if (!response.ok) throw await readApiError(response);
}
