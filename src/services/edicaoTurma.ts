import { apiRequest } from '../config/api';
import { buscarTurmaMotorista, consultarVagasTurma, lerAssentos } from './turmas';
import { novoCadastroTurma, pontoTurmaValido, validarDadosTurma, validarTrajetoTurma, correspondeCadastro, type CadastroTurma, type PontoTurma } from './cadastroTurma';
import type { Turma } from '../types/turma';

export function dadosEdicaoTurma(turma: Turma): CadastroTurma {
    const ponto = (tipo: 'origem' | 'destino'): PontoTurma | null => {
        const nome = turma[`${tipo}Nome`], latitude = turma[`${tipo}Latitude`], longitude = turma[`${tipo}Longitude`];
        const candidato = typeof latitude === 'number' && typeof longitude === 'number' && typeof nome === 'string'
            ? { nome, latitude, longitude } : null;
        return pontoTurmaValido(candidato) ? candidato : null;
    };
    return { ...novoCadastroTurma(), nome: turma.nome ?? '', turno: turma.turno, capacidade: turma.capacidade == null ? '' : String(turma.capacidade),
        origem: ponto('origem'), destino: ponto('destino') };
}

export function validarEdicaoTurma(d: CadastroTurma, ocupados: number) {
    validarDadosTurma(d);
    if (lerAssentos(d.capacidade) < ocupados)
        throw new Error(`A capacidade não pode ser menor que os ${ocupados} passageiros aprovados.`);
}

export async function salvarEdicaoTurma(userId: string, turmaId: string, base: Turma, d: CadastroTurma, assertCurrent: () => void): Promise<Turma> {
    if (!/^[1-9]\d*$/.test(turmaId) || !Number.isSafeInteger(Number(turmaId)) || base.id !== Number(turmaId))
        throw new Error('Turma inválida.');
    validarDadosTurma(d); validarTrajetoTurma(d); assertCurrent();
    const [atual, vagas] = await Promise.all([buscarTurmaMotorista(userId, turmaId), consultarVagasTurma(turmaId)]);
    assertCurrent(); validarEdicaoTurma(d, vagas.ocupados);
    // Also reconciles a previous PUT whose response was lost.
    if (correspondeCadastro(atual, d) && vagas.capacidade === lerAssentos(d.capacidade)) return atual;
    const original = dadosEdicaoTurma(base);
    if (JSON.stringify(dadosEdicaoTurma(atual)) !== JSON.stringify(original))
        throw new Error('Os dados da turma mudaram em outro aparelho. Reabra a edição para revisar os dados atuais.');
    const pontoMudou = (tipo: 'origem' | 'destino') => JSON.stringify(original[tipo]) !== JSON.stringify(d[tipo]);
    const body = {
        ...(d.nome.trim() !== original.nome ? { nome: d.nome.trim() } : {}),
        ...(d.turno.trim() !== original.turno ? { turno: d.turno.trim() } : {}),
        ...(lerAssentos(d.capacidade) !== base.capacidade ? { capacidade: lerAssentos(d.capacidade) } : {}),
        ...(pontoMudou('origem') ? { origemNome: d.origem!.nome.trim(), origemLatitude: d.origem!.latitude, origemLongitude: d.origem!.longitude } : {}),
        ...(pontoMudou('destino') ? { destinoNome: d.destino!.nome.trim(), destinoLatitude: d.destino!.latitude, destinoLongitude: d.destino!.longitude } : {}),
    };
    let falha: unknown;
    try {
        await apiRequest<unknown>(`/turmas/${turmaId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) { falha = e; }
    assertCurrent();
    if (falha && (falha as { status?: number }).status && (falha as { status: number }).status >= 400 &&
        (falha as { status: number }).status < 500 && (falha as { status: number }).status !== 408) throw falha;
    const [confirmada, ocupacao] = await Promise.all([buscarTurmaMotorista(userId, turmaId), consultarVagasTurma(turmaId)]);
    assertCurrent();
    if (!correspondeCadastro(confirmada, d) || ocupacao.capacidade !== lerAssentos(d.capacidade)) {
        if (falha) throw falha;
        throw new Error('O servidor não confirmou todos os dados. Confira a turma antes de tentar novamente.');
    }
    return confirmada;
}
