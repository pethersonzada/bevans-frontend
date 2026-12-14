
import { apiFetch, apiRequest, readApiError, readApiJson } from '../config/api';
import { recursoId, type Pagina } from './catalogo';
import {endpointsNotificacoes,parsePaginaNotificacoes,parseNotificacao,parseContagemNotificacoes,parsePreferenciasNotificacao,type Notificacao,type PreferenciasNotificacao} from '../../../../packages/notifications/index.ts';
export {parseNotificacao,tituloEvento,paginaDisponivelNotificacoes,type Notificacao,type PreferenciasNotificacao} from '../../../../packages/notifications/index.ts';


type PaginaSpring<T>={content:T[];number:number;totalPages:number;totalElements:number};

const listeners = new Set<() => void>();

export function onNotificacoesChanged(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function avisarNotificacoesChanged() {
    listeners.forEach(listener => listener());
}

export async function listarNotificacoes(
    pagina: number,
    signal?: AbortSignal
): Promise<Pagina<Notificacao>> {
    if (!Number.isSafeInteger(pagina) || pagina < 0) throw new Error('Página inválida.');
    const resposta = await apiRequest<
        Pagina<Notificacao> | PaginaSpring<Notificacao>
    >(endpointsNotificacoes.pagina(pagina), { signal });

    return parsePaginaNotificacoes(resposta,pagina);
}

export async function localizarNotificacaoComPagina(
    id: string,
    signal?: AbortSignal
) {
    const identificador = recursoId(id);
    type Localizacao = { aviso: Notificacao; pagina: number };
    const resposta = await apiRequest<Localizacao | Pagina<Notificacao> | PaginaSpring<Notificacao>>(
        endpointsNotificacoes.localizar(identificador), { signal }
    );
    if (resposta && typeof resposta === 'object' && 'aviso' in resposta) {
        const aviso = parseNotificacao(resposta.aviso);
        if (aviso.id !== identificador || !Number.isSafeInteger(resposta.pagina) || resposta.pagina < 0) {
            throw new Error('O servidor retornou uma localização de notificação inválida.');
        }
        return { aviso, pagina: resposta.pagina };
    }

    // Servidores anteriores ignoram o novo parâmetro e respondem com a primeira
    // página normal. Só essa resposta válida habilita a compatibilidade legada.
    // Um 404, erro de rede ou falha de autorização nunca dispara uma varredura.
    let pagina = 0;
    let r = parsePaginaNotificacoes(resposta, pagina);
    while (pagina < 100) {
        const aviso = r.itens.find(n => n.id === identificador);
        if (aviso) return { aviso, pagina };
        if (pagina + 1 >= r.totalPaginas || pagina + 1 >= 100) break;
        pagina++;
        r = await listarNotificacoes(pagina, signal);
    }

    throw new Error(
        'O aviso não está disponível no histórico recente da sua conta.'
    );
}

export async function localizarNotificacao(id: string, signal?: AbortSignal) {
    return (await localizarNotificacaoComPagina(id, signal)).aviso;
}

export async function marcarTodasComoLidas() {
    const r = await apiFetch(endpointsNotificacoes.lerTodas, { method: 'PUT' });
    if (!r.ok) throw await readApiError(r);
    avisarNotificacoesChanged();
}

export async function limparNotificacoes() {
    const r = await apiFetch(endpointsNotificacoes.limpar, { method: 'DELETE' });
    if (!r.ok) throw await readApiError(r);
    avisarNotificacoesChanged();
}

export async function contarNaoLidas(signal?: AbortSignal) {
    const r = await apiRequest<number>(
        endpointsNotificacoes.naoLidas,
        { signal }
    );

    return parseContagemNotificacoes(r);
}

export async function lerNotificacao(id: number) {
    const r = await apiFetch(
        endpointsNotificacoes.ler(id),
        { method: 'PUT' }
    );

    if (!r.ok) {
        throw await readApiError(r);
    }

    avisarNotificacoesChanged();
}

export async function preferenciasNotificacao(
    signal?: AbortSignal
) {
    const r = await apiRequest<PreferenciasNotificacao>(
        endpointsNotificacoes.preferencias,
        { signal }
    );

    return parsePreferenciasNotificacao(r);
}

export async function salvarPreferenciasNotificacao(
    dados: PreferenciasNotificacao
) {
    const r = await apiFetch(
        endpointsNotificacoes.preferencias,
        {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(parsePreferenciasNotificacao(dados)),
        }
    );

    if (!r.ok) {
        throw await readApiError(r);
    }
}

export async function registrarDispositivo(
    instalacaoId: string,
    token: string
) {
    if (
        !/^[A-Za-z0-9_-]{16,128}$/.test(instalacaoId) ||
        !token.trim()
    ) {
        throw new Error('Dispositivo inválido.');
    }

    const r = await apiFetch(
        '/notificacoes/dispositivos',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                instalacaoId,
                token,
                consentePush: true,
            }),
        }
    );

    if (!r.ok) {
        throw await readApiError(r);
    }

    const info = await readApiJson<{
        id: number;
        instalacaoId: string;
        ativo: boolean;
    }>(r);

    if (
        !info ||
        !Number.isSafeInteger(info.id) ||
        info.id <= 0 ||
        info.instalacaoId !== instalacaoId ||
        info.ativo !== true
    ) {
        throw new Error(
            'O servidor não confirmou o registro desta instalação. Tente novamente para conferir o estado.'
        );
    }
}

export async function revogarDispositivo(
    instalacaoId: string
) {
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(instalacaoId)) {
        throw new Error('Dispositivo inválido.');
    }

    const r = await apiFetch(
        `/notificacoes/dispositivos/${instalacaoId}`,
        {
            method: 'DELETE',
            timeoutMs: 5000,
        }
    );

    if (!r.ok) {
        throw await readApiError(r);
    }
}

export function destinoNotificacao(n: Notificacao) {
    const id = String(recursoId(n.contextoId));

    if (n.contextoTipo === 'VIAGEM') {
        return {
            pathname: '/controle-viagem' as const,
            params: {
                tipo: 'VIAGEM',
                id,
            },
        };
    }

    if (n.contextoTipo === 'EXECUCAO_EXCURSAO') {
        return {
            pathname: '/controle-viagem' as const,
            params: {
                tipo: 'EXCURSAO',
                id,
            },
        };
    }

    if (n.contextoTipo === 'ROTA_PUBLICA') {
        return {
            pathname: '/detalhe-rota' as const,
            params: { id },
        };
    }

    if (n.contextoTipo === 'EXCURSAO') {
        return {
            pathname: '/editar-excursao' as const,
            params: { id },
        };
    }

    return {
        pathname: '/(tabs)/home' as const,
    };
}

export async function destinoAutorizadoNotificacao(
    n: Notificacao,
    motorista: boolean,
    usuarioId?: string
) {
    const id = recursoId(n.contextoId);

    let path: string | null = null;

    switch (n.contextoTipo) {
        case 'TURMA':
        case 'SOLICITACAO_VAGA':
        case 'EMBARQUE': {
            if (!usuarioId) throw new Error('Entre novamente para consultar suas solicitações.');
            const usuario = recursoId(usuarioId);
            const turmas = await apiRequest<{ id: number }[]>(motorista
                ? `/turmas/motorista/${usuario}` : `/turmas/usuario/${usuario}/todas`);
            if (!Array.isArray(turmas)) throw new Error('Não foi possível confirmar suas turmas.');
            if (n.contextoTipo === 'TURMA' && !turmas.some(t => t.id === id)) throw new Error('Esta turma não está disponível para sua conta.');
            // Os IDs de vínculo e pedido não são IDs de turma/rota. A área consulta
            // apenas coleções autorizadas e nunca deduz a associação por esses IDs.
            return { pathname: '/solicitacoes' as const, params: { contexto: n.contextoTipo, avisoId: String(id) } };
        }
        case 'VIAGEM':
            path = `/operacoes/VIAGEM/${id}${motorista ? '' : '/minha'}`;
            break;

        case 'EXECUCAO_EXCURSAO':
            if (!motorista) {
                throw new Error(
                    'Consulte esta excursão pela página da sua inscrição.'
                );
            }

            path = `/operacoes/EXCURSAO/${id}`;
            break;

        case 'ROTA_PUBLICA':
            if(motorista){
                const rotas=await apiRequest<{id:number}[]>('/rotas-publicas/minhas');
                if(!Array.isArray(rotas)||!rotas.some(r=>r.id===id))throw new Error('Esta rota não pertence à sua conta.');
                return {pathname:'/editar-rota-publica' as const,params:{id:String(id)}};
            }
            path = `/rotas-publicas/${id}`;
            break;

        case 'EXCURSAO':
            if (!motorista) {
                throw new Error(
                    'Consulte esta excursão pela página da sua inscrição.'
                );
            }

            path = `/excursoes/${id}`;
            break;
        default:
            throw new Error('Este tipo de aviso ainda não possui uma ação disponível. Consulte o histórico.');
    }

    if (path) {
        const r = await apiRequest<unknown>(path);

        if (!r) {
            throw new Error(
                'Este recurso não está mais disponível.'
            );
        }
    }

    return destinoNotificacao(n);
}

export function mensagemErroNotificacao(error: unknown) {
    const e = error as {
        status?: number;
        kind?: string;
        message?: string;
        code?: string;
    };

    if(e?.code==='auth/retry-required')return e.message||'Autenticação renovada. Tente novamente após conferir o estado.';
    if (e?.status === 401 || e?.kind === 'session') return 'Sua sessão expirou. Entre novamente para consultar seus avisos.';
    if (e?.status === 403) return 'Você não tem permissão para consultar este recurso.';
    if (e?.status === 404) {
        return 'O recurso foi removido ou não está disponível para sua conta.';
    }

    if (e?.kind === 'network') {
        return 'Sem conexão. A central será atualizada quando a conexão retornar.';
    }

    return (
        e?.message ||
        'Não foi possível atualizar as notificações.'
    );
}
