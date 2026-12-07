import { fetch as streamingFetch } from 'expo/fetch';
import { apiFetch, readApiJson, readApiError } from './api';
import { API_URL } from './config';
import { auth } from './firebase';
import { consumirRadar, criarParserRadar, type SnapshotRadar } from '../services/radarEventos';

export function acompanharRadar(viagemId:number, signal:AbortSignal, receive:(s:SnapshotRadar)=>void) {
    const owner=auth.currentUser;
    return consumirRadar(viagemId,signal,async (apply, parent)=>{
        const controller=new AbortController();
        const stop=()=>controller.abort();
        parent.addEventListener('abort',stop,{once:true});
        if(parent.aborted) stop();
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const renew=()=>{clearTimeout(timeout);timeout=setTimeout(stop,40000);};
        renew();
        try {
            await auth.authStateReady();
            const user=auth.currentUser;
            if(!user || user!==owner || !API_URL || controller.signal.aborted) throw new Error('Sessão indisponível.');
            const headers:Record<string,string>={Accept:'text/event-stream','Cache-Control':'no-store'};
            if(/\.loca\.lt(?:\/|$)/i.test(API_URL)&&(!process.env.EXPO_PUBLIC_APP_ENV||process.env.EXPO_PUBLIC_APP_ENV==='development')) headers['Bypass-Tunnel-Reminder']='true';
            const send=async(refresh:boolean)=>{
                headers.Authorization='Bearer '+await user.getIdToken(refresh);
                if(auth.currentUser!==user||controller.signal.aborted) throw new Error('Sessão mudou.');
                return streamingFetch(API_URL+'/viagens/'+viagemId+'/localizacao/eventos',{headers,signal:controller.signal});
            };
            let response=await send(false);
            if(response.status===401){await response.body?.cancel();response=await send(true);}
            if(!response.ok) throw await readApiError(response as unknown as Response);
            if(!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
                await response.body?.cancel();throw new Error('SSE indisponível.');
            }
            const reader=response.body.getReader();
            const decoder=new TextDecoder();
            const parse=criarParserRadar(apply);
            try {
                while(!controller.signal.aborted && auth.currentUser===user) {
                    const {done,value}=await reader.read();
                    if(done || controller.signal.aborted || auth.currentUser!==user) break;
                    renew();parse(decoder.decode(value,{stream:true}));
                }
            } finally {void reader.cancel().catch(()=>{});}
        } finally {clearTimeout(timeout);parent.removeEventListener('abort',stop);controller.abort();}
    },async active=>{
        if(!owner||auth.currentUser!==owner||active.aborted)throw new Error('Sessão mudou.');
        const response=await apiFetch('/viagens/'+viagemId+'/radar',{signal:active,headers:{'Cache-Control':'no-store'}});
        if(!response.ok) throw await readApiError(response);
        return readApiJson<unknown>(response);
    },receive);
}
