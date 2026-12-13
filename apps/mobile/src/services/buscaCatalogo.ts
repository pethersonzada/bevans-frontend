import type { FiltrosCatalogo, PaginaCursor, ResumoRotaCursor } from './catalogo';

export type EstadoBuscaCatalogo = {
    chave: string | null;
    itens: ResumoRotaCursor[];
    proximoCursor: number | null;
    fase: 'idle' | 'carregando' | 'pronto' | 'atualizando' | 'mais' | 'erro';
    erro: string;
    erroMais: string;
};
export const estadoInicialCatalogo: EstadoBuscaCatalogo = { chave: null, itens: [], proximoCursor: null, fase: 'idle', erro: '', erroMais: '' };
type Consulta = (filtros: FiltrosCatalogo, cursor: number | null, signal: AbortSignal) => Promise<PaginaCursor>;
type Agendar = (fn: () => void, ms: number) => () => void;
const agendarPadrao: Agendar = (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); };

export function criarBuscaCatalogo(consultar: Consulta, emitir: (estado: EstadoBuscaCatalogo) => void, agendar = agendarPadrao) {
    let estado = estadoInicialCatalogo;
    let atual: { filtros: FiltrosCatalogo; chave: string } | null = null;
    let cancelarTimer: (() => void) | null = null;
    let ativa: AbortController | null = null;
    let paginas = 0;
    let suspensa = false;
    const publicar = (patch: Partial<EstadoBuscaCatalogo>) => { estado = { ...estado, ...patch }; emitir(estado); };
    const interromper = () => { cancelarTimer?.(); cancelarTimer = null; ativa?.abort(); ativa = null; };
    const executar = async (cursor: number | null) => {
        const pesquisa = atual;
        if (!pesquisa || ativa || suspensa) return;
        const controller = new AbortController(); ativa = controller;
        const vigente = () => atual === pesquisa && ativa === controller && !controller.signal.aborted;
        try {
            const pagina = await consultar(pesquisa.filtros, cursor, controller.signal);
            if (!vigente()) return;
            const itens = cursor === null ? pagina.itens : [...estado.itens, ...pagina.itens];
            paginas = cursor === null ? 1 : paginas + 1;
            publicar({ itens, proximoCursor: pagina.proximoCursor, fase: 'pronto', erro: '', erroMais: '' });
        } catch (error) {
            if (!vigente()) return;
            const mensagem = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
                ? error.message : 'Não foi possível carregar o catálogo.';
            if (cursor === null) publicar({ fase: 'erro', erro: mensagem });
            else publicar({ fase: 'pronto', erroMais: mensagem });
        } finally { if (ativa === controller) ativa = null; }
    };
    const iniciar = () => { cancelarTimer?.(); cancelarTimer = null; void executar(null); };
    const busca = {
        pesquisar(filtros: FiltrosCatalogo, chave: string, imediata = false) {
            if (atual?.chave === chave) {
                if (imediata && cancelarTimer) iniciar();
                return;
            }
            interromper();
            paginas = 0;
            atual = { filtros: { ...filtros }, chave };
            publicar({ ...estadoInicialCatalogo, chave, fase: 'carregando' });
            if (imediata) iniciar(); else cancelarTimer = agendar(iniciar, 350);
        },
        carregarMais(retry = false) {
            if (suspensa || !atual || ativa || cancelarTimer || estado.fase !== 'pronto' || estado.proximoCursor === null || (estado.erroMais && !retry)) return;
            const cursor = estado.proximoCursor;
            publicar({ fase: 'mais', erroMais: '' });
            void executar(cursor);
        },
        atualizar() {
            if (suspensa || !atual || estado.fase === 'carregando' || estado.fase === 'atualizando') return;
            interromper();
            publicar({ fase: 'atualizando', erro: '', erroMais: '' });
            void executar(null);
        },
        suspender() {
            suspensa = true;
            interromper();
            // Preserva páginas concluídas, descartando somente trabalho em trânsito.
            if (estado.fase === 'carregando') publicar({ fase: 'idle' });
            else if (estado.fase === 'mais' || estado.fase === 'atualizando')
                publicar({ fase: paginas ? 'pronto' : 'idle' });
        },
        retomar(filtros: FiltrosCatalogo, chave: string) {
            suspensa = false;
            if (atual?.chave !== chave || estado.fase === 'idle') {
                atual = null;
                busca.pesquisar(filtros, chave);
                return;
            }
            // Foco não invalida uma lista já paginada; refresh explícito pode fazê-lo.
            if (paginas <= 1) busca.atualizar();
        },
        cancelar() { interromper(); atual = null; paginas = 0; suspensa = false; estado = estadoInicialCatalogo; },
    };
    return busca;
}
