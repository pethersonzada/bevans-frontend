// Registro autenticado e efêmero em memória: um motor proprietário. Coordenadas nunca são persistidas pelo PiP.
export type CroquiCompacto = { linha: [number, number][]; van: [number, number] };
/** Projeção local limitada; não retém nem transmite coordenadas geográficas. */
export function criarCroquiCompacto(pontos: {latitude:number;longitude:number}[], van: {latitude:number;longitude:number}): CroquiCompacto | null {
    if(pontos.length<2 || pontos.length>32) return null;
    const valido=(p:{latitude:number;longitude:number})=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180;
    if(!valido(van)||!pontos.every(valido))return null;
    const cos=Math.cos(van.latitude*Math.PI/180);
    const relativos=pontos.map(p=>[( ((p.longitude-van.longitude+540)%360)-180)*111320*cos,(p.latitude-van.latitude)*111320] as [number,number]);
    if(relativos.some(([x,y])=>Math.hypot(x,y)>1000))return null;
    const escala=40/Math.max(25,...relativos.map(([x,y])=>Math.max(Math.abs(x),Math.abs(y))));
    return {linha:relativos.map(([x,y])=>[Math.round(50+x*escala),Math.round(50-y*escala)]),van:[50,50]};
}
export type ResumoCompacto = {
    instrucao: string; distanciaManobra: number | null; eta: number | null;
    croqui?: CroquiCompacto | null;
    paradaOficial?: string;
    destinoEta: 'viagem' | 'parada'; paradasRestantes: number; online: boolean; validoAte: number;
};
export type MapaCompacto = { posicao: [number,number]; linha: [number,number][]; rumo: number | null; validoAte: number; conectado: boolean };
export function mapaCompactoVigente(mapa: MapaCompacto | null | undefined, agora: number) {
    return mapa && Number.isFinite(mapa.validoAte) && agora < mapa.validoAte && mapa.validoAte - agora <= 15000 ? mapa : null;
}
export type EstadoCompacto = { uid: string; habilitado: boolean; emMapa: boolean; resumo: ResumoCompacto | null; online:boolean; mapa?: MapaCompacto | null; emPip?: boolean };
export const RECUPERANDO = 'Recuperando orientação';
export function textoManobra(tipo: string): string {
    if (tipo.startsWith('arrive')) return 'Chegue à próxima parada';
    if (tipo.includes('uturn')) return 'Faça o retorno';
    if (tipo.startsWith('roundabout') || tipo.startsWith('rotary')) return 'Siga pela rotatória';
    if (tipo.startsWith('turn_') || tipo.startsWith('end of road_')) {
        if(tipo.includes('left'))return 'Vire à esquerda';
        if(tipo.includes('right'))return 'Vire à direita';
    }
    if (tipo.startsWith('fork_')) return tipo.includes('left')?'Mantenha à esquerda':tipo.includes('right')?'Mantenha à direita':'Confira o trajeto no mapa';
    if (tipo==='turn_straight'||tipo==='continue_straight'||tipo==='continue') return 'Siga em frente';
    return 'Confira o trajeto no mapa';
}
export function resumoVigente(resumo: ResumoCompacto | null, agora: number) {
    return resumo && Number.isFinite(resumo.validoAte) && agora < resumo.validoAte &&
        resumo.validoAte - agora <= 15000 ? resumo : null;
}
export function criarControleCompacto() {
    let proprietario: object | null = null;
    let estado: EstadoCompacto | null = null;
    const ouvintes = new Set<() => void>();
    function notificar() { for (const fn of ouvintes) fn(); }
    return {
        adquirir(owner: object, uid: string) {
            if (proprietario && proprietario !== owner) return false;
            proprietario = owner; estado = { uid, habilitado: false, emMapa: true, resumo: null, online:true }; notificar();
            return true;
        },
        possui(owner: object) { return proprietario === owner; },
        atualizar(owner: object, parcial: Partial<Omit<EstadoCompacto,'uid'>>) {
            if (proprietario !== owner || !estado) return;
            estado = { ...estado, ...parcial }; notificar();
        },
        liberar(owner: object) {
            if (proprietario !== owner) return;
            proprietario = null; estado = null; notificar();
        },
        consultar: () => estado,
        assinar(fn: () => void) { ouvintes.add(fn); return () => { ouvintes.delete(fn); }; },
    };
}
export const navegacaoCompacta = criarControleCompacto();
