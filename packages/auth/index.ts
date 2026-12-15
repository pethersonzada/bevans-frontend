// Renovação single-flight por geração de sessão, sem dependência do SDK Firebase.
export type TokenOwner={uid:string;getIdToken(forceRefresh?:boolean):Promise<string>};
export type TokenSnapshot={token:string;version:number};
export type RefreshAttempt={rejected:string;version:number;result:Promise<TokenSnapshot>;retryAt:number};
export type TokenState={owner:TokenOwner;token?:string;version:number;read?:Promise<TokenSnapshot>;refresh?:RefreshAttempt;last?:RefreshAttempt};
export function definitiveCode(code: unknown): string | undefined {
    switch (code) {
        case 'auth/id-token-revoked': case 'auth/token-revoked': case 'ID_TOKEN_REVOKED':
            return 'auth/id-token-revoked';
        case 'auth/user-disabled': case 'USER_DISABLED': return 'auth/user-disabled';
        case 'auth/user-token-expired': case 'auth/invalid-user-token': case 'auth/user-not-found':
        case 'auth/invalid-refresh-token': case 'auth/invalid-grant':
        case 'auth/invalid-credential': case 'INVALID_ID_TOKEN': case 'INVALID_SESSION':
            return 'auth/invalid-session';
        default: return undefined;
    }
}
type Unauthorized = { kind: 'expired' | 'revoked' | 'invalid' | 'unknown'; code?: string };
export function classifyUnauthorized(code: unknown): Unauthorized {
    if (code === 'ID_TOKEN_EXPIRED' || code === 'auth/id-token-expired' || code === 'TOKEN_EXPIRED')
        return { kind: 'expired', code: 'auth/id-token-expired' };
    const definitive = definitiveCode(code);
    if (definitive) return { kind: definitive === 'auth/id-token-revoked' ? 'revoked' : 'invalid', code: definitive };
    // The current server sends a generic 401; do not infer revocation from its message.
    return { kind: 'unknown' };
}

export function criarRenovacaoToken<S extends TokenState>(conferir:(session:S)=>void,tokenFailure:(session:S,error:unknown)=>never,agora=()=>Date.now()){
function snapshot(session: S): TokenSnapshot {
    return { token: session.token!, version: session.version };
}
async function readToken(session: S): Promise<TokenSnapshot> {
    conferir(session);
    if (session.refresh) return session.refresh.result;
    if (session.last && agora() < session.last.retryAt) return session.last.result;
    if (session.read) return session.read;
    const version = session.version;
    const task = (async () => {
        let token: string;
        try { token = await session.owner.getIdToken(false); }
        catch (error) { return tokenFailure(session, error); }
        conferir(session);
        if (session.refresh) return session.refresh.result;
        if (session.version !== version && session.token) return snapshot(session);
        if (token !== session.token) { session.token = token; session.version++; }
        return snapshot(session);
    })();
    session.read = task;
    void task.finally(() => { if (session.read === task) session.read = undefined; }).catch(() => {});
    return task;
}
function refreshToken(session: S, rejected: TokenSnapshot): Promise<TokenSnapshot> {
    conferir(session);
    if (session.refresh) return session.refresh.result;
    if (session.token && session.token !== rejected.token) return Promise.resolve(snapshot(session));
    const last = session.last;
    if (last && last.rejected === rejected.token &&
        (rejected.version < last.version || agora() < last.retryAt)) return last.result;
    const version = ++session.version;
    const attempt: RefreshAttempt = { rejected: rejected.token, version, retryAt: 0, result: undefined! };
    // Defer invocation so the flight is published before the SDK can resolve or reject.
    attempt.result = Promise.resolve().then(async () => {
        conferir(session);
        try {
            const token = await session.owner.getIdToken(true);
            conferir(session);
            session.token = token;
            return snapshot(session);
        } catch (error) {
            conferir(session);
            attempt.retryAt = agora() + 3000;
            return tokenFailure(session, error);
        }
    });
    session.refresh = session.last = attempt;
    void attempt.result.finally(() => { if (session.refresh === attempt) session.refresh = undefined; }).catch(() => {});
    return attempt.result;
}

 return {readToken,refreshToken};
}
export function limparTokens(session:TokenState){
 session.token=undefined;session.read=undefined;session.refresh=undefined;session.last=undefined;
}
