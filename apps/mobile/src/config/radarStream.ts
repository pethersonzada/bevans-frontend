import { fetch as streamingFetch } from 'expo/fetch';
import { apiFetch, readApiJson, readApiError, getApiSession, assertApiSession, isApiSessionActive, authenticatedResponse } from './api';
import { API_URL } from './config';
import {requisitarHTTP} from '../../../../packages/api/index.ts';
import {idSeguro} from '../../../../packages/types/validation.ts';
import { consumirRadar, criarParserRadar, type SnapshotRadar } from '../services/radarEventos';

export function acompanharRadar(viagemId:number, signal:AbortSignal, receive:(s:SnapshotRadar)=>void) {
    const session=getApiSession();
    if(!session || signal.aborted) return Promise.resolve();
    const lifecycle=new AbortController();
    const end=()=>lifecycle.abort();
    signal.addEventListener('abort',end,{once:true});
    session.signal.addEventListener('abort',end,{once:true});
    if(signal.aborted || session.signal.aborted) end();
    return consumirRadar(viagemId,lifecycle.signal,async (apply, parent)=>{
        const controller=new AbortController();
        const stop=()=>controller.abort();
        parent.addEventListener('abort',stop,{once:true});
        if(parent.aborted) stop();
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const renew=()=>{clearTimeout(timeout);timeout=setTimeout(stop,40000);};
        renew();
        try {
            const check=()=>{assertApiSession(session);if(controller.signal.aborted)throw new Error('Operação cancelada.');};
            check();
            if(!API_URL) throw new Error('Servidor indisponível.');
            const headers:Record<string,string>={Accept:'text/event-stream','Cache-Control':'no-store'};
            if(/\.loca\.lt(?:\/|$)/i.test(API_URL)&&(!process.env.EXPO_PUBLIC_APP_ENV||process.env.EXPO_PUBLIC_APP_ENV==='development')) headers['Bypass-Tunnel-Reminder']='true';
            let cancelHandshake:()=>void=()=>{};
            const cancelled=new Promise<never>((_,reject)=>{
                cancelHandshake=()=>reject(new Error('Operação cancelada.'));
                controller.signal.addEventListener('abort',cancelHandshake,{once:true});
                if(controller.signal.aborted)cancelHandshake();
            });
            const base=API_URL;
            const pending=authenticatedResponse(session,token=>requisitarHTTP(streamingFetch as unknown as typeof fetch,base,`/viagens/${idSeguro(viagemId)}/localizacao/eventos`,{
                headers,signal:controller.signal,
            },token),check,true);
            const response=await Promise.race([pending,cancelled]).finally(()=>controller.signal.removeEventListener('abort',cancelHandshake));
            check();
            if(!response.ok) throw await readApiError(response as unknown as Response);
            if(!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
                await response.body?.cancel();throw new Error('SSE indisponível.');
            }
            const reader=response.body.getReader();
            let readerCancelled=false;
            const cancelReader=()=>{if(!readerCancelled){readerCancelled=true;void reader.cancel().catch(()=>{});}};
            controller.signal.addEventListener('abort',cancelReader,{once:true});
            if(controller.signal.aborted)cancelReader();
            const decoder=new TextDecoder();
            const parse=criarParserRadar(apply);
            try {
                while(!controller.signal.aborted && isApiSessionActive(session)) {
                    const {done,value}=await reader.read();
                    if(done || controller.signal.aborted || !isApiSessionActive(session)) break;
                    renew();parse(decoder.decode(value,{stream:true}));
                }
            } finally {controller.signal.removeEventListener('abort',cancelReader);cancelReader();}
        } finally {clearTimeout(timeout);parent.removeEventListener('abort',stop);controller.abort();}
    },async active=>{
        assertApiSession(session);
        if(active.aborted)throw new Error('Operação cancelada.');
        const response=await apiFetch('/viagens/'+viagemId+'/radar',{signal:active,headers:{'Cache-Control':'no-store'}});
        if(!response.ok) throw await readApiError(response);
        return readApiJson<unknown>(response);
    },snapshot=>{if(isApiSessionActive(session)&&!lifecycle.signal.aborted)receive(snapshot);}).finally(()=>{
        signal.removeEventListener('abort',end);session.signal.removeEventListener('abort',end);end();
    });
}
