// Registro em memória: uma tela proprietária, nenhuma coordenada, nome ou token.
export type ResumoCompacto = {
    instrucao: string; distanciaManobra: number | null; eta: number | null;
    destinoEta: 'viagem' | 'parada'; paradasRestantes: number; online: boolean; validoAte: number;
};
export type EstadoCompacto = { uid: string; habilitado: boolean; emMapa: boolean; resumo: ResumoCompacto | null };
export const RECUPERANDO = 'Recuperando orientação';
export function textoManobra(tipo: string): string {
    if (tipo.startsWith('arrive')) return 'Chegue à próxima parada';
    if (tipo.includes('uturn')) return 'Faça o retorno';
    if (tipo.includes('roundabout') || tipo.includes('rotary')) return 'Siga pela rotatória';
    if (tipo.includes('left')) return 'Vire à esquerda';
    if (tipo.includes('right')) return 'Vire à direita';
    if (tipo.includes('straight') || tipo.startsWith('continue')) return 'Siga em frente';
    return 'Confira o trajeto no mapa';
}
export function resumoVigente(resumo: ResumoCompacto | null, agora: number) {
    return resumo && Number.isFinite(resumo.validoAte) && agora < resumo.validoAte &&
        resumo.validoAte - agora <= 15000 ? resumo : null;
}
export function criarControleCompacto() {
    let proprietario: object | null = null;
    let estado: EstadoCompacto | null = null;
    const ouvintes = new Set<() => void>();
    function notificar() { for (const fn of ouvintes) fn(); }
    return {
        adquirir(owner: object, uid: string) {
            if (proprietario && proprietario !== owner) return false;
            proprietario = owner; estado = { uid, habilitado: false, emMapa: true, resumo: null }; notificar();
            return true;
        },
        possui(owner: object) { return proprietario === owner; },
        atualizar(owner: object, parcial: Partial<Omit<EstadoCompacto,'uid'>>) {
            if (proprietario !== owner || !estado) return;
            estado = { ...estado, ...parcial }; notificar();
        },
        liberar(owner: object) {
            if (proprietario !== owner) return;
            proprietario = null; estado = null; notificar();
        },
        consultar: () => estado,
        assinar(fn: () => void) { ouvintes.add(fn); return () => { ouvintes.delete(fn); }; },
    };
}
export const navegacaoCompacta = criarControleCompacto();
