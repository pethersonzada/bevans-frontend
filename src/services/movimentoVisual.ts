import { distanciaMetros, interpolarHeading, quadroNaRota, type LatLng, type QuadroNavegacao } from './geometriaNavegacao';
export const INTERVALO_QUADRO_MS = 1000/30;
export function duracaoVisual(intervalo:number) { return Math.min(320,Math.max(0,intervalo*0.6)); }
export function interpolarQuadro(a:QuadroNavegacao,b:QuadroNavegacao,t:number):QuadroNavegacao {
    t=Math.max(0,Math.min(1,t));
    const heading=a.heading!==null&&b.heading!==null?interpolarHeading(a.heading,b.heading,t):b.heading;
    if(a.progresso&&b.progresso&&a.progresso.medidas===b.progresso.medidas)
        return quadroNaRota(a.progresso.medidas,a.progresso.metros+(b.progresso.metros-a.progresso.metros)*t,heading);
    return {posicao:{latitude:a.posicao.latitude+(b.posicao.latitude-a.posicao.latitude)*t,
        longitude:a.posicao.longitude+(b.posicao.longitude-a.posicao.longitude)*t},heading,progresso:null};
}
// Histerese de reentrada visual: após saída, requer dois fixes consistentes.
// Saída física evidente sempre imediata; não fabrica um encaixe.
export function criarHistereseVisual(){
    let entrou=false, saiu=false, consecutivas=0;
    return {
        avaliar(candidato:boolean,seguro:boolean){
            if(!seguro||!candidato){if(entrou)saiu=true;entrou=false;consecutivas=0;return false;}
            consecutivas++;
            if(!saiu||consecutivas>=2)entrou=true;
            return entrou;
        },
        reset(){entrou=false;saiu=false;consecutivas=0;}
    };
}
export type FixHistorico={ponto:LatLng;instante:number;precisao:number;velocidade:number|null};
export type HistoricoFisico={trechos:[number,number][][];ultimo:FixHistorico|null};
export function adicionarHistorico(h:HistoricoFisico,fix:FixHistorico):HistoricoFisico{
    if(fix.precisao>35)return {...h,ultimo:null};
    const anterior=h.ultimo;
    if(anterior&&fix.instante<=anterior.instante)return h;
    const dt=anterior?(fix.instante-anterior.instante)/1000:Infinity;
    const d=anterior?distanciaMetros(anterior.ponto,fix.ponto):Infinity;
    const c:[number,number]=[fix.ponto.longitude,fix.ponto.latitude];
    if(!anterior||dt>5||d>50*dt+35){
        return {trechos:[...h.trechos.slice(-63),[c]],ultimo:fix};
    }
    if(d<Math.max(3,Math.min(10,fix.precisao/2)))return h;
    const ultimo=h.trechos.at(-1)??[];
    return {trechos:[...h.trechos.slice(0,-1),[...ultimo.slice(-1999),c]],ultimo:fix};
}
