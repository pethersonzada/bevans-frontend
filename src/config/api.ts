import { API_URL } from './config';
import { auth } from './firebase';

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
type TokenSnapshot = { token: string; version: number };
type RefreshAttempt = { rejected: string; version: number; result: Promise<TokenSnapshot>; retryAt: number };
type SessionState = ApiSession & {
    controller: AbortController; reason?: ApiError; token?: string; version: number;
    read?: Promise<TokenSnapshot>; refresh?: RefreshAttempt; last?: RefreshAttempt; cleanup?: AbortController;
};
let current: SessionState | null = null;
const responseSessions = new WeakMap<Response, ApiSession>();
const REFRESH_COOLDOWN_MS = 3000;
const MAX_AUTH_RETRIES = 1;
const sessionChanged = () => new ApiError('Sua sessão mudou. Entre novamente.', 'session', undefined, 'auth/session-changed');

function closeSession(session: SessionState, reason: ApiError) {
    if (session.reason) return;
    session.reason = reason;
    session.token = undefined;
    session.read = undefined;
    session.refresh = undefined;
    session.last = undefined;
    dataRevision++;
    session.controller.abort();
}
function synchronizeSession() {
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
function definitiveCode(code: unknown): string | undefined {
    switch (code) {
        case 'auth/id-token-revoked': case 'auth/token-revoked': case 'ID_TOKEN_REVOKED':
            return 'auth/id-token-revoked';
        case 'auth/user-disabled': case 'USER_DISABLED': return 'auth/user-disabled';
        case 'auth/user-token-expired': case 'auth/invalid-user-token': case 'auth/user-not-found':
        case 'auth/invalid-credential': case 'INVALID_ID_TOKEN': case 'INVALID_SESSION':
            return 'auth/invalid-session';
        default: return undefined;
    }
}
type Unauthorized = { kind: 'expired' | 'revoked' | 'invalid' | 'unknown'; code?: string };
function classifyUnauthorized(code: unknown): Unauthorized {
    if (code === 'ID_TOKEN_EXPIRED' || code === 'auth/id-token-expired' || code === 'TOKEN_EXPIRED')
        return { kind: 'expired', code: 'auth/id-token-expired' };
    const definitive = definitiveCode(code);
    if (definitive) return { kind: definitive === 'auth/id-token-revoked' ? 'revoked' : 'invalid', code: definitive };
    // The current server sends a generic 401; do not infer revocation from its message.
    return { kind: 'unknown' };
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
function snapshot(session: SessionState): TokenSnapshot {
    return { token: session.token!, version: session.version };
}
async function readToken(session: SessionState): Promise<TokenSnapshot> {
    assertApiSession(session);
    if (session.refresh) return session.refresh.result;
    if (session.last && Date.now() < session.last.retryAt) return session.last.result;
    if (session.read) return session.read;
    const version = session.version;
    const task = (async () => {
        let token: string;
        try { token = await session.owner.getIdToken(false); }
        catch (error) { return tokenFailure(session, error); }
        assertApiSession(session);
        if (session.refresh) return session.refresh.result;
        if (session.version !== version && session.token) return snapshot(session);
        if (token !== session.token) { session.token = token; session.version++; }
        return snapshot(session);
    })();
    session.read = task;
    void task.finally(() => { if (session.read === task) session.read = undefined; }).catch(() => {});
    return task;
}
function refreshToken(session: SessionState, rejected: TokenSnapshot): Promise<TokenSnapshot> {
    assertApiSession(session);
    if (session.refresh) return session.refresh.result;
    if (session.token && session.token !== rejected.token) return Promise.resolve(snapshot(session));
    const last = session.last;
    if (last && last.rejected === rejected.token &&
        (rejected.version < last.version || Date.now() < last.retryAt)) return last.result;
    const version = ++session.version;
    const attempt: RefreshAttempt = { rejected: rejected.token, version, retryAt: 0, result: undefined! };
    // Defer invocation so the flight is published before the SDK can resolve or reject.
    attempt.result = Promise.resolve().then(async () => {
        assertApiSession(session);
        try {
            const token = await session.owner.getIdToken(true);
            assertApiSession(session);
            session.token = token;
            return snapshot(session);
        } catch (error) {
            assertApiSession(session);
            attempt.retryAt = Date.now() + REFRESH_COOLDOWN_MS;
            return tokenFailure(session, error);
        }
    });
    session.refresh = session.last = attempt;
    void attempt.result.finally(() => { if (session.refresh === attempt) session.refresh = undefined; }).catch(() => {});
    return attempt.result;
}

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
    const headers = new Headers(initial);
    if (/\.loca\.lt(?:\/|$)/i.test(API_URL || '') && (!process.env.EXPO_PUBLIC_APP_ENV || process.env.EXPO_PUBLIC_APP_ENV === 'development')) headers.set('Bypass-Tunnel-Reminder', 'true');
    else headers.delete('Bypass-Tunnel-Reminder');
    headers.set('Authorization', `Bearer ${token}`);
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
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
            const response = await fetch(`${API_URL}/notificacoes/dispositivos/${installation}`, {
                method: 'DELETE', headers: authorizationHeaders(undefined, token), signal: controller.signal,
            });
            if (auth.currentUser !== owner || synchronizeSession() !== session) throw sessionChanged();
            if (!response.ok) throw new ApiError('Não foi possível revogar o dispositivo.', 'http', response.status);
        } finally { clearTimeout(timer); if(session.cleanup===controller)session.cleanup=undefined; }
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
    let message = messages[response.status] || `Não foi possível concluir a operação (HTTP ${response.status}).`;
    let code: string | undefined;
    try {
        const body = JSON.parse(text);
        const detail = body?.erro || body?.message || body?.detail;
        const codigo = body?.codigo || body?.code;
        if (typeof codigo === 'string' && codigo.trim()) code = codigo.trim();
        if (typeof detail === 'string' && detail.trim()) message = detail;
    } catch {
        if (text.trim() && !text.trim().startsWith('<')) message = text;
    }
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
export async function apiFetch(path: string, options: ApiOptions = {}): Promise<Response> {
    const { timeoutMs = 20000, affectsData, signal, ...requestOptions } = options;
    const session = getApiSession();
    const controller = new AbortController();
    let timedOut = false;
    const cancellation = () => session?.signal.aborted
        ? (session as SessionState).reason ?? sessionChanged()
        : new ApiError(timedOut ? 'O servidor demorou para responder. Tente novamente.' : 'Operação cancelada.', timedOut ? 'timeout' : 'aborted');
    const aborted = new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(cancellation()), { once: true });
    });
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    session?.signal.addEventListener('abort', abort, { once: true });
    if (signal?.aborted || session?.signal.aborted) controller.abort();
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    try {
        const execute = async () => {
            await auth.authStateReady();
            assertApiSession(session);
            if (!API_URL) throw new ApiError('O endereço do servidor não está configurado.', 'invalid-response');
            const check = () => {
                assertApiSession(session);
                if (controller.signal.aborted) throw cancellation();
            };
            const method = (requestOptions.method || 'GET').toUpperCase();
            const safe = ['GET', 'HEAD', 'OPTIONS'].includes(method);
            // Geocoding is a read-only query encoded as POST. The Firebase filter
            // rejects 401 before the provider is invoked; the JSON body is replayable.
            // affectsData:false alone never authorizes replay of an arbitrary mutation.
            const retryAllowed = safe || (method === 'POST' && path === '/geocoding/search' && affectsData === false && typeof requestOptions.body === 'string');
            const response = await authenticatedResponse(session, token => fetch(`${API_URL}${path}`, {
                ...requestOptions, headers: authorizationHeaders(requestOptions.headers, token), signal: controller.signal,
            }), check, retryAllowed);
            const body = await response.text();
            check();
            if (response.ok && (affectsData ?? !safe)) dataRevision++;
            const result = new Response([204, 205, 304].includes(response.status) ? null : body, {
                status: response.status, statusText: response.statusText, headers: response.headers,
            });
            responseSessions.set(result, session);
            return result;
        };
        return await Promise.race([execute(), aborted]);
    } catch (error) {
        if (error instanceof ApiError) throw error;
        if (session && !isApiSessionActive(session)) assertApiSession(session);
        if (controller.signal.aborted) throw cancellation();
        throw new ApiError('Não foi possível conectar ao servidor. Verifique sua conexão.', 'network');
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        session?.signal.removeEventListener('abort', abort);
    }
}

export async function apiRequest<T>(path: string, options: ApiOptions = {}): Promise<T | null> {
    const session = getApiSession();
    const value = await readApiJson<T>(await apiFetch(path, options));
    assertApiSession(session);
    return value;
}
