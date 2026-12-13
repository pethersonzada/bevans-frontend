export type EtaRadar = {
    paradasAntes: number; distanciaRestanteMetros: number; etaMinSegundos: number;
    etaMaxSegundos: number; confianca: 'MEDIA' | 'BAIXA'; ordemRevisao: number; atualizadoEm: string;
    alvo: 'EMBARQUE' | 'DESTINO' | 'DESEMBARQUE';
};
export type SnapshotRadar = {
    estado: string;
    position: {latitude:number;longitude:number;expiresAt:number;observadoEm:number;precisao?:number;velocidade?:number;heading?:number;eta:EtaRadar|null} | null;
};
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nonnegative = (v: unknown): v is number => finite(v) && v >= 0;
const integer = (v: unknown): v is number => nonnegative(v) && Number.isSafeInteger(v);
function time(v: unknown) { return typeof v === 'string' ? Date.parse(v) : NaN; }
export function normalizarRadar(raw: unknown, viagemId: number, now = Date.now()): SnapshotRadar {
    const empty = (estado: string) => ({estado, position:null});
    if (!raw || typeof raw !== 'object') return empty('INVALIDA');
    const p = raw as Record<string, unknown>;
    if (p.viagemId !== viagemId || typeof p.estado !== 'string') return empty('INVALIDA');
    if (p.estado !== 'ATUALIZADA') return empty(p.estado);
    const observadoEm = time(p.observadoEm), expiresAt = time(p.expiraEm);
    if (!Number.isFinite(observadoEm) || !Number.isFinite(expiresAt) || observadoEm > now + 5000 ||
        expiresAt <= now || expiresAt <= observadoEm || expiresAt > observadoEm + 30000 ||
        !finite(p.latitude) || Math.abs(p.latitude)>90 || !finite(p.longitude) || Math.abs(p.longitude)>180)
        return empty('DESATUALIZADA');
    let eta: EtaRadar|null = null;
    if (p.eta && typeof p.eta === 'object') {
        const e = p.eta as Record<string, unknown>;
        if (integer(e.paradasAntes) && nonnegative(e.distanciaRestanteMetros) && nonnegative(e.etaMinSegundos) &&
            nonnegative(e.etaMaxSegundos) && e.etaMaxSegundos >= e.etaMinSegundos && integer(e.ordemRevisao) &&
            (e.confianca === 'MEDIA' || e.confianca === 'BAIXA') && typeof e.atualizadoEm === 'string' &&
            Number.isFinite(time(e.atualizadoEm)) && time(e.atualizadoEm) <= now + 5000 &&
            (e.alvo === 'EMBARQUE' || e.alvo === 'DESTINO' || e.alvo === 'DESEMBARQUE')) {
            eta = {paradasAntes:e.paradasAntes,distanciaRestanteMetros:e.distanciaRestanteMetros,
                etaMinSegundos:e.etaMinSegundos,etaMaxSegundos:e.etaMaxSegundos,confianca:e.confianca,
                ordemRevisao:e.ordemRevisao,atualizadoEm:e.atualizadoEm,alvo:e.alvo};
        }
    }
    return {estado:p.estado,position:{latitude:p.latitude,longitude:p.longitude,observadoEm,expiresAt,
        precisao:nonnegative(p.precisao)?p.precisao:undefined,velocidade:nonnegative(p.velocidade)?p.velocidade:undefined,
        heading:finite(p.heading)&&p.heading>=0&&p.heading<360?p.heading:undefined,eta}};
}
export function criarParserRadar(onSnapshot: (value:unknown)=>void) {
    let buffer = '';
    return (chunk:string) => {
        buffer += chunk;
        if (buffer.length > 65536) throw new Error('Evento de radar excede o limite.');
        for (;;) {
            const match = /\r?\n\r?\n/.exec(buffer);
            if (!match) return;
            const frame=buffer.slice(0,match.index);
            buffer=buffer.slice(match.index+match[0].length);
            let event=''; const data:string[]=[];
            for(const line of frame.split(/\r?\n/)) {
                if(line.startsWith('event:')) event=line.slice(6).trim();
                if(line.startsWith('data:')) data.push(line.slice(5).replace(/^ /,''));
            }
            if(event==='localizacao' && data.length) onSnapshot(JSON.parse(data.join('\n')));
        }
    };
}
export async function consumirRadar(viagemId:number, signal:AbortSignal,
    stream:(receive:(raw:unknown)=>void,signal:AbortSignal)=>Promise<void>,
    rest:(signal:AbortSignal)=>Promise<unknown>, receive:(snapshot:SnapshotRadar)=>void) {
    let terminal=false;
    const apply=(raw:unknown)=>{
        if(signal.aborted || terminal) return;
        const snap=normalizarRadar(raw,viagemId);
        terminal=['FINALIZADA','SEM_AUTORIZACAO'].includes(snap.estado);
        receive(snap);
    };
    let streamError:unknown;
    try { await stream(apply,signal); } catch(error) { streamError=error; /* REST revalida autorização e estado. */ }
    if(signal.aborted || terminal) return;
    receive({estado:'DESCONECTADA',position:null});
    try { apply(await rest(signal)); } catch(error) {
        if(!signal.aborted) receive({estado:'INDISPONIVEL',position:null});
        throw (streamError as {status?:number})?.status===404 && (error as {status?:number})?.status!==404 ? streamError : error;
    }
}
