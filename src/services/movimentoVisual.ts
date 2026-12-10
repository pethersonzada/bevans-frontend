import {
    distanciaMetros, interpolarHeading, metrosProjetados, projetarNoSegmento, quadroNaRota, quadroVisualCoerente, coordenadasPercorridas,
    type LatLng, type MedidasRota, type Projecao, type QuadroNavegacao, type ProgressoVisual,
} from './geometriaNavegacao';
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

type Vetor = { leste: number; norte: number };
type LeituraVisual = { ponto: LatLng; instante: number; velocidade: number | null; rumoSensor: number | null; precisao: number };

function deltaAngular(a: number, b: number) {
    return ((b - a + 540) % 360) - 180;
}

export function criarRumoVisual() {
    let exibido: number | null = null;
    let destino: number | null = null;
    let atualizadoEm = 0, curvaAte = 0;
    let leituraAnterior: LeituraVisual | null = null, sentidoAnterior = 0;
    let trechoAnterior: { medidas: MedidasRota; projecao: Projecao } | null = null;

    function avancar(agora: number) {
        const segundos = Math.max(0, Math.min(0.32, (agora - atualizadoEm) / 1000));
        atualizadoEm = agora;
        if (exibido === null || destino === null || segundos === 0) return exibido;
        const limite = (agora <= curvaAte ? 240 : 9.5) * segundos;
        const delta = Math.abs(deltaAngular(exibido, destino));
        if (delta) exibido = interpolarHeading(exibido, destino, Math.min(1, limite / delta));
        return exibido;
    }

    function manter(agora: number) {
        atualizadoEm = agora;
        destino = exibido;
        curvaAte = 0;
        leituraAnterior = null;
        sentidoAnterior = 0;
        trechoAnterior = null;
    }

    function receber(agora: number, rumo: number | null, leitura: LeituraVisual, medidas: MedidasRota | null,
        projecao: Projecao | null) {
        if ((leitura.velocidade ?? 0) < 2 || leitura.precisao > 25 || rumo === null) {
            manter(agora);
            return;
        }
        avancar(agora);
        const rumoDaRota = medidas && projecao && projecao.distancia <= 15 &&
            Math.abs(deltaAngular(rumo, projecao.bearing)) <= 60 ? { medidas, projecao } : null;
        const sensor = leitura.rumoSensor;
        const sensorAnterior = leituraAnterior?.rumoSensor ?? null;
        const giro = sensor === null || sensorAnterior === null ? 0 : deltaAngular(sensorAnterior, sensor);
        const sentido = Math.abs(giro) >= 12 && Math.abs(giro) <= 85 ? Math.sign(giro) : 0;
        const curvaPeloSensor = sentido !== 0 && sentido === sentidoAnterior;
        let curvaPeloDeslocamento = false;
        if (sensor !== null && leituraAnterior && Math.abs(giro) >= 35 && Math.abs(giro) <= 135 &&
            leitura.instante - leituraAnterior.instante <= 3200) {
            const { norte, leste } = deslocamento(leituraAnterior.ponto, leitura.ponto);
            const distancia = Math.hypot(norte, leste);
            const curso = (Math.atan2(leste, norte) / RAD + 360) % 360;
            curvaPeloDeslocamento = distancia >= Math.max(6, leitura.precisao, leituraAnterior.precisao) &&
                Math.abs(deltaAngular(sensor, curso)) <= 25;
        }
        const curvaNaRota = rumoDaRota && trechoAnterior && rumoDaRota.medidas === trechoAnterior.medidas &&
            rumoDaRota.projecao.indice !== trechoAnterior.projecao.indice &&
            Math.abs(deltaAngular(trechoAnterior.projecao.bearing, rumoDaRota.projecao.bearing)) >= 12;
        if (curvaPeloSensor || curvaNaRota || curvaPeloDeslocamento) curvaAte = agora + 1200;
        leituraAnterior = leitura;
        sentidoAnterior = sentido;
        trechoAnterior = rumoDaRota;
        destino = rumoDaRota?.projecao.bearing ?? rumo;
        exibido ??= destino;
    }

    return {
        avancar, manter, receber,
        reset() {
            exibido = null;
            manter(0);
        },
    };
}

type PrevisaoVisual = {
    alvo: QuadroNavegacao;
    leitura: LeituraVisual;
    limiteRota: number;
    velocidade: number;
};

const METROS_POR_GRAU = 111_195;
const SEGUNDOS_VELOCIDADE_PLENA = 2.5;
const SEGUNDOS_IMOVEL = 10;
const TAU_MOLA_S = 0.4;
const GANHO_FIX_INCERTO = 0.25;
const VELOCIDADE_ZERO: Vetor = { leste: 0, norte: 0 };
const RAD = Math.PI / 180;

function metrosLongitude(latitude: number) {
    return Math.max(0.001, METROS_POR_GRAU * Math.cos(latitude * RAD));
}

function deslocamento(origem: LatLng, destino: LatLng): Vetor {
    const grausLongitude = ((destino.longitude - origem.longitude + 540) % 360) - 180;
    return {
        leste: grausLongitude * metrosLongitude(origem.latitude),
        norte: (destino.latitude - origem.latitude) * METROS_POR_GRAU,
    };
}

function deslocar(origem: LatLng, { leste, norte }: Vetor): LatLng {
    const longitude = origem.longitude + leste / metrosLongitude(origem.latitude);
    return {
        longitude: longitude >= -180 && longitude <= 180 ? longitude : ((longitude + 540) % 360) - 180,
        latitude: Math.max(-90, Math.min(90, origem.latitude + norte / METROS_POR_GRAU)),
    };
}

function decaimento(idade: number) {
    const duracao = SEGUNDOS_IMOVEL - SEGUNDOS_VELOCIDADE_PLENA;
    return Math.max(0, Math.min(1, (SEGUNDOS_IMOVEL - idade) / duracao));
}

function segueRumo(medidas: MedidasRota, indice: number, rumo: number | null) {
    if (rumo === null) return true;
    const [a, b] = medidas.coordenadas.slice(indice, indice + 2);
    const { leste, norte } = deslocamento({ longitude: a[0], latitude: a[1] }, { longitude: b[0], latitude: b[1] });
    return leste * Math.sin(rumo * RAD) + norte * Math.cos(rumo * RAD) >= 0;
}

function projetar(previsao: PrevisaoVisual, agora: number, medidas: MedidasRota | null): QuadroNavegacao {
    const { alvo, leitura, velocidade, limiteRota } = previsao;
    const idade = Math.max(0, (agora - leitura.instante) / 1000);
    const r = decaimento(idade);
    // Integra a velocidade plena e a cauda quadrática. O total é cinco segundos de movimento.
    const segundos = Math.min(idade, SEGUNDOS_VELOCIDADE_PLENA) +
        (SEGUNDOS_IMOVEL - SEGUNDOS_VELOCIDADE_PLENA) * (1 - r ** 3) / 3;
    let distancia = velocidade * segundos;
    let origem = alvo.posicao;
    const rumo = leitura.rumoSensor ?? alvo.heading;
    if (medidas && alvo.progresso?.medidas === medidas && segueRumo(medidas, alvo.progresso.indice, rumo)) {
        const limite = Math.max(alvo.progresso.metros, limiteRota);
        const ate = Math.min(limite, alvo.progresso.metros + distancia);
        const previsto = quadroNaRota(medidas, ate, alvo.heading);
        const proximo = previsto.progresso?.indice ?? alvo.progresso.indice;
        if (segueRumo(medidas, proximo, rumo)) return previsto;
        let indice = alvo.progresso.indice + 1;
        while (indice < proximo && segueRumo(medidas, indice, rumo)) indice++;
        const curva = medidas.acumuladas[indice];
        origem = quadroNaRota(medidas, curva, alvo.heading).posicao;
        distancia = ate - curva;
    } else if (alvo.progresso?.medidas === medidas) {
        origem = leitura.ponto;
    }
    const posicao = rumo === null || !distancia ? origem : deslocar(origem, {
        leste: distancia * Math.sin(rumo * RAD),
        norte: distancia * Math.cos(rumo * RAD),
    });
    return { posicao, heading: alvo.heading, progresso: null };
}

function progressoVisivel(posicao: LatLng, referencia: QuadroNavegacao) {
    if (!referencia.progresso) return null;
    const { medidas, indice } = referencia.progresso;
    const [a, b] = medidas.coordenadas.slice(indice, indice + 2);
    const projecao = projetarNoSegmento(posicao, { longitude: a[0], latitude: a[1] }, { longitude: b[0], latitude: b[1] });
    return { medidas, indice, t: projecao.t, metros: metrosProjetados(medidas, { ...projecao, indice }) };
}

function filtrarAlvoVisual(alvo: QuadroNavegacao, leitura: LeituraVisual, anterior: PrevisaoVisual | null,
    medidas: MedidasRota | null, intervalo: number) {
    if (!anterior || anterior.velocidade < 2 || intervalo <= 0 || intervalo > 2000 ||
        leitura.precisao <= 5 || leitura.precisao > 25 || (leitura.velocidade ?? 0) < 2) return alvo;
    const esperado = projetar(anterior, leitura.instante, medidas);
    if (medidas && alvo.progresso?.medidas === medidas && esperado.progresso?.indice === alvo.progresso.indice) {
        const metros = esperado.progresso.metros + GANHO_FIX_INCERTO * (alvo.progresso.metros - esperado.progresso.metros);
        return quadroNaRota(medidas, metros, alvo.heading);
    }
    const rumo = leitura.rumoSensor, anteriorRumo = anterior.leitura.rumoSensor;
    if (alvo.progresso || rumo === null || anteriorRumo === null || Math.abs(deltaAngular(anteriorRumo, rumo)) > 10 ||
        distanciaMetros(esperado.posicao, alvo.posicao) > leitura.precisao) return alvo;
    return interpolarQuadro({ ...esperado, progresso: null, heading: alvo.heading }, alvo, GANHO_FIX_INCERTO);
}

export function criarMovimentoVisual() {
    let previsao: PrevisaoVisual | null = null;
    let quadro: QuadroNavegacao | null = null;
    let compensacao = VELOCIDADE_ZERO;
    let ultimoQuadroEm = 0;
    let ultimoErroGrande = false;
    let deslizeAte: number | null = null;
    let suspenso = false;
    let retomando = false;
    let referenciaFixa: { anterior: QuadroNavegacao; alvo: QuadroNavegacao; inicio: number; duracao: number } | null = null;

    function avancar(agora: number, medidas: MedidasRota | null) {
        if (!previsao || !quadro || suspenso) return null;
        if (referenciaFixa) {
            const { anterior, alvo, inicio, duracao } = referenciaFixa;
            const fracao = Math.min(1, Math.max(0, (agora - inicio) / duracao));
            quadro = interpolarQuadro(anterior, alvo, fracao);
            ultimoQuadroEm = agora;
            return { quadro, ativo: fracao < 1 };
        }
        if (agora <= ultimoQuadroEm) return { quadro, ativo: previsao.velocidade > 0 };
        const dt = Math.min(0.32, (agora - ultimoQuadroEm) / 1000);
        const anterior = projetar(previsao, ultimoQuadroEm, medidas);
        const alvo = projetar(previsao, agora, medidas);
        ultimoQuadroEm = agora;
        const idade = Math.max(0, (agora - previsao.leitura.instante) / 1000);
        const decai = decaimento(idade);
        const ativo = previsao.velocidade > 0 && decai > 0;
        if (!ativo) return { quadro, ativo: false };

        const erro = deslocamento(anterior.posicao, quadro.posicao);
        const modulo = Math.hypot(erro.leste, erro.norte);
        const w = 1 / TAU_MOLA_S;
        const e = Math.exp(-w * dt);
        const passoMola = (d: number, v: number) => (d + (v + w * d) * dt) * e - d;
        const velocidadeMola = (d: number, v: number) => (v - w * (v + w * d) * dt) * e;
        let correcao = { leste: passoMola(erro.leste, compensacao.leste), norte: passoMola(erro.norte, compensacao.norte) };
        const limiteNormal = 3 + 0.4 * previsao.velocidade;
        let limite = limiteNormal;
        if (deslizeAte !== null && modulo > 0.5) {
            const restante = Math.max(dt, (deslizeAte - agora) / 1000 + dt);
            const proporcao = Math.min(1, dt / restante);
            correcao = { leste: -erro.leste * proporcao, norte: -erro.norte * proporcao };
            limite = Math.max(limiteNormal, Math.min(27, modulo / restante));
        } else deslizeAte = null;
        const tamanho = Math.hypot(correcao.leste, correcao.norte);
        const fator = tamanho ? Math.min(1, limite * dt * decai ** 2 / tamanho) : 1;
        compensacao = fator < 1 || deslizeAte !== null
            ? { leste: correcao.leste * fator / dt, norte: correcao.norte * fator / dt }
            : { leste: velocidadeMola(erro.leste, compensacao.leste), norte: velocidadeMola(erro.norte, compensacao.norte) };
        const passoBase = deslocamento(anterior.posicao, alvo.posicao);
        const posicao = deslocar(quadro.posicao, {
            leste: passoBase.leste + correcao.leste * fator,
            norte: passoBase.norte + correcao.norte * fator,
        });
        const atual = quadro.progresso;
        const de = anterior.progresso, ate = alvo.progresso;
        if (medidas && atual?.medidas === medidas && de?.medidas === medidas && ate?.medidas === medidas) {
            // Integra o avanço na distância ao longo da via, inclusive em curvas.
            // O limite de correção continua sendo o mesmo da mola planar.
            const erroNaRota = atual.metros - de.metros;
            const ajuste = -Math.sign(erroNaRota) * Math.min(Math.abs(erroNaRota), tamanho * fator, 12*dt);
            quadro = quadroNaRota(medidas, Math.min(Math.max(ate.metros, previsao.limiteRota),
                atual.metros + (ate.metros - de.metros) + ajuste), alvo.heading);
        } else {
            quadro = quadroVisualCoerente({ posicao, heading: alvo.heading,
                progresso: progressoVisivel(posicao, alvo) }, medidas,0.12);
        }
        return { quadro, ativo };
    }

    function receber(atual: QuadroNavegacao | null, alvo: QuadroNavegacao, leitura: LeituraVisual,
        agora: number, medidas: MedidasRota | null, limiteRota: number, leituraIsolada: boolean) {
        const anterior = previsao;
        if (!retomando) avancar(agora, medidas);
        referenciaFixa = null;
        const intervalo = anterior ? Math.max(0, leitura.instante - anterior.leitura.instante) : 0;
        const sensor = Math.max(0, Math.min(45, leitura.velocidade ?? 0));
        let medida = sensor;
        if (sensor >= 1 && anterior && intervalo >= 500 && intervalo <= 1500 && leitura.precisao <= 5) {
            const fisica = distanciaMetros(anterior.alvo.posicao, alvo.posicao) * 1000 / intervalo;
            if (fisica >= sensor * 0.5 && fisica <= sensor * 1.5) medida = Math.min(45, sensor + (fisica - sensor) * 0.2);
        }
        const velocidade = medida < 1 ? 0 : !anterior?.velocidade || retomando ? medida
            : anterior.velocidade + (medida - anterior.velocidade) * (1 - Math.exp(-intervalo / 450));
        if (!retomando) alvo = filtrarAlvoVisual(alvo, leitura, anterior, medidas, intervalo);
        previsao = { alvo, leitura, velocidade, limiteRota };
        quadro = quadro && atual ? quadro : atual;
        const erro = quadro ? distanciaMetros(quadro.posicao, projetar(previsao, agora, medidas).posicao) : Infinity;
        if (!quadro || (leitura.precisao <= 25 && distanciaMetros(quadro.posicao, alvo.posicao) > 150)) {
            quadro = alvo;
            compensacao = VELOCIDADE_ZERO;
            deslizeAte = null;
            ultimoErroGrande = false;
        } else if (leituraIsolada || (velocidade > 0 && leitura.precisao > 25)) {
            // Uma leitura isolada ou imprecisa guia a van até o fix e aguarda outra observação.
            const distancia = distanciaMetros(quadro.posicao, alvo.posicao);
            const duracao = Math.max(leituraIsolada ? 1400 : 320, distancia * 1000 / 45);
            const inicio = retomando ? agora - 1000 / 60 : agora;
            referenciaFixa = { anterior: quadro, alvo, inicio, duracao };
            compensacao = VELOCIDADE_ZERO;
            deslizeAte = null;
            ultimoErroGrande = false;
            previsao = { ...previsao, velocidade: 0 };
            quadro = { ...quadro, heading: alvo.heading };
        } else {
            if (velocidade && erro > 30 && ultimoErroGrande) deslizeAte ??= agora + 1500;
            ultimoErroGrande = velocidade > 0 && erro > 30;
            if (!velocidade) compensacao = VELOCIDADE_ZERO;
            quadro = { ...quadro, heading: alvo.heading };
        }
        ultimoQuadroEm = retomando ? agora - 1000 / 60 : agora;
        if (retomando) avancar(agora, medidas);
        retomando = false;
        return { quadro, ativo: referenciaFixa !== null || velocidade > 0 };
    }

    function parar() {
        previsao = null;
        quadro = null;
        compensacao = VELOCIDADE_ZERO;
        ultimoErroGrande = false;
        deslizeAte = null;
        referenciaFixa = null;
        retomando = false;
        suspenso = false;
    }

    return {
        avancar, receber, parar,
        suspender() { suspenso = true; },
        retomar() { retomando = suspenso; suspenso = false; },
    };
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
export type HistoricoFisico={trechos:[number,number][][];ultimo:FixHistorico|null;ancoraViaria?:ProgressoVisual;incertos?:[number,number][]};
// Limite global do traçado de apresentação; não limita telemetria operacional.
export const MAX_PONTOS_HISTORICO = 8000;
function limitarHistorico(trechos: HistoricoFisico['trechos'], reserva=0) {
    let excedente = trechos.reduce((n, t) => n + t.length, 0) - (MAX_PONTOS_HISTORICO-reserva);
    if (excedente <= 0) return trechos;
    let inicio = 0;
    while (inicio < trechos.length && excedente >= trechos[inicio].length) {
        excedente -= trechos[inicio].length; inicio++;
    }
    const recentes = trechos.slice(inicio);
    if (excedente && recentes.length) recentes[0] = recentes[0].slice(excedente);
    return recentes;
}
export function adicionarHistorico(h:HistoricoFisico,fix:FixHistorico):HistoricoFisico{
    if(!Number.isFinite(fix.precisao)||fix.precisao<=0||fix.precisao>35)return {...h,ultimo:null};
    const anterior=h.ultimo;
    if(anterior&&fix.instante<=anterior.instante)return h;
    const dt=anterior?(fix.instante-anterior.instante)/1000:Infinity;
    const d=anterior?distanciaMetros(anterior.ponto,fix.ponto):Infinity;
    const c:[number,number]=[fix.ponto.longitude,fix.ponto.latitude];
    if(!anterior||dt>5||d>50*dt+35){
        return {trechos:limitarHistorico([...h.trechos.slice(-63),[c]]),ultimo:fix};
    }
    if(d<Math.max(3,Math.min(10,fix.precisao/2)))return h;
    const ultimo=h.trechos.at(-1)??[];
    return {trechos:limitarHistorico([...h.trechos.slice(0,-1),[...ultimo.slice(-1999),c]]),ultimo:fix};
}

/** Somente amostras físicas confirmadas na geometria, nunca quadros extrapolados. */
export function adicionarHistoricoViario(h: HistoricoFisico, fix: FixHistorico, progresso: ProgressoVisual | null): HistoricoFisico {
    const interromper = () => h.ultimo || h.ancoraViaria ? { ...h, ultimo: null, ancoraViaria: undefined } : h;
    if (!Number.isFinite(fix.precisao) || fix.precisao <= 0 || fix.precisao > 35 ||
        !Number.isFinite(fix.instante)) return interromper();
    if (!progresso || fix.precisao>20 || !Number.isFinite(progresso.metros)) {
        // Fixes reais sem encaixe são pontos isolados, jamais linhas entre ruas.
        const incertos=h.incertos??[];
        const anterior=incertos.at(-1);
        if(anterior&&distanciaMetros(fix.ponto,{longitude:anterior[0],latitude:anterior[1]})<8)return interromper();
        const pontos:[number,number][]=[...incertos.slice(-255),[fix.ponto.longitude,fix.ponto.latitude]];
        return {...interromper(),incertos:pontos,trechos:limitarHistorico(h.trechos,pontos.length)};
    }
    const anterior = h.ultimo, ancora = h.ancoraViaria;
    if (anterior && fix.instante <= anterior.instante) return h;
    const dt = anterior ? (fix.instante - anterior.instante) / 1000 : Infinity;
    const delta = ancora ? progresso.metros - ancora.metros : Infinity;
    const fisico = anterior ? distanciaMetros(anterior.ponto, fix.ponto) : Infinity;
    const limite = anterior ? Math.min(50 * dt + 20, fisico + anterior.precisao + fix.precisao + 5) : 0;
    const ponto = quadroNaRota(progresso.medidas, progresso.metros, null).posicao;
    const c: [number, number] = [ponto.longitude, ponto.latitude];
    const iniciar = () => ({ ...h,trechos: limitarHistorico([...h.trechos.slice(-63), [c]],h.incertos?.length??0), ultimo: fix, ancoraViaria: progresso });
    if (!anterior || !ancora || ancora.medidas !== progresso.medidas || dt > 5 ||
        delta < -3 || delta > limite || !h.trechos.length) return iniciar();
    if (delta < 3 || (fix.velocidade ?? 0) < 0.5) return h;
    const trecho = coordenadasPercorridas(progresso.medidas, ancora.metros, progresso.metros);
    if (trecho.length < 2 || trecho.length > 1999) return iniciar();
    const ultimo = h.trechos[h.trechos.length - 1];
    return { ...h,trechos: limitarHistorico([...h.trechos.slice(0, -1), [...ultimo, ...trecho.slice(1)].slice(-2000)],h.incertos?.length??0),
        ultimo: fix, ancoraViaria: progresso };
}
