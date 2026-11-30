import {
    distanciaMetros, interpolarHeading, metrosProjetados, projetarNoSegmento,
    type LatLng, type MedidasRota, type Projecao,
} from './geometriaNavegacao';

export const INTERVALO_GPS_MS = 650;
export const GPS_EXPIRA_MS = 5000;
export const GPS_VISUAL_EXPIRA_MS = 30000;
const GPS_TOLERANCIA_FUTURO_MS = 1000;
const GPS_TOLERANCIA_VISUAL_FUTURO_MS = 5000;
const PRECISAO_MOTOR_METROS = 65;
const PRECISAO_VISUAL_METROS = 5000;
export const ANIMACAO_MAXIMA_MS = 320;

export type AmostraBruta = {
    timestamp: number;
    coords: LatLng & { accuracy?: number | null; speed?: number | null; heading?: number | null };
};
export type AmostraValidada = {
    ponto: LatLng;
    instante: number;
    precisao: number;
    velocidade: number | null;
    rumoSensor: number | null;
};
export type EstadoGps = 'buscando' | 'degradado' | 'incerto' | 'alinhado' | 'fora' | 'contramao';
export type MotivoGps = 'coordenada' | 'timestamp-invalido' | 'duplicada' | 'fora-de-ordem' |
    'antiga' | 'futura' | 'precisao-invalida' | 'precisao-baixa' | 'salto';
type Desvio = 'fora' | 'contramao';

type Movimento = { rumo: number | null; velocidade: number | null; emMovimento: boolean };
type JanelaRota = { medidas: MedidasRota; inicio: number; fim: number };
type Resultado = {
    amostra: AmostraValidada;
    pontoFiltrado: LatLng;
    movimento: Movimento;
    estado: EstadoGps;
    projecao: Projecao | null;
    desvio: Desvio | null;
    evidenciasDesde: number | null;
    intervaloMs: number;
};

export function avaliarAmostraVisual(bruta: AmostraBruta, agora: number):
    { ponto: LatLng; limite: MotivoGps | null } | MotivoGps {
    const { coords: { latitude, longitude, accuracy }, timestamp } = bruta;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 ||
        Math.abs(longitude) > 180 || (latitude === 0 && longitude === 0)) return 'coordenada';
    if (!Number.isFinite(timestamp) || timestamp <= 0) return 'timestamp-invalido';
    if (timestamp > agora + GPS_TOLERANCIA_VISUAL_FUTURO_MS) return 'futura';
    const idade = agora - timestamp;
    if (idade >= GPS_VISUAL_EXPIRA_MS) return 'antiga';
    if (accuracy != null && Number.isFinite(accuracy) && accuracy > PRECISAO_VISUAL_METROS) return 'precisao-baixa';
    const limite = idade < -GPS_TOLERANCIA_FUTURO_MS ? 'futura' : idade >= GPS_EXPIRA_MS ? 'antiga' :
        accuracy == null || !Number.isFinite(accuracy) || accuracy <= 0 ? 'precisao-invalida' :
            accuracy > PRECISAO_MOTOR_METROS ? 'precisao-baixa' : null;
    return { ponto: { latitude, longitude }, limite };
}

function validarAmostra(bruta: AmostraBruta, agora: number, anterior: number): AmostraValidada | MotivoGps {
    const visual = avaliarAmostraVisual(bruta, agora);
    if (typeof visual === 'string') return visual;
    if (bruta.timestamp === anterior) return 'duplicada';
    if (bruta.timestamp < anterior) return 'fora-de-ordem';
    if (visual.limite) return visual.limite;
    const { accuracy, speed, heading } = bruta.coords;
    return {
        ponto: visual.ponto, instante: bruta.timestamp, precisao: accuracy!,
        velocidade: speed != null && Number.isFinite(speed) && speed >= 0 && speed <= 100 ? speed : null,
        rumoSensor: heading != null && Number.isFinite(heading) && heading >= 0 && heading < 360 ? heading : null,
    };
}

export function diferencaAngular(a: number, b: number) {
    return Math.abs(((a - b + 540) % 360) - 180);
}

function rumoEntre(a: LatLng, b: LatLng) {
    const dx = (b.longitude - a.longitude) * Math.cos(a.latitude * Math.PI / 180);
    return (Math.atan2(dx, b.latitude - a.latitude) * 180 / Math.PI + 360) % 360;
}

type Candidato = Projecao & { metros: number; angulo: number; custo: number };
function buscarSegmentos(rota: JanelaRota, amostra: AmostraValidada, rumo: number | null, referencia: number | null) {
    const { medidas: { coordenadas, acumuladas }, inicio, fim } = rota;
    const candidatos: Candidato[] = [];
    const limite = Math.min(fim - 1, coordenadas.length - 2);
    const alcance = 55;
    let primeiro = Math.max(0, inicio);
    if (referencia !== null) {
        let ultimo = limite + 1;
        while (primeiro < ultimo) {
            const meio = (primeiro + ultimo) >> 1;
            if (acumuladas[meio + 1] < referencia - alcance) primeiro = meio + 1;
            else ultimo = meio;
        }
    }
    for (let indice = primeiro; indice <= limite; indice++) {
        if (referencia !== null && acumuladas[indice] > referencia + alcance) break;
        if (acumuladas[indice + 1] - acumuladas[indice] < 0.2) continue;
        const [lngA, latA] = coordenadas[indice], [lngB, latB] = coordenadas[indice + 1];
        const proj = projetarNoSegmento(amostra.ponto, { longitude: lngA, latitude: latA }, { longitude: lngB, latitude: latB });
        if (proj.distancia > Math.max(20, 2 * amostra.precisao)) continue;
        const metros = metrosProjetados(rota.medidas, { ...proj, indice });
        if (referencia !== null && Math.abs(metros - referencia) > alcance) continue;
        const angulo = rumo === null ? 0 : diferencaAngular(rumo, proj.bearing);
        candidatos.push({ ...proj, indice, metros, angulo, custo: proj.distancia + angulo * 0.095 });
    }
    return candidatos.sort((a, b) => a.custo - b.custo);
}

function analisarRota(rota: JanelaRota, amostra: AmostraValidada, movimento: Movimento, referencia: number | null) {
    // Waypoints coincidentes podem criar uma perna sem extensão. A chegada
    // ainda pertence à parada oficial e não é inferida por desvio da linha.
    const { acumuladas, coordenadas } = rota.medidas;
    if (acumuladas[rota.fim] - acumuladas[rota.inicio] < 0.2) {
        const [longitude, latitude] = coordenadas[rota.fim];
        const fora = distanciaMetros(amostra.ponto, { longitude, latitude }) > Math.max(12, amostra.precisao * 1.5);
        return { projecao: null, indicio: fora ? 'fora' : null, estado: fora ? 'fora' : 'incerto', tempo: 650 } as const;
    }
    const rumo = movimento.emMovimento ? movimento.rumo : null;
    const locais = buscarSegmentos(rota, amostra, rumo, referencia);
    const candidatos = locais.length || referencia === null ? locais : buscarSegmentos(rota, amostra, rumo, null);
    const distancia = candidatos.reduce((menor, candidato) => Math.min(menor, candidato.distancia), Infinity);
    const raioAlinhamento = Math.min(7, Math.max(3, amostra.precisao * 0.8));
    const melhor = candidatos.find(c => c.angulo <= 55 && c.distancia <= raioAlinhamento);
    const deslocamentoBrusco = melhor && referencia !== null && Math.abs(melhor.metros - referencia) > 55;
    const ambiguo = melhor && candidatos.some(c => c !== melhor && c.angulo <= 55 &&
        c.distancia <= Math.max(raioAlinhamento, amostra.precisao) &&
        Math.abs(c.metros - melhor.metros) > 18 && c.custo - melhor.custo <= 4);
    if (melhor && !deslocamentoBrusco && !ambiguo) return { projecao: melhor, indicio: null, estado: 'alinhado', tempo: 0 } as const;
    if (!melhor && rumo !== null && candidatos.some(c => c.distancia <= Math.max(7, amostra.precisao) && c.angulo >= 130) &&
        !candidatos.some(c => c.distancia <= Math.max(7, amostra.precisao) && c.angulo < 80)) {
        return { projecao: null, indicio: 'contramao', estado: 'contramao', tempo: 650 } as const;
    }
    const fora = distancia > Math.max(12, amostra.precisao * 1.5);
    const provavel = movimento.emMovimento && distancia > Math.max(7, amostra.precisao * 1.5);
    return { projecao: null, indicio: fora || provavel ? 'fora' : null, estado: fora ? 'fora' : 'incerto',
        tempo: fora ? 650 : 1800 } as const;
}

export function criarMotorNavegacao() {
    let anterior: AmostraValidada | null = null;
    let ultimoInstante = -Infinity;
    let suspeita: AmostraValidada | null = null;
    let ancora: AmostraValidada | null = null;
    let filtrado: LatLng | null = null;
    let rumoFisico: number | null = null;
    let janela: JanelaRota | null = null;
    let progresso: number | null = null;
    let inicioDesvio: { tipo: Desvio; instante: number } | null = null;

    function perderSinal() {
        anterior = null;
        suspeita = null;
        ancora = null;
        filtrado = null;
        rumoFisico = null;
        progresso = null;
        inicioDesvio = null;
    }

    return {
        perderSinal,
        processar(bruta: AmostraBruta, agora: number, rota: JanelaRota | null): Resultado | MotivoGps {
            // Um ajuste para trás no relógio do aparelho pode invalidar o
            // watermark de ordem. A frescura continua validada pelo fix novo.
            if (ultimoInstante > agora + GPS_TOLERANCIA_FUTURO_MS) {
                ultimoInstante = -Infinity;
                perderSinal();
            }
            const amostra = validarAmostra(bruta, agora, ultimoInstante);
            if (typeof amostra === 'string') return amostra;
            const intervaloMs = anterior ? amostra.instante - anterior.instante : 0;
            if (intervaloMs >= GPS_EXPIRA_MS) perderSinal();
            if (anterior) {
                const distancia = distanciaMetros(anterior.ponto, amostra.ponto);
                const margem = anterior.precisao + amostra.precisao + 8;
                const implausivel = distancia > margem + (intervaloMs / 1000) * 60;
                if (implausivel) {
                    const recuperou = suspeita && amostra.instante - suspeita.instante < GPS_EXPIRA_MS &&
                        distanciaMetros(suspeita.ponto, amostra.ponto) <= margem + 30;
                    if (!recuperou) {
                        suspeita = amostra;
                        return 'salto';
                    }
                    perderSinal();
                }
            }
            suspeita = null;
            ultimoInstante = amostra.instante;
            if (janela?.medidas !== rota?.medidas || janela?.inicio !== rota?.inicio || janela?.fim !== rota?.fim) {
                const novoTrecho = janela?.medidas !== rota?.medidas;
                inicioDesvio = null;
                if (novoTrecho) progresso = null;
            }
            janela = rota;

            const precisa = amostra.precisao <= 20;
            if (!ancora || amostra.instante - ancora.instante > 2600) ancora = anterior ?? amostra;
            const distAncora = distanciaMetros(ancora.ponto, amostra.ponto);
            const segundos = (amostra.instante - ancora.instante) / 1000;
            const minimoMovimento = amostra.velocidade !== null && amostra.velocidade < 1 ? 7 : 3;
            const deslocou = precisa && ancora.precisao <= 20 && segundos > 0 && segundos <= 3 &&
                distAncora >= Math.max(minimoMovimento, (ancora.precisao + amostra.precisao) * 0.55) && distAncora / segundos >= 1.2;
            const rumoDeslocamento = deslocou ? rumoEntre(ancora.ponto, amostra.ponto) : null;
            const velocidade = amostra.velocidade ?? (deslocou ? distAncora / segundos : null);
            const emMovimento = precisa && ((amostra.velocidade ?? 0) >= 1.7 || deslocou);
            const rumoSensor = emMovimento && (amostra.velocidade ?? 0) >= 2 ? amostra.rumoSensor : null;
            const rumoMedido = rumoDeslocamento !== null && rumoSensor !== null &&
                diferencaAngular(rumoSensor, rumoDeslocamento) > 65 ? rumoDeslocamento : rumoSensor ?? rumoDeslocamento;
            if (rumoMedido !== null) {
                rumoFisico = rumoFisico === null || diferencaAngular(rumoFisico, rumoMedido) > 45
                    ? rumoMedido : interpolarHeading(rumoFisico, rumoMedido, 0.8);
            }
            if (deslocou) ancora = amostra;

            const distanciaFiltrada = filtrado ? distanciaMetros(filtrado, amostra.ponto) : Infinity;
            const jitter = Math.min(4, amostra.precisao * 0.65);
            if (!filtrado || emMovimento || distanciaFiltrada > jitter) filtrado = amostra.ponto;
            anterior = amostra;
            const movimento = { rumo: rumoMedido, velocidade, emMovimento };
            const analise = rota && precisa ? analisarRota(rota, amostra, movimento, progresso) : null;
            const estado = analise?.estado ?? (precisa ? 'incerto' : 'degradado');
            let projecao: Projecao | null = analise?.projecao ?? null;
            if (projecao && rota) {
                if (!emMovimento && filtrado !== amostra.ponto) {
                    const [lngA, latA] = rota.medidas.coordenadas[projecao.indice];
                    const [lngB, latB] = rota.medidas.coordenadas[projecao.indice + 1];
                    projecao = { ...projetarNoSegmento(filtrado, { longitude: lngA, latitude: latA },
                        { longitude: lngB, latitude: latB }), indice: projecao.indice };
                }
                progresso = metrosProjetados(rota.medidas, projecao);
            }
            const indicio = analise?.indicio ?? null;
            if (!indicio) inicioDesvio = null;
            else if (inicioDesvio?.tipo !== indicio) inicioDesvio = { tipo: indicio, instante: amostra.instante };
            const evidenciasDesde = inicioDesvio?.instante ?? null;
            const desvio = evidenciasDesde !== null && analise && amostra.instante - evidenciasDesde >= analise.tempo ? indicio : null;
            return { amostra, pontoFiltrado: filtrado, movimento: { ...movimento, rumo: rumoFisico },
                projecao, estado, desvio, evidenciasDesde, intervaloMs };
        },
    };
}
