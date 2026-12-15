import { API_URL } from './config';
import { auth } from './firebase';
import {fetch as expoFetch} from 'expo/fetch';
// SDK 57: o adapter Expo aplica redirect:error no OkHttp, ao contrário de depender de um polyfill global.
const transporteNativo=expoFetch as unknown as typeof fetch;
import {criarRenovacaoToken,definitiveCode,classifyUnauthorized,limparTokens,type TokenState} from '../../../../packages/auth/index.ts';
import {cabecalhosAutorizados,executarComCancelamento,metodoSeguro,requisitarHTTP,materializarResposta,interpretarErroHTTP,criarBarreiraOperacional,rotaReservaAtualizacao,encerramentoSeguro} from '../../../../packages/api/index.ts';

export type ApiErrorKind = 'http' | 'network' | 'firebase' | 'timeout' | 'aborted' | 'session' | 'invalid-response';

export class ApiError extends Error {
    constructor(message: string, public readonly kind: ApiErrorKind, public readonly status?: number, public readonly code?: string) {
        super(message);
        this.name = 'ApiError';
    }
}

// Um 404 só é terminal quando o chamador conhece o recurso consultado.
export class ResourceUnavailableError extends ApiError {
    constructor(public readonly resource: 'turma' | 'viagem', public readonly resourceId: string,
        public readonly original?: ApiError) {
        super(original?.message ?? 'A turma não está mais disponível para sua conta.',
            'http', original?.status, original?.code);
        this.name = 'ResourceUnavailableError';
    }
}

type ResourceListener = (error: ResourceUnavailableError) => void;
const resourceListeners = new Set<{session: ApiSession | null; listener: ResourceListener}>();
export function apiAccountUid(){return getApiSession()?.owner.uid;}
export function onResourceUnavailable(listener: ResourceListener){
    const entry={session:getApiSession(),listener};
    resourceListeners.add(entry);
    return ()=>{resourceListeners.delete(entry);};
}
// Eventos são efêmeros e vinculados à identidade Firebase que iniciou a operação.
export function notifyResourceUnavailable(owner:typeof auth.currentUser,error:ResourceUnavailableError,origin?:ApiSession){
    const session=getApiSession();
    if(!session || session.owner!==owner || (origin && origin!==session)) return;
    for(const entry of resourceListeners) {
        if(!isApiSessionActive(session)) return;
        if(entry.session===session) entry.listener(error);
    }
}

const expiredListeners = new Set<() => void>();
let dataRevision = 0;
export function getApiDataRevision() { synchronizeSession(); return dataRevision; }
export function onSessionExpired(listener: () => void) {
    expiredListeners.add(listener);
    return () => { expiredListeners.delete(listener); };
}


export type ApiSession = { readonly owner: NonNullable<typeof auth.currentUser>; readonly signal: AbortSignal };
type SessionState = ApiSession & TokenState & {controller:AbortController;reason?:ApiError;cleanup?:AbortController};
let current: SessionState | null = null;
const responseSessions = new WeakMap<Response, ApiSession>();
const MAX_AUTH_RETRIES = 1;
const sessionChanged = () => new ApiError('Sua sessão mudou. Entre novamente.', 'session', undefined, 'auth/session-changed');

function closeSession(session: SessionState, reason: ApiError) {
    if (session.reason) return;
    session.reason = reason;
    limparTokens(session);
    dataRevision++;
    session.controller.abort();
}
function synchronizeSession():SessionState|null {
    const owner = auth.currentUser;
    if (current?.owner === owner) return current;
    if (current) { current.cleanup?.abort(); closeSession(current, sessionChanged()); }
    if (!owner) return current = null;
    const controller = new AbortController();
    return current = { owner, controller, signal: controller.signal, version: 0 };
}
// Invalidate before Firebase publishes a new identity, even for A -> null -> A.
auth.beforeAuthStateChanged?.(next => {
    if (current && current.owner !== next) {
        current.cleanup?.abort();
        closeSession(current, new ApiError('Sua sessão mudou. Entre novamente.', 'session', undefined, 'auth/session-transition'));
    }
}, () => {
    // Firebase may roll back a blocked transition. Restore a new generation,
    // never reopen the previous one or reuse its token/requests.
    if (current?.reason?.code === 'auth/session-transition' && current.owner === auth.currentUser) {
        current = null;
        synchronizeSession();
    }
});
auth.onAuthStateChanged?.(owner => { if (owner === auth.currentUser) synchronizeSession(); });

export function getApiSession(): ApiSession | null {
    const session = synchronizeSession();
    return session && !session.reason ? session : null;
}
export function isApiSessionActive(session: ApiSession | null): boolean {
    return !!session && synchronizeSession() === session && !session.signal.aborted;
}
export function assertApiSession(session: ApiSession | null): asserts session is ApiSession {
    if (!isApiSessionActive(session)) throw (session as SessionState | null)?.reason ?? sessionChanged();
}
function expireSession(session: SessionState, code: string): never {
    assertApiSession(session);
    const reason = new ApiError('Sua sessão terminou. Entre novamente.', 'session', 401, code);
    closeSession(session, reason);
    for (const listener of expiredListeners) { try { listener(); } catch { /* Other session observers must still run. */ } }
    throw reason;
}
function tokenFailure(session: SessionState, error: unknown): never {
    assertApiSession(session);
    const code = (error as { code?: unknown })?.code;
    const definitive = definitiveCode(code);
    if (definitive) return expireSession(session, definitive);
    if (code === 'auth/network-request-failed')
        throw new ApiError('Não foi possível conectar ao serviço de autenticação. Tente novamente.', 'network', undefined, 'auth/network-request-failed');
    // Unknown SDK errors are not evidence of revocation. Do not propagate raw SDK messages.
    throw new ApiError('A autenticação está temporariamente indisponível. Tente novamente.', 'firebase', undefined, 'auth/temporarily-unavailable');
}
const {readToken,refreshToken}=criarRenovacaoToken<SessionState>(assertApiSession,tokenFailure);

export async function authenticatedResponse<R extends { status: number; text(): Promise<string> }>(
    handle: ApiSession, send: (token: string) => Promise<R>, check: () => void, retryAllowed: boolean
): Promise<R> {
    const session = handle as SessionState;
    assertApiSession(session);
    check();
    let used = await readToken(session);
    for (let retries = 0; ; retries++) {
        assertApiSession(session); check();
        const response = await send(used.token);
        assertApiSession(session); check();
        if (response.status !== 401) return response;
        const failure = await readApiError(response as unknown as Response);
        assertApiSession(session); check();
        const unauthorized = classifyUnauthorized(failure.code);
        const latest = session.version === used.version && session.token === used.token;
        if (latest && (unauthorized.kind === 'revoked' || unauthorized.kind === 'invalid'))
            return expireSession(session, unauthorized.code!);
        if (retries >= MAX_AUTH_RETRIES) {
            if (latest) return expireSession(session, 'auth/invalid-session');
            throw new ApiError('A autenticação mudou. Consulte novamente.', 'http', 401, 'auth/retry-required');
        }
        used = await refreshToken(session, used);
        assertApiSession(session); check();
        if (!retryAllowed) throw new ApiError(
            'Autenticação renovada. Confira o estado da operação antes de tentar novamente.',
            'http', 401, 'auth/retry-required');
    }
}

function authorizationHeaders(initial: HeadersInit | undefined, token: string) {
    const headers = cabecalhosAutorizados(initial,token);
    if (/\.loca\.lt(?:\/|$)/i.test(API_URL || '') && (!process.env.EXPO_PUBLIC_APP_ENV || process.env.EXPO_PUBLIC_APP_ENV === 'development')) headers.set('Bypass-Tunnel-Reminder', 'true');
    else headers.delete('Bypass-Tunnel-Reminder');
    return headers;
}

// A voluntary logout may perform only the existing push revocation, using the
// already acquired credential. It cannot refresh, replay, or authorize other calls.
export function beginApiLogout(owner: typeof auth.currentUser): (installation: string) => Promise<void> {
    const session = synchronizeSession();
    const token = session && session.owner === owner && !session.reason ? session.token : undefined;
    if (session && session.owner === owner) closeSession(session, sessionChanged());
    let used = false;
    return async installation => {
        if (used || !session || !owner || !token || !API_URL || auth.currentUser !== owner ||
            synchronizeSession() !== session || !/^[A-Za-z0-9_-]{16,128}$/.test(installation))
            throw sessionChanged();
        used = true;
        const controller = new AbortController();
        session.cleanup = controller;
        const base=API_URL;
        try {
            await executarComCancelamento(async(signal,conferir)=>{
                const response=await requisitarHTTP(transporteNativo,base,`/notificacoes/dispositivos/${installation}`,{
                    method:'DELETE',headers:authorizationHeaders(undefined,token),signal,
                },token);
                conferir();
                if(auth.currentUser!==owner||synchronizeSession()!==session)throw sessionChanged();
                if(!response.ok)throw new ApiError('Não foi possível revogar o dispositivo.','http',response.status);
            },{timeoutMs:5000,signals:[controller.signal],erro:cause=>cause==='aborted'?sessionChanged():new ApiError('A revogação demorou. Confira o dispositivo.','timeout')});
        } finally { if(session.cleanup===controller)session.cleanup=undefined; }
    };
}

export function errorMessage(error: unknown, fallback = 'Não foi possível concluir a operação.') {
    return error instanceof Error ? error.message : fallback;
}

export async function readApiError(response: Response): Promise<ApiError> {
    const session = responseSessions.get(response);
    if (session) assertApiSession(session);
    const text = await response.text();
    if (session) assertApiSession(session);
    const messages:Record<number,string>={403:'Você não tem permissão para esta operação.',404:'O recurso não está disponível para sua conta.',409:'Os dados mudaram ou há vínculos que impedem esta alteração. Atualize e tente novamente.',503:'O serviço está temporariamente indisponível. Tente novamente em instantes.'};
    const {message,code}=interpretarErroHTTP(response.status,text,messages[response.status]);
    return new ApiError(message, 'http', response.status, code);
}

export async function readApiJson<T>(response: Response): Promise<T | null> {
    if (!response.ok) throw await readApiError(response);
    const session = responseSessions.get(response);
    if (session) assertApiSession(session);
    const text = await response.text();
    if (session) assertApiSession(session);
    if (!text.trim()) return null;
    try { return JSON.parse(text) as T; }
    catch { throw new ApiError('O servidor retornou uma resposta inválida.', 'invalid-response', response.status); }
}

type ApiOptions = RequestInit & { timeoutMs?: number; affectsData?: boolean };

// Preserve Response for callers that handle individual HTTP statuses.
const barreiraOperacional=criarBarreiraOperacional();
export const estadoMutacoesAtualizacao=barreiraOperacional.snapshot;
export const prepararBarreiraAtualizacao=barreiraOperacional.prepareMaintenance;
const gpsForeground=new Set<object>();
export function registrarGpsAtualizacao(){const token={};gpsForeground.add(token);return()=>{gpsForeground.delete(token);};}
export function gpsForegroundAtualizacao(){return gpsForeground.size>0;}
export async function apiFetch(path: string, options: ApiOptions = {}): Promise<Response> {
    const { timeoutMs = 20000, affectsData, signal, ...requestOptions } = options;
    const session = getApiSession();
    const method=(requestOptions.method||'GET').toUpperCase();
    const mutation=!metodoSeguro(method)&&!rotaReservaAtualizacao(path)&&!(method==='POST'&&path==='/geocoding/search'&&affectsData===false&&typeof requestOptions.body==='string');
    let complete:((confirmed:boolean)=>void)|undefined;
    let confirmed=false;
    const cancellation = (cause:'timeout'|'aborted') => session?.signal.aborted
        ? (session as SessionState).reason ?? sessionChanged()
        : new ApiError(cause==='timeout'?'O servidor demorou para responder. Tente novamente.':'Operação cancelada.',cause);
    try {
        if(mutation){
            const safeEnd=encerramentoSeguro(method,path);
            if(barreiraOperacional.snapshot().locked&&!safeEnd)throw new ApiError('Instalação pendente; alterações bloqueadas.','http',409);
            complete=barreiraOperacional.begin(safeEnd);
        }
        return await executarComCancelamento(async (transportSignal,conferir) => {
            await auth.authStateReady();
            assertApiSession(session);
            const base=API_URL;
            if (!base) throw new ApiError('O endereço do servidor não está configurado.', 'invalid-response');
            const check = () => {assertApiSession(session);conferir();};
            const method = (requestOptions.method || 'GET').toUpperCase();
            const safe = metodoSeguro(method);
            const retryAllowed = safe || (method === 'POST' && path === '/geocoding/search' && affectsData === false && typeof requestOptions.body === 'string');
            const response = await authenticatedResponse(session, token => requisitarHTTP(transporteNativo,base,path,{
                ...requestOptions,headers:authorizationHeaders(requestOptions.headers,token),signal:transportSignal,
            },token), check, retryAllowed);
            const body = await response.text();
            check();
            if (response.ok && (affectsData ?? !safe)) dataRevision++;
            const result = materializarResposta(response,body);
            responseSessions.set(result, session);
            confirmed=response.ok||(response.status>=400&&response.status<500&&response.status!==408);
            return result;
        },{timeoutMs,signals:[signal,session?.signal],erro:cancellation});
    } catch(error) {
        if(error instanceof ApiError)throw error;
        if(session&&!isApiSessionActive(session))assertApiSession(session);
        throw new ApiError('Não foi possível conectar ao servidor. Verifique sua conexão.','network');
    } finally { complete?.(confirmed); }
}

export async function apiRequest<T>(path: string, options: ApiOptions = {}): Promise<T | null> {
    const session = getApiSession();
    const value = await readApiJson<T>(await apiFetch(path, options));
    assertApiSession(session);
    return value;
}
