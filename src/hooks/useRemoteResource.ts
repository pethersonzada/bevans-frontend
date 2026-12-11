import { useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useFocusedPolling } from './useFocusedPolling';
import { errorMessage } from '../config/api';

type ResourceOptions = {
    terminal?: (error: unknown) => boolean;
    onTerminal?: (error: unknown) => void;
    /** Opt-in para não acrescentar renderizações aos consumidores que não mostram atualização. */
    trackFetching?: boolean;
};

// A geração distingue inclusive A -> B -> A e invalida callbacks de recargas antigas.
export function useRemoteResource<T>(resourceKey: string | false, load: (signal: AbortSignal) => Promise<T>, interval = 30000, retentionKey?: string, options?: ResourceOptions) {
    const { user, sessionGeneration } = useAuth();
    const [revision, setRevision] = useState(0);
    const account = useRef({ id: user.id, generation: 0 });
    if (account.current.id !== user.id) account.current = { id: user.id, generation: account.current.generation + 1 };
    const base = resourceKey && user.id ? JSON.stringify([user.id, sessionGeneration, account.current.generation, resourceKey]) : false;
    const generation = useRef({ base, revision: 0 });
    if (generation.current.base !== base) generation.current = { base, revision: generation.current.revision + 1 };
    const identity = base && JSON.stringify([base, generation.current.revision]);
    const key = identity && JSON.stringify([identity, revision]);
    const scope = resourceKey && user.id ? JSON.stringify([user.id, sessionGeneration, account.current.generation, retentionKey ?? resourceKey]) : false;
    const current = useRef(key); current.current = key;
    const terminal = useRef<string | false>(false);
    const [result,setResult]=useState<{key:string;scope:string|false;data:T;updatedAt:number} | null>(null);
    const [failure,setFailure]=useState<{key:string;message:string;cause:unknown} | null>(null);
    const [active,setActive]=useState<{key:string;signal:AbortSignal} | null>(null);
    const stopped = !!identity && terminal.current === identity;
    useFocusedPolling(async signal=>{
        if (!key || !identity || signal.aborted || terminal.current === identity || current.current !== key) return;
        const vigente = () => !signal.aborted && current.current === key && terminal.current !== identity;
        const track = options?.trackFetching === true;
        const clearActive = () => { if(track) setActive(a=>a?.signal===signal?null:a); };
        if(track){setActive({key,signal});signal.addEventListener('abort',clearActive,{once:true});}
        try {
            const data=await load(signal);
            if (vigente()) {setResult({key,scope,data,updatedAt:Date.now()});setFailure(null);}
        } catch(e) {
            if (!vigente()) return;
            const indisponivel = options?.terminal?.(e) === true;
            if(indisponivel) terminal.current=identity;
            if(indisponivel || retentionKey===undefined) setResult(null);
            setFailure({key,message:errorMessage(e),cause:e});
            if(indisponivel) options?.onTerminal?.(e);
        } finally {
            if(track){signal.removeEventListener('abort',clearActive);clearActive();}
        }
    },interval,stopped?false:key);
    const visible = !stopped && result && key && (result.key===key || (retentionKey!==undefined && result.scope===scope));
    return {data:visible && result ? result.data:null,error:failure?.key===key?failure.message:'',
        cause:failure?.key===key?failure.cause:undefined,terminal:stopped,
        lastUpdatedAt:visible && result ? result.updatedAt:null,
        isRetained:!!(visible && result && (result.key!==key || failure?.key===key)),
        isFetching:!!(options?.trackFetching && active && active.key===key && !active.signal.aborted && !stopped),
        reload:()=>{if(current.current===key && terminal.current!==identity)setRevision(v=>v+1);}};
}
