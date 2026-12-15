import {
    coordenadaValida, distanciaMetros, interpolarHeading, metrosProjetados, projetarNoSegmento, posicaoCompativelComTrecho,
    type LatLng, type MedidasRota, type Projecao,
} from '../maps/index.ts';

export const INTERVALO_GPS_MS = 650;
export const GPS_EXPIRA_MS = 5000;
export const GPS_VISUAL_EXPIRA_MS = 30000;
const GPS_TOLERANCIA_FUTURO_MS = 1000;
const GPS_TOLERANCIA_VISUAL_FUTURO_MS = 5000;
export const PRECISAO_MOTOR_METROS = 65;
const VELOCIDADE_FISICA_MAXIMA = 45;
const PRECISAO_VISUAL_METROS = 5000;
// Limite visual não altera validade ou origem da amostra física.
export const ANIMACAO_MAXIMA_MS = 320;
export const PRECISAO_DIRECOES_METROS = 55;
export const PRECISAO_PUBLICACAO_METROS = 35;
const PRECISAO_ORIENTACAO_METROS = 50;
const PRAZO_CONTINUIDADE_MS = 5500;
const PRAZO_ESTIMATIVA_MS = 3200;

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
// Somente para amostras físicas já aceitas pelo motor, nunca projeções.
export function fixRoteavel(fix: AmostraValidada | null | undefined, agora: number): fix is AmostraValidada {
    return !!fix && fix.precisao <= PRECISAO_DIRECOES_METROS && agora - fix.instante < GPS_EXPIRA_MS &&
        fix.instante <= agora + GPS_TOLERANCIA_FUTURO_MS;
}
export type EstadoGps = 'buscando' | 'degradado' | 'incerto' | 'alinhado' | 'fora' | 'contramao';
export type MotivoGps = 'coordenada' | 'timestamp-invalido' | 'duplicada' | 'fora-de-ordem' |
    'antiga' | 'futura' | 'precisao-invalida' | 'precisao-baixa' | 'salto';
type Desvio = 'fora' | 'contramao';

type Movimento = { rumo: number | null; velocidade: number | null; emMovimento: boolean };
export type MotivoOrientacao = 'sem-geometria' | 'precisao' | 'sem-segmento' | 'rumo-incompativel' |
    'ambiguo' | 'aguardando-continuidade' | 'desvio-lateral' | 'rumo-oposto' | 'alinhado' | 'estimado';
type Orientacao = { metros: number; aproximada: boolean };
type Referencia = { metros: number; instante: number };
type Analise = {
    estado: EstadoGps;
    motivo: MotivoOrientacao;
    candidato: Candidato | null;
    distancia: number | null;
    angulo: number | null;
    indicio: Desvio | null;
    tempo: number;
    exato: boolean;
};
type JanelaRota = { medidas: MedidasRota; inicio: number; fim: number };
type Resultado = {
    amostra: AmostraValidada;
    pontoFiltrado: LatLng;
    movimento: Movimento;
    estado: EstadoGps;
    orientacao: Orientacao | null;
    motivoOrientacao: MotivoOrientacao;
    distanciaLateral: number | null;
    anguloComVia: number | null;
    rumoDirecoes: number | null;
    projecao: Projecao | null;
    desvio: Desvio | null;
    desvioEvidente: boolean;
    evidenciasDesde: number | null;
    intervaloMs: number;
};

export function avaliarAmostraVisual(bruta: AmostraBruta, agora: number):
    { ponto: LatLng; limite: MotivoGps | null } | MotivoGps {
    const { coords: { latitude, longitude, accuracy }, timestamp } = bruta;
    if (!coordenadaValida({ latitude, longitude })) return 'coordenada';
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

function alcanceFisico(a: AmostraValidada, b: AmostraValidada) {
    return VELOCIDADE_FISICA_MAXIMA * (b.instante - a.instante) / 1000 + 3 * b.precisao;
}

function saltoLateral(a: AmostraValidada, b: AmostraValidada, distancia: number) {
    if (distancia <= 50 || b.rumoSensor === null || b.velocidade === null || b.velocidade < 3 || b.precisao > 25) return false;
    const velocidade = Math.min(VELOCIDADE_FISICA_MAXIMA, Math.max(a.velocidade ?? 0, b.velocidade) + 10);
    const margem = velocidade * (b.instante - a.instante) / 1000 + 3 * b.precisao;
    return distancia > margem && diferencaAngular(b.rumoSensor, rumoEntre(a.ponto, b.ponto)) > 60;
}

type Candidato = Projecao & { metros: number; angulo: number; custo: number };

function buscarSegmentos(rota: JanelaRota, amostra: AmostraValidada, rumo: number | null,
    referencia: number | null, alcance: number) {
    const { medidas: { coordenadas, acumuladas }, inicio, fim } = rota;
    const candidatos: Candidato[] = [];
    const limite = Math.min(fim - 1, coordenadas.length - 2);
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
        if (proj.distancia > Math.max(22, Math.min(68, 2 * amostra.precisao))) continue;
        const metros = metrosProjetados(rota.medidas, { ...proj, indice });
        if (referencia !== null && Math.abs(metros - referencia) > alcance) continue;
        const angulo = rumo === null ? 0 : diferencaAngular(rumo, proj.bearing);
        const continuidade = referencia === null ? 0 : Math.min(8, Math.abs(metros - referencia) * 0.08);
        candidatos.push({ ...proj, indice, metros, angulo, custo: proj.distancia + angulo * 0.11 + continuidade });
    }
    return candidatos.sort((a, b) => a.custo - b.custo);
}

function analisarRota(rota: JanelaRota, amostra: AmostraValidada, movimento: Movimento,
    referencia: Referencia | null): Analise {
    const rumo = movimento.emMovimento ? movimento.rumo : null;
    const segundos = referencia ? (amostra.instante - referencia.instante) / 1000 : 0;
    const metroReferencia = referencia?.metros ?? null;
    const alcance = Math.max(34, Math.min(135, (movimento.velocidade ?? 12) * segundos + amostra.precisao + 22));
    const locais = buscarSegmentos(rota, amostra, rumo, metroReferencia, alcance);
    const candidatos = locais.length || referencia === null ? locais : buscarSegmentos(rota, amostra, rumo, null, alcance);
    let menorDistancia = candidatos.reduce((menor, candidato) => Math.min(menor, candidato.distancia), Infinity);
    const { acumuladas, coordenadas } = rota.medidas;
    if (acumuladas[rota.fim] - acumuladas[rota.inicio] < 0.2) {
        const [longitude, latitude] = coordenadas[rota.fim];
        menorDistancia = distanciaMetros(amostra.ponto, { longitude, latitude });
    }
    // Candidatos de encaixe são filtrados por proximidade. Meça o afastamento
    // real da perna obrigatória quando nenhum segmento passou nesse filtro.
    if (!Number.isFinite(menorDistancia)) {
        for (let i=rota.inicio;i<rota.fim;i++) {
            const [lngA,latA]=coordenadas[i], [lngB,latB]=coordenadas[i+1];
            menorDistancia=Math.min(menorDistancia,projetarNoSegmento(amostra.ponto,
                {longitude:lngA,latitude:latA},{longitude:lngB,latitude:latB}).distancia);
        }
    }
    const distancia = Number.isFinite(menorDistancia) ? menorDistancia : null;
    const base = { distancia, angulo: null, candidato: null, indicio: null, tempo: 0, exato: false } as const;

    if (amostra.precisao > PRECISAO_ORIENTACAO_METROS) return { ...base, estado: 'degradado', motivo: 'precisao' };
    const fora = menorDistancia > Math.max(12, amostra.precisao * 1.3);
    const faixa = Math.min(32, Math.max(7, amostra.precisao * 0.85 + 3));
    const provavel = movimento.emMovimento && menorDistancia > Math.max(7, amostra.precisao * 0.95) &&
        menorDistancia > faixa;
    // Em repouso, só um afastamento grande, preciso e persistente autoriza recuperação.
    const foraParado = !movimento.emMovimento && amostra.precisao <= 25 &&
        !posicaoCompativelComTrecho(rota.medidas, rota.inicio, rota.fim, amostra.ponto, amostra.precisao);
    if (fora || provavel) return { ...base, estado: fora ? 'fora' : 'incerto', motivo: 'desvio-lateral',
        indicio: movimento.emMovimento || foraParado ? 'fora' : null,
        tempo: foraParado ? 2100 : fora ? 650 : 1800 };

    const faixaSentido = Math.max(7, Math.min(22, amostra.precisao * 0.8));
    const proximoOposto = candidatos.find(c => c.distancia <= faixaSentido && c.angulo >= 130);
    const direcaoCompativel = candidatos.some(c => c.distancia <= faixaSentido && c.angulo < 80);
    if (rumo !== null && proximoOposto && !direcaoCompativel) {
        return { ...base, angulo: proximoOposto.angulo, estado: 'contramao', motivo: 'rumo-oposto',
            indicio: 'contramao', tempo: 650 };
    }

    const melhor = candidatos.find(c => c.angulo <= 72 && c.distancia <= faixa);
    if (!melhor) {
        const motivo = menorDistancia > faixa ? 'sem-segmento' : 'rumo-incompativel';
        return { ...base, estado: amostra.precisao > 35 ? 'degradado' : 'incerto', motivo, angulo: candidatos[0]?.angulo ?? null };
    }
    const ambiguo = candidatos.some(c => c !== melhor && c.angulo <= 72 && c.distancia <= faixa &&
        Math.abs(c.metros - melhor.metros) > Math.max(18, amostra.precisao * 0.75) &&
        c.custo - melhor.custo <= Math.max(4, amostra.precisao * 0.25));
    if (ambiguo) return { ...base, angulo: melhor.angulo, estado: 'incerto', motivo: 'ambiguo' };

    if (referencia && movimento.emMovimento && referencia.metros - melhor.metros > Math.max(12, amostra.precisao * 0.65)) {
        return { ...base, angulo: melhor.angulo, estado: 'contramao', motivo: 'rumo-oposto',
            indicio: 'contramao', tempo: 650 };
    }
    const salto = referencia !== null && Math.abs(melhor.metros - referencia.metros) > alcance;
    if (salto) return { ...base, angulo: melhor.angulo, estado: 'incerto', motivo: 'aguardando-continuidade' };

    // A faixa de orientação jamais é usada para mover o veículo.
    const raioVisual = Math.min(7, Math.max(3, amostra.precisao * 0.8));
    const exato = amostra.precisao <= 20 && melhor.distancia <= raioVisual && melhor.angulo <= 55;
    return { ...base, angulo: melhor.angulo, candidato: melhor, estado: exato ? 'alinhado' : 'incerto',
        motivo: exato ? 'alinhado' : 'aguardando-continuidade', exato };
}

// Em trânsito lento o intervalo curto de heading não supera a incerteza
// de GPS moderado. Comprove deslocamento em uma janela limitada antes de
// permitir orientação aproximada; nunca promova a precisão do fix.
function criarEvidenciaMovimentoLento() {
    let amostras: AmostraValidada[] = [];
    function reiniciar() { amostras = []; }
    return {
        reiniciar,
        avaliar(amostra: AmostraValidada) {
            const velocidade = amostra.velocidade;
            const rumo = amostra.rumoSensor;
            if (amostra.precisao > PRECISAO_ORIENTACAO_METROS || velocidade === null ||
                velocidade < 1.2 || velocidade >= 1.7 || rumo === null) {
                reiniciar();
                return false;
            }
            const ultima = amostras.at(-1);
            if (ultima && (amostra.instante - ultima.instante >= GPS_EXPIRA_MS ||
                diferencaAngular(rumo, ultima.rumoSensor!) > 35)) reiniciar();
            amostras.push(amostra);
            // Janela móvel, limitada também em número de amostras.
            while (amostras.length > 128 || amostra.instante - amostras[0].instante > 40000)
                amostras.shift();
            const primeira = amostras[0];
            const tempo = amostra.instante - primeira.instante;
            if (tempo < 30000 || amostras.length < 8) return false;
            let distanciaSensor = 0, piorPrecisao = 0;
            for (let i = 0; i < amostras.length; i++) {
                const fix = amostras[i];
                if (diferencaAngular(rumo, fix.rumoSensor!) > 35) return false;
                piorPrecisao = Math.max(piorPrecisao, fix.precisao);
                if (i) distanciaSensor += fix.velocidade! * (fix.instante - amostras[i - 1].instante) / 1000;
            }
            const deslocamento = distanciaMetros(primeira.ponto, amostra.ponto);
            return deslocamento >= Math.max(25, piorPrecisao * 0.8, distanciaSensor * 0.65) &&
                deslocamento <= distanciaSensor * 1.5 &&
                diferencaAngular(rumoEntre(primeira.ponto, amostra.ponto), rumo) <= 35;
        },
    };
}

export function criarMotorNavegacao() {
    const movimentoLento = criarEvidenciaMovimentoLento();
    let anterior: AmostraValidada | null = null;
    let ultimoInstante = -Infinity;
    let suspeita: AmostraValidada | null = null;
    let ancora: AmostraValidada | null = null;
    let filtrado: LatLng | null = null;
    let rumoFisico: number | null = null;
    let janela: JanelaRota | null = null;
    let progresso: Referencia | null = null;
    let candidatoAnterior: Referencia | null = null;
    let ultimoRumoMedido: number | null = null;
    let inicioDesvio: { tipo: Desvio; instante: number; evidenteDesde: number | null } | null = null;

    function perderSinal() {
        movimentoLento.reiniciar();
        anterior = null;
        suspeita = null;
        ancora = null;
        filtrado = null;
        rumoFisico = null;
        progresso = null;
        candidatoAnterior = null;
        ultimoRumoMedido = null;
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
            const retomada = intervaloMs >= GPS_EXPIRA_MS;
            if (retomada) {
                movimentoLento.reiniciar();
                suspeita = null;
                ancora = null;
                filtrado = null;
                rumoFisico = null;
                ultimoRumoMedido = null;
                inicioDesvio = null;
                candidatoAnterior = null;
            }
            if (anterior && !retomada) {
                const distancia = distanciaMetros(anterior.ponto, amostra.ponto);
                const implausivel = distancia > alcanceFisico(anterior, amostra) || saltoLateral(anterior, amostra, distancia);
                if (implausivel) {
                    const recuperou = suspeita && amostra.instante > suspeita.instante &&
                        amostra.instante - suspeita.instante < GPS_EXPIRA_MS &&
                        distanciaMetros(suspeita.ponto, amostra.ponto) <= alcanceFisico(suspeita, amostra);
                    if (!recuperou) {
                        movimentoLento.reiniciar();
                        ultimoRumoMedido = null;
                        suspeita = amostra;
                        return 'salto';
                    }
                    perderSinal();
                }
            }
            suspeita = null;
            ultimoInstante = amostra.instante;
            if (janela?.medidas !== rota?.medidas || janela?.inicio !== rota?.inicio || janela?.fim !== rota?.fim) {
                inicioDesvio = null;
                progresso = null;
                candidatoAnterior = null;
            }
            janela = rota;

            const precisa = amostra.precisao <= PRECISAO_ORIENTACAO_METROS;
            const janelaRumoMs = amostra.rumoSensor === null ? 6000 : 2600;
            if (!ancora || amostra.instante - ancora.instante > janelaRumoMs) ancora = retomada ? amostra : anterior ?? amostra;
            const distAncora = distanciaMetros(ancora.ponto, amostra.ponto);
            const segundos = (amostra.instante - ancora.instante) / 1000;
            const minimoMovimento = amostra.velocidade !== null && amostra.velocidade < 1 ? 7 : 3;
            const deslocou = precisa && ancora.precisao <= PRECISAO_ORIENTACAO_METROS && segundos > 0 && segundos <= janelaRumoMs / 1000 &&
                distAncora >= Math.max(minimoMovimento, (ancora.precisao + amostra.precisao) * (amostra.rumoSensor === null ? 0.4 : 0.55)) && distAncora / segundos >= 1.2;
            const rumoDeslocamento = deslocou ? rumoEntre(ancora.ponto, amostra.ponto) : null;
            const velocidade = amostra.velocidade ?? (deslocou ? distAncora / segundos : null);
            const lentoComprovado = movimentoLento.avaliar(amostra);
            const emMovimento = precisa && ((amostra.velocidade ?? 0) >= 1.7 || deslocou);
            const rumoSensor = emMovimento && (amostra.velocidade ?? 0) >= 2 ? amostra.rumoSensor : null;
            const rumoMedido = rumoDeslocamento !== null && rumoSensor !== null &&
                amostra.precisao <= 15 && segundos <= 1.6 && diferencaAngular(rumoSensor, rumoDeslocamento) > 65
                ? rumoDeslocamento : rumoSensor ?? rumoDeslocamento;
            const rumoDirecoes = rumoSensor !== null && rumoMedido !== null && ultimoRumoMedido !== null &&
                amostra.precisao <= 18 && (amostra.velocidade ?? 0) >= 5 &&
                diferencaAngular(rumoSensor, rumoMedido) <= 25 && diferencaAngular(rumoMedido, ultimoRumoMedido) <= 30
                ? rumoMedido : null;
            ultimoRumoMedido = rumoMedido;
            if (rumoMedido !== null) {
                rumoFisico = rumoFisico === null || diferencaAngular(rumoFisico, rumoMedido) > 45
                    ? rumoMedido : interpolarHeading(rumoFisico, rumoMedido, 0.8);
            }
            if (deslocou) ancora = amostra;

            const distanciaFiltrada = filtrado ? distanciaMetros(filtrado, amostra.ponto) : Infinity;
            const jitter = Math.min(4, amostra.precisao * 0.65);
            if (!filtrado || distanciaFiltrada > 5 || (emMovimento && amostra.precisao <= 10)) filtrado = amostra.ponto;
            else if (emMovimento) {
                // Apenas oscilações curtas entre observações físicas. Mudança de
                // via, retorno ou salto maior usa imediatamente a observação.
                const peso = Math.max(0.55, (velocidade ?? 0) / 10);
                filtrado = {
                    latitude: filtrado.latitude + (amostra.ponto.latitude - filtrado.latitude) * Math.min(1, peso),
                    longitude: filtrado.longitude + (amostra.ponto.longitude - filtrado.longitude) * Math.min(1, peso),
                };
            } else if (distanciaFiltrada > jitter) filtrado = amostra.ponto;
            anterior = amostra;
            const movimento = { rumo: rumoMedido, velocidade, emMovimento };
            const recente = progresso && amostra.instante - progresso.instante <= PRAZO_CONTINUIDADE_MS ? progresso : null;
            // Evidência lenta é restrita à orientação de rota. Não muda
            // movimento físico, bearing de Directions, detector ou chegada.
            const movimentoOrientacao = lentoComprovado
                ? { ...movimento, emMovimento: true, rumo: amostra.rumoSensor }
                : movimento;
            const analise = rota ? analisarRota(rota, amostra, movimentoOrientacao, recente) : null;
            let estado = analise?.estado ?? (precisa ? 'incerto' : 'degradado');
            let motivoOrientacao: MotivoOrientacao = analise?.motivo ?? 'sem-geometria';
            const candidato = analise?.candidato ?? null;
            const compativel = candidato && candidatoAnterior && amostra.instante - candidatoAnterior.instante <= 3000 &&
                candidato.metros >= candidatoAnterior.metros - 10 &&
                Math.abs(candidato.metros - candidatoAnterior.metros) <= Math.max(25, (velocidade ?? 10) *
                    (amostra.instante - candidatoAnterior.instante) / 1000 + amostra.precisao);
            let orientacao: Orientacao | null = null;
            let projecao: Projecao | null = null;
            if (candidato && (analise?.exato || (compativel && (movimentoOrientacao.emMovimento || recente)))) {
                const metros = Math.max(recente?.metros ?? 0, candidato.metros);
                progresso = { metros, instante: amostra.instante };
                orientacao = { metros, aproximada: !analise?.exato };
                motivoOrientacao = analise?.exato ? 'alinhado' : 'estimado';
                estado = 'alinhado';
                projecao = analise?.exato ? candidato : null;
                if (projecao && rota && !emMovimento && filtrado !== amostra.ponto) {
                    const [lngA, latA] = rota.medidas.coordenadas[projecao.indice];
                    const [lngB, latB] = rota.medidas.coordenadas[projecao.indice + 1];
                    projecao = { ...projetarNoSegmento(filtrado, { longitude: lngA, latitude: latA },
                        { longitude: lngB, latitude: latB }), indice: projecao.indice };
                }
            } else if (progresso && analise) {
                const lapso = amostra.instante - progresso.instante;
                const oscilacao = analise.estado === 'incerto' && analise.indicio === 'fora' &&
                    !inicioDesvio && lapso <= 1600;
                const estimavel = !analise.indicio && (analise.motivo === 'precisao' ||
                    analise.motivo === 'rumo-incompativel' || candidato);
                if (oscilacao || (estimavel && lapso <= PRAZO_ESTIMATIVA_MS)) {
                    orientacao = { metros: progresso.metros, aproximada: true };
                }
            }
            candidatoAnterior = candidato ? { metros: candidato.metros, instante: amostra.instante } : null;
            // O encaixe visual permanece responsivo; só a consulta externa exige
            // afastamento adaptativo e persistência. Não trate ausência de candidato como 60 m.
            const lateral = analise?.distancia ?? 0;
            const indicio = analise?.indicio === 'fora' &&
                lateral <= Math.max(25, amostra.precisao * 1.3) ? null : analise?.indicio ?? null;
            const evidente = amostra.precisao <= 25 && movimento.emMovimento &&
                (indicio === 'contramao' || (indicio === 'fora' && lateral > 60));
            if (!indicio) inicioDesvio = null;
            else if (inicioDesvio?.tipo !== indicio) inicioDesvio = { tipo: indicio, instante: amostra.instante,
                evidenteDesde: evidente ? amostra.instante : null };
            else inicioDesvio.evidenteDesde = evidente ? inicioDesvio.evidenteDesde ?? amostra.instante : null;
            const evidenciasDesde = inicioDesvio?.instante ?? null;
            const graveDesde = inicioDesvio?.evidenteDesde ?? null;
            const graveConfirmado = graveDesde !== null && amostra.instante - graveDesde >= 1300;
            const persistencia = movimento.emMovimento ? 2000 : 2100;
            const desvio = graveConfirmado || (evidenciasDesde !== null && amostra.instante - evidenciasDesde >= persistencia) ? indicio : null;
            return { amostra, pontoFiltrado: filtrado, movimento: { ...movimento, rumo: rumoFisico },
                projecao, estado, desvio, desvioEvidente: !!desvio && graveConfirmado, evidenciasDesde, intervaloMs, orientacao, motivoOrientacao, rumoDirecoes,
                distanciaLateral: analise?.distancia ?? null, anguloComVia: analise?.angulo ?? null };
        },
    };
}

type EventoRecalculo = { tipo: Desvio; desde: number };

function medirDesvio(rota: JanelaRota, amostra: AmostraValidada, rumo: number | null) {
    const segmentos: { distancia: number; angulo: number }[] = [];
    let distancia = Infinity;
    let lateral = 0;
    let bearing = 0;
    let interior = false;
    const { coordenadas, acumuladas } = rota.medidas;
    for (let i = rota.inicio; i < rota.fim; i++) {
        if (acumuladas[i + 1] - acumuladas[i] < 0.2) continue;
        const [lngA, latA] = coordenadas[i], [lngB, latB] = coordenadas[i + 1];
        const p = projetarNoSegmento(amostra.ponto, { longitude: lngA, latitude: latA },
            { longitude: lngB, latitude: latB });
        if (p.distancia < distancia) {
            distancia = p.distancia;
            bearing = p.bearing;
            interior = p.t > 0 && p.t < 1;
            lateral = p.distancia * Math.sin((rumoEntre(p.ponto, amostra.ponto) - bearing) * Math.PI / 180);
        }
        segmentos.push({ distancia: p.distancia, angulo: rumo === null ? 0 : diferencaAngular(rumo, p.bearing) });
    }
    // Em uma curva, considere os segmentos vizinhos dentro da incerteza do GPS.
    const faixa = distancia + Math.min(10, amostra.precisao);
    const angulo = segmentos.reduce((menor, p) => p.distancia <= faixa ? Math.min(menor, p.angulo) : menor, 180);
    return { distancia, angulo, lateral, bearing, interior };
}

export function criarDetectorRecalculo() {
    let janela: JanelaRota | null = null;
    let ultimoFix = -Infinity;
    let leituras: ReturnType<typeof medirDesvio>[] = [];
    let referenciaLateral: { bearing: number; desvios: number[] } | null = null;
    let fixesNaJanela = 0;
    let rumosDivergentes = 0;
    let retornoAoTrajeto = 0;
    let fixesNaNovaRota = 0;
    let rumoNaNovaRota: number | null = null;
    let mudancasDeRumo = 0;
    let evento: EventoRecalculo | null = null;
    let rotaDoEvento: JanelaRota | null = null;

    function reiniciarEvidencias() {
        leituras = [];
        rumosDivergentes = 0;
        retornoAoTrajeto = 0;
        fixesNaNovaRota = 0;
        mudancasDeRumo = 0;
    }

    function encerrarEvento() {
        reiniciarEvidencias();
        rumoNaNovaRota = null;
        rotaDoEvento = null;
        evento = null;
    }

    return {
        reiniciar() {
            encerrarEvento();
            janela = null;
            referenciaLateral = null;
            fixesNaJanela = 0;
            ultimoFix = -Infinity;
        },
        interromperFixes: reiniciarEvidencias,
        avaliar(amostra: AmostraValidada, rota: JanelaRota | null, movimento: Movimento) {
            if (janela?.medidas !== rota?.medidas || janela?.inicio !== rota?.inicio || janela?.fim !== rota?.fim) {
                reiniciarEvidencias();
                referenciaLateral = null;
                fixesNaJanela = 0;
            } else if (amostra.instante - ultimoFix >= GPS_EXPIRA_MS) reiniciarEvidencias();
            janela = rota;
            ultimoFix = amostra.instante;
            const velocidade = amostra.velocidade ?? movimento.velocidade ?? 0;
            if (!rota || amostra.precisao > PRECISAO_DIRECOES_METROS || velocidade < 1) {
                reiniciarEvidencias();
                return { evento, novo: false };
            }
            const rumo = amostra.rumoSensor ?? movimento.rumo;
            const leitura = medirDesvio(rota, amostra, rumo);
            const { distancia, angulo, bearing, interior } = leitura;
            if (!Number.isFinite(distancia)) {
                reiniciarEvidencias();
                return { evento, novo: false };
            }
            const limite = Math.max(12, 1.2 * amostra.precisao);
            const referencia = referenciaLateral ??= { bearing, desvios: [] };
            const mesmoSegmento = interior && diferencaAngular(bearing, referencia.bearing) <= 15;
            // A origem da geometria vem de um fix. Estime o viés inicial com
            // leituras alinhadas, dentro da precisão, antes de medir a saída.
            if (++fixesNaJanela <= 5 && mesmoSegmento && rumo !== null && angulo <= 15 &&
                distancia <= 1.7 * amostra.precisao && referencia.desvios.length < 3)
                referencia.desvios.push(leitura.lateral);
            const iniciais = referencia.desvios;
            let vies = 0;
            if (iniciais.length >= 2 && iniciais.every(d => Math.sign(d) === Math.sign(iniciais[0]))) {
                const ordenados = [...iniciais].sort((a, b) => a - b);
                vies = Math.max(-8, Math.min(8, ordenados[Math.floor(ordenados.length / 2)]));
            }
            leituras.push(leitura);
            if (leituras.length > 3) leituras.shift();
            const lateral = leituras.length === 3 && leituras.reduce((soma, l) =>
                soma + (l.interior && diferencaAngular(l.bearing, referencia.bearing) <= 15 &&
                    Math.sign(l.lateral) === Math.sign(vies)
                    ? Math.max(0, Math.abs(l.lateral) - Math.abs(vies)) : l.distancia), 0) / 3 > limite;
            rumosDivergentes = rumo !== null && velocidade > 3 && angulo > 60 ? rumosDivergentes + 1 : 0;

            const tipo = rumosDivergentes >= 2 ? 'contramao' : lateral ? 'fora' : null;
            if (evento && rotaDoEvento) {
                const original = rota.medidas === rotaDoEvento.medidas
                    ? { distancia, angulo } : medirDesvio(rotaDoEvento, amostra, rumo);
                retornoAoTrajeto = original.distancia <= limite / 2 && original.angulo <= 30 ? retornoAoTrajeto + 1 : 0;
                if (rota.medidas !== rotaDoEvento.medidas) {
                    fixesNaNovaRota = distancia <= limite / 2 && angulo <= 30 ? fixesNaNovaRota + 1 : 0;
                    if (fixesNaNovaRota >= 3) rumoNaNovaRota ??= rumo;
                }
                // A geometria nova pode pedir outra conversão enquanto o motorista continua
                // no mesmo sentido do desvio original. Rearme ao voltar ou mudar de curso.
                mudancasDeRumo = rumoNaNovaRota !== null && rumo !== null && velocidade > 3 &&
                    diferencaAngular(rumoNaNovaRota, rumo) > 35 ? mudancasDeRumo + 1 : 0;
                if (retornoAoTrajeto < 3 && mudancasDeRumo < 2) return { evento, novo: false };
                const voltou = retornoAoTrajeto >= 3;
                encerrarEvento();
                if (voltou) return { evento, novo: false };
            }
            if (!tipo) return { evento, novo: false };
            evento = { tipo, desde: amostra.instante };
            rotaDoEvento = rota;
            return { evento, novo: true };
        },
    };
}

// Recuperação independente do evento de desvio: uma geometria existente pode
// continuar incompatível depois de uma consulta, ou não gerar novo evento.
// Somente fixes operacionais recentes e deslocamento real autorizam a consulta.
export function criarRecuperacaoOrientacao() {
    let primeira: AmostraValidada | null = null;
    let ultima: AmostraValidada | null = null;
    let leituras = 0;
    let piorPrecisao = 0;
    let elegivel = false;
    let ultimoEnvio: { ponto: LatLng; instante: number } | null = null;
    function interromper() {
        primeira = ultima = null;
        leituras = 0;
        piorPrecisao = 0;
        elegivel = false;
    }
    return {
        interromper,
        reiniciar() { interromper(); ultimoEnvio = null; },
        ativa() { return elegivel; },
        registrarEnvio(amostra: AmostraValidada, agora: number) {
            ultimoEnvio = { ponto: amostra.ponto, instante: agora };
        },
        avaliar(amostra: AmostraValidada, movimento: Movimento, semOrientacao: boolean, agora: number) {
            const velocidade = amostra.velocidade ?? movimento.velocidade ?? 0;
            if (!semOrientacao || amostra.precisao <= 0 || amostra.precisao > PRECISAO_ORIENTACAO_METROS ||
                agora - amostra.instante >= GPS_EXPIRA_MS || amostra.instante > agora + 1000 ||
                velocidade < 1) {
                interromper();
                return false;
            }
            if (ultima && amostra.instante <= ultima.instante) return false;
            if (ultima && amostra.instante - ultima.instante >= GPS_EXPIRA_MS) interromper();
            primeira ??= amostra;
            ultima = amostra;
            leituras++;
            piorPrecisao = Math.max(piorPrecisao, amostra.precisao);
            // GPS moderado não deve condenar a recuperação indefinidamente. Exija
            // evidência mais longa e deslocamento superior ao dobro da incerteza,
            // sem ampliar precisão de encaixe, embarque ou publicação de GPS.
            const moderado = piorPrecisao > 35;
            elegivel = leituras >= (moderado ? 8 : 4) &&
                amostra.instante - primeira.instante >= (moderado ? 20000 : 8000) &&
                distanciaMetros(primeira.ponto, amostra.ponto) >= (moderado ? 2 * piorPrecisao : Math.max(10, piorPrecisao));
            return elegivel && (!ultimoEnvio || (agora - ultimoEnvio.instante >= 20000 &&
                distanciaMetros(ultimoEnvio.ponto, amostra.ponto) >= 12));
        },
    };
}


/**
 * Watchdog de disponibilidade, independente do detector de desvio. Autoriza
 * somente uma tentativa de Directions; não promove a confiança de orientação,
 * encaixe visual, chegada ou publicação. Mantém o intervalo entre envios
 * mesmo quando uma geometria candidata é recebida.
 */
export function criarWatchdogOrientacao() {
    const convencional = criarRecuperacaoOrientacao();
    let primeira: AmostraValidada | null = null;
    let ultima: AmostraValidada | null = null;
    let piorPrecisao = 0;
    let distanciaSensor = 0;
    let leituras = 0;
    let elegivel = false;
    let ultimoEnvio: AmostraValidada | null = null;
    let enviadoEm = -Infinity;

    function interromper() {
        convencional.interromper();
        limparEvidenciaModerada();
    }
    function limparEvidenciaModerada() {
        primeira = ultima = null;
        piorPrecisao = distanciaSensor = leituras = 0;
        elegivel = false;
    }
    return {
        interromper,
        reiniciar() {
            convencional.reiniciar();
            limparEvidenciaModerada();
            ultimoEnvio = null;
            enviadoEm = -Infinity;
        },
        ativa() { return elegivel || convencional.ativa(); },
        registrarEnvio(amostra: AmostraValidada, agora: number) {
            convencional.registrarEnvio(amostra, agora);
            ultimoEnvio = amostra;
            enviadoEm = agora;
        },
        avaliar(amostra: AmostraValidada, movimento: Movimento, semOrientacao: boolean, agora: number) {
            const base = convencional.avaliar(amostra, movimento, semOrientacao, agora);
            if (!semOrientacao || amostra.precisao <= 35 || amostra.precisao > PRECISAO_DIRECOES_METROS ||
                agora - amostra.instante >= GPS_EXPIRA_MS || amostra.instante > agora + 1000 ||
                amostra.velocidade === null || amostra.velocidade < 1.2 || amostra.velocidade > VELOCIDADE_FISICA_MAXIMA ||
                amostra.rumoSensor === null) {
                limparEvidenciaModerada();
                return base;
            }
            if (ultima && amostra.instante <= ultima.instante) return false;
            if (ultima && (amostra.instante - ultima.instante >= GPS_EXPIRA_MS ||
                diferencaAngular(amostra.rumoSensor, ultima.rumoSensor!) > 45)) limparEvidenciaModerada();
            if (ultima) distanciaSensor += amostra.velocidade * (amostra.instante - ultima.instante) / 1000;
            primeira ??= amostra;
            ultima = amostra;
            piorPrecisao = Math.max(piorPrecisao, amostra.precisao);
            leituras++;
            const tempo = amostra.instante - primeira.instante;
            const deslocamento = distanciaMetros(primeira.ponto, amostra.ponto);
            // GPS moderado pode ser insuficiente para dizer em qual rua se está.
            // Para autorizar uma consulta (não uma manobra), exigir deslocamento
            // consistente com velocidade e rumo reportados por 30 s no trânsito
            // lento, ou deslocamento de duas incertezas em pelo menos 20 s.
            const coerente = distanciaSensor > 0 &&
                deslocamento >= distanciaSensor * 0.65 && deslocamento <= distanciaSensor * 1.5 &&
                diferencaAngular(rumoEntre(primeira.ponto, amostra.ponto), amostra.rumoSensor) <= 35 &&
                diferencaAngular(primeira.rumoSensor!, amostra.rumoSensor) <= 35;
            elegivel = leituras >= 8 && coerente &&
                ((tempo >= 20000 && deslocamento >= 2 * piorPrecisao) ||
                 (tempo >= 30000 && deslocamento >= Math.max(25, piorPrecisao * 0.8)));
            const intervalo = !ultimoEnvio || (agora - enviadoEm >= 30000 &&
                distanciaMetros(ultimoEnvio.ponto, amostra.ponto) >= Math.max(12, piorPrecisao * 0.5));
            return base || (elegivel && intervalo);
        },
    };
}

/** Confirmação de uma geometria candidata por dois fixes distintos com orientação. */
export function criarConfirmacaoGeometria() {
    let candidataEm: number | null = null;
    let ultimoFix = -Infinity;
    let orientados = 0;
    return {
        reiniciar() { candidataEm = null; ultimoFix = -Infinity; orientados = 0; },
        receber(agora: number) { candidataEm = agora; ultimoFix = -Infinity; orientados = 0; },
        // Breve janela para o motor obter continuidade na geometria nova.
        // O prazo é finito, mesmo se nunca houver orientação.
        aguardando(agora: number) { return candidataEm !== null && agora - candidataEm < 3000; },
        avaliar(instante: number, orientacao: boolean, agora: number): number | null {
            if (candidataEm === null || instante < candidataEm || instante <= ultimoFix ||
                agora - instante >= GPS_EXPIRA_MS || instante > agora + 1000) return null;
            if (instante - ultimoFix >= GPS_EXPIRA_MS) orientados = 0;
            ultimoFix = instante;
            orientados = orientacao ? orientados + 1 : 0;
            if (orientados < 2) return null;
            const demora = Math.max(0, agora - candidataEm);
            candidataEm = null;
            return demora;
        },
    };
}

/** Episódio de saúde operacional, independente de HTTP, geometria e desvio.
 * Tempo de perda e tentativas sobrevivem a candidatos rejeitados, perda de
 * sinal e mudança de visibilidade. Reiniciar somente ao trocar escopo oficial.
 */
export function criarEpisodioOrientacao() {
    let desde: number | null = null;
    let ultimoFix = -Infinity;
    let orientados = 0;
    let tentativas = 0;
    let primeiraTentativa: number | null = null;
    let estado: 'observando' | 'pendente' | 'consultando' | 'candidata' | 'degradado' | 'orientado' = 'observando';
    function reiniciar() {
        desde = primeiraTentativa = null; ultimoFix = -Infinity; orientados = tentativas = 0; estado = 'observando';
    }
    function perder(agora: number) {
        desde ??= agora;
        orientados = 0;
        if (estado !== 'consultando' && estado !== 'candidata') estado = 'pendente';
    }
    return {
        reiniciar,
        perder,
        degradar(agora: number) { perder(agora); estado = 'degradado'; },
        enviada(agora: number) {
            desde ??= agora;
            primeiraTentativa ??= agora;
            tentativas++; orientados = 0; estado = 'consultando';
        },
        candidata(agora: number) { desde ??= agora; orientados = 0; estado = 'candidata'; },
        falhou() { if (desde !== null) estado = 'degradado'; },
        atual(agora: number) { return { estado, perdaMs: desde === null ? 0 : Math.max(0, agora - desde), tentativas }; },
        avaliar(instante: number, orientado: boolean, agora: number) {
            if (instante <= ultimoFix || agora - instante >= GPS_EXPIRA_MS || instante > agora + 1000) return null;
            if (instante - ultimoFix >= GPS_EXPIRA_MS) orientados = 0;
            ultimoFix = instante;
            if (!orientado) { perder(agora); return null; }
            // Orientação já recuperada na geometria anterior também pode encerrar
            // um episódio; HTTP/candidato sem fixes nunca encerra.
            if (desde === null) { estado = 'orientado'; return null; }
            if (++orientados < 2) return null;
            const resultado = { perdaMs: Math.max(0, agora - desde), tentativas,
                primeiraTentativaMs: primeiraTentativa === null ? null : Math.max(0, primeiraTentativa - desde) };
            desde = primeiraTentativa = null; orientados = tentativas = 0; estado = 'orientado';
            return resultado;
        },
    };
}

