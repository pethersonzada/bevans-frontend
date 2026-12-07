import { distanciaMetros, metrosProjetados, projetarNoSegmento, type LatLng, type MedidasRota } from './geometriaNavegacao';
import { diferencaAngular, GPS_EXPIRA_MS, PRECISAO_MOTOR_METROS } from './motorNavegacao';

type LeituraVisual = { ponto: LatLng; instante: number; precisao: number; velocidade: number | null; rumo: number | null };
type TrechoVisual = { medidas: MedidasRota; inicio: number; fim: number };

const PRECISAO_MAXIMA_M = 100;
const INTERVALO_COHERENCIA_MS = 3250;
const VELOCIDADE_MAXIMA_MS = 45;
const MARGEM_DESLOCAMENTO_M = 18;
const DISTANCIA_ROTA_M = 12;

export function interpolarPosicaoVisual(a: LatLng, b: LatLng, proporcao: number): LatLng {
    if (proporcao >= 1) return b;
    const delta = ((b.longitude - a.longitude + 540) % 360) - 180;
    const longitude = a.longitude + delta * proporcao;
    return {
        latitude: a.latitude + (b.latitude - a.latitude) * proporcao,
        longitude: longitude < -180 || longitude > 180 ? ((longitude + 540) % 360) - 180 : longitude,
    };
}

function encaixarSeInequivoco(ponto: LatLng, rumo: number | null, trecho: TrechoVisual | null) {
    if (!trecho || rumo === null) return ponto;
    const { medidas, inicio, fim } = trecho;
    const candidatos = [];
    for (let indice = inicio; indice < fim; indice++) {
        if (medidas.acumuladas[indice + 1] - medidas.acumuladas[indice] < 0.2) continue;
        const [longitude, latitude] = medidas.coordenadas[indice];
        const [longitudeB, latitudeB] = medidas.coordenadas[indice + 1];
        const projecao = projetarNoSegmento(ponto, { longitude, latitude }, { longitude: longitudeB, latitude: latitudeB });
        if (projecao.distancia <= DISTANCIA_ROTA_M && diferencaAngular(rumo, projecao.bearing) <= 35) {
            candidatos.push({ ...projecao, metros: metrosProjetados(medidas, { ...projecao, indice }) });
        }
    }
    const [melhor, ...outros] = candidatos.sort((a, b) => a.distancia - b.distancia);
    if (!melhor || outros.some(p => p.distancia - melhor.distancia <= 5 && Math.abs(p.metros - melhor.metros) > 18))
        return ponto;
    return melhor.ponto;
}

export function criarProjecaoGpsDegradado() {
    let ancora: { ponto: LatLng; instante: number } | null = null;
    let anterior: LeituraVisual | null = null;
    let parada: LatLng | null = null;

    return {
        ancorar(ponto: LatLng, instante: number) {
            ancora = { ponto, instante };
            anterior = null;
            parada = null;
        },
        limpar() {
            ancora = anterior = parada = null;
        },
        estimar(leitura: LeituraVisual, agora: number, trecho: TrechoVisual | null): LatLng | null {
            const { instante, precisao, velocidade, ponto, rumo } = leitura;
            const idade = agora - instante;
            if (!ancora || !Number.isFinite(precisao) || precisao <= PRECISAO_MOTOR_METROS || precisao > PRECISAO_MAXIMA_M ||
                idade < 0 || idade >= GPS_EXPIRA_MS || instante <= Math.max(ancora.instante, anterior?.instante ?? -Infinity) ||
                velocidade === null || !Number.isFinite(velocidade) || velocidade < 0 || velocidade > VELOCIDADE_MAXIMA_MS) return null;

            const precedente = anterior && instante - anterior.instante <= INTERVALO_COHERENCIA_MS ? anterior : null;
            const referencia = precedente ?? ancora;
            const segundos = (instante - referencia.instante) / 1000;
            const limite = precedente ? Math.min(VELOCIDADE_MAXIMA_MS, Math.max(velocidade, precedente.velocidade ?? velocidade))
                : VELOCIDADE_MAXIMA_MS;
            if (distanciaMetros(referencia.ponto, ponto) > limite * segundos + MARGEM_DESLOCAMENTO_M) return null;

            anterior = leitura;
            if (!precedente) {
                parada = null;
                return null;
            }
            const suavizada = interpolarPosicaoVisual(precedente.ponto, ponto, 0.7);
            if (velocidade < 1 && (precedente.velocidade ?? 0) < 1) return parada ??= suavizada;
            parada = null;
            return encaixarSeInequivoco(suavizada, velocidade >= 2 ? rumo : null, trecho);
        },
    };
}
