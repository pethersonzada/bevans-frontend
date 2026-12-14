import {idSeguro,paginaValida} from '../types/validation.ts';
import type {Pagina} from '../types/index.ts';

export type Notificacao = {
    id: number;
    tipo: string;
    contextoTipo: string;
    contextoId: number;
    titulo: string;
    mensagem: string;
    criadaEm: string;
    lidaEm: string | null;
};

export type PreferenciasNotificacao = {
    pushOperacional: boolean;
    pushInformativo: boolean;
};

type PaginaSpring<T> = {
    content: T[];
    number: number;
    totalPages: number;
    totalElements: number;
};

export function parseNotificacao(value: unknown): Notificacao {
    const n = value as Notificacao | null;
    if (!n || typeof n !== 'object' || !Number.isSafeInteger(n.id) || n.id <= 0 ||
        !Number.isSafeInteger(n.contextoId) || n.contextoId <= 0 ||
        ['tipo', 'contextoTipo', 'titulo', 'mensagem'].some(key => typeof n[key as keyof Notificacao] !== 'string') ||
        !n.tipo || !n.contextoTipo || !n.titulo.trim() || typeof n.criadaEm!=='string' || !Number.isFinite(Date.parse(n.criadaEm)) ||
        !(n.lidaEm === null || (typeof n.lidaEm === 'string' && Number.isFinite(Date.parse(n.lidaEm))))) {
        throw new Error('O servidor retornou uma notificação inválida. Atualize o histórico.');
    }
    return n;
}

export function tituloEvento(n: Notificacao) {
    const tipos: Record<string, string> = {
        NOVA_SOLICITACAO: n.contextoTipo === 'EMBARQUE' ? 'Novo pedido de embarque' : 'Novo pedido de vínculo',
        SOLICITACAO_APROVADA: n.contextoTipo === 'EMBARQUE' ? 'Embarque autorizado' : 'Vínculo aprovado',
        SOLICITACAO_RECUSADA: n.contextoTipo === 'EMBARQUE' ? 'Pedido de embarque recusado' : 'Vínculo recusado',
        VIAGEM_INICIADA: 'Viagem iniciada', VIAGEM_FINALIZADA: 'Viagem finalizada', VIAGEM_CANCELADA: 'Viagem cancelada',
        EMBARQUE_CONFIRMADO: 'Embarque confirmado', DESEMBARQUE_CONFIRMADO: 'Desembarque confirmado',
        NOVA_INSCRICAO: 'Nova inscrição', INSCRICAO_CONFIRMADA: 'Inscrição confirmada', INSCRICAO_CANCELADA: 'Inscrição cancelada',
        VOCE_E_PROXIMO: 'Seu ponto é o próximo', VAN_APROXIMANDO: 'Van se aproximando', VAN_CHEGOU: 'Van no ponto',
        HORARIO_ALTERADO: 'Horário alterado', TRAJETO_ALTERADO: 'Trajeto alterado',
        PASSAGEIROS_AGUARDANDO: 'Passageiros aguardando', TODOS_EMBARCARAM: 'Todos embarcaram', NAO_EMBARCOU: 'Ausência registrada',
    };
    return tipos[n.tipo] || n.titulo;
}


export const endpointsNotificacoes={
 pagina:(pagina:number)=>{if(!Number.isSafeInteger(pagina)||pagina<0||pagina>2147483647)throw new Error('Página inválida.');return `/notificacoes?pagina=${pagina}&tamanho=20`;},
 naoLidas:'/notificacoes/nao-lidas',
 ler:(id:number|string)=>`/notificacoes/${idSeguro(id)}/leitura`,
 lerTodas:'/notificacoes/leitura',
 limpar:'/notificacoes',
 preferencias:'/notificacoes/preferencias',
 localizar:(id:number|string)=>`/notificacoes?localizarId=${idSeguro(id)}&pagina=0&tamanho=20`,
} as const;

export function parsePaginaNotificacoes(resposta:unknown,pagina:number):Pagina<Notificacao>{
 endpointsNotificacoes.pagina(pagina);
 const raw=resposta as Pagina<Notificacao>|PaginaSpring<Notificacao>|null;
 const resultado=raw&&typeof raw==='object'&&'content' in raw
  ?paginaValida<Notificacao>({itens:raw.content,pagina:raw.number,totalPaginas:raw.totalPages,total:raw.totalElements})
  :paginaValida<Notificacao>(raw);
 if(resultado.pagina!==pagina)throw new Error('O servidor retornou outra página de notificações.');
 const itens=resultado.itens.map(parseNotificacao);
 return {...resultado,itens:[...new Map(itens.map(n=>[n.id,n])).values()]};
}
export function parseContagemNotificacoes(value:unknown):number{
 if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw new Error('Contagem de notificações inválida.');
 return value;
}
export function parsePreferenciasNotificacao(value:unknown):PreferenciasNotificacao{
 const p=value as PreferenciasNotificacao|null;
 if(!p||typeof p.pushOperacional!=='boolean'||typeof p.pushInformativo!=='boolean')throw new Error('Preferências inválidas.');
 return {pushOperacional:p.pushOperacional,pushInformativo:p.pushInformativo};
}
export function paginaDisponivelNotificacoes(pagina:number,totalPaginas:number){
 return Math.min(pagina,Math.max(0,totalPaginas-1));
}
type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
export async function carregarCentralNotificacoes(api:Request,pagina:number,signal?:AbortSignal){
 const carregar=async(n:number)=>parsePaginaNotificacoes(await api(endpointsNotificacoes.pagina(n),{signal}),n);
 let [resultado,rawCount]=await Promise.all([carregar(pagina),api(endpointsNotificacoes.naoLidas,{signal})]);
 const naoLidas=parseContagemNotificacoes(rawCount);
 const ultima=paginaDisponivelNotificacoes(resultado.pagina,resultado.totalPaginas);
 if(resultado.pagina!==ultima)resultado=await carregar(ultima);
 if(signal?.aborted)throw new Error('Consulta cancelada.');
 return {...resultado,naoLidas};
}
