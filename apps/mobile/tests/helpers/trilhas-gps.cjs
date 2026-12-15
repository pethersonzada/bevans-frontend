// Coordenadas de referência e trajetos são sintéticos. As distâncias da trilha estão em metros.
const BASE = { latitude: -8.6, longitude: -35.6 };
const RAIO_TERRA = 6_371_000;
const GRAUS_POR_METRO = 180 / (Math.PI * RAIO_TERRA);
const LONGITUDE_POR_METRO = GRAUS_POR_METRO / Math.cos(BASE.latitude * Math.PI / 180);
const INTERVALO_FIX_MS = 650;

function ponto(x, y) {
    return { latitude: BASE.latitude + y * GRAUS_POR_METRO, longitude: BASE.longitude + x * LONGITUDE_POR_METRO };
}

function metros({ latitude, longitude }) {
    return { x: (longitude - BASE.longitude) / LONGITUDE_POR_METRO, y: (latitude - BASE.latitude) / GRAUS_POR_METRO };
}

function movimento(x, y, vx, vy) {
    return {
        x, y, velocidade: Math.hypot(vx, vy),
        rumo: (Math.atan2(vx, vy) * 180 / Math.PI + 360) % 360,
    };
}

function aleatorio(semente) {
    let estado = semente >>> 0;
    return () => {
        estado = (estado + 0x6D2B79F5) >>> 0;
        let n = Math.imul(estado ^ (estado >>> 15), estado | 1);
        n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
        return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
}

function normal(random) {
    return Math.sqrt(-2 * Math.log(Math.max(Number.EPSILON, random()))) * Math.cos(2 * Math.PI * random());
}

const reta = (t, velocidade = 10) => movimento(t * velocidade, 0, velocidade, 0);
const INICIO_CURVA_S = 8;
const RAIO_CURVA_M = 15;
const VELOCIDADE_CURVA_M_S = 10;

function depoisDeVirar(t, amplitude) {
    if (t < INICIO_CURVA_S) return reta(t);
    const distancia = (t - INICIO_CURVA_S) * VELOCIDADE_CURVA_M_S;
    const angulo = Math.min(amplitude, distancia / RAIO_CURVA_M);
    const restante = Math.max(0, distancia - amplitude * RAIO_CURVA_M);
    const x = 80 + RAIO_CURVA_M * Math.sin(angulo) + restante * Math.cos(angulo);
    const y = RAIO_CURVA_M * (1 - Math.cos(angulo)) + restante * Math.sin(angulo);
    return movimento(x, y, VELOCIDADE_CURVA_M_S * Math.cos(angulo), VELOCIDADE_CURVA_M_S * Math.sin(angulo));
}

const curva90 = t => depoisDeVirar(t, Math.PI / 2);
const arcoPlanejado = Array.from({ length: 10 }, (_, i) => {
    const { x, y } = curva90(INICIO_CURVA_S + i * Math.PI / 18 * RAIO_CURVA_M / VELOCIDADE_CURVA_M_S);
    return [x, y];
});
function percorrerTrechos(pontos, velocidade) {
    return t => {
        let restante = t * velocidade;
        for (let i = 1; i < pontos.length; i++) {
            const [x, y] = pontos[i - 1], [fimX, fimY] = pontos[i];
            const tamanho = Math.hypot(fimX - x, fimY - y);
            if (restante <= tamanho || i === pontos.length - 1) {
                const f = Math.min(1, restante / tamanho);
                return movimento(x + (fimX - x) * f, y + (fimY - y) * f,
                    (fimX - x) * velocidade / tamanho, (fimY - y) * velocidade / tamanho);
            }
            restante -= tamanho;
        }
    };
}

const VIA_CRUZADA = [[0, 0], [60, 0], [120, 0], [120, 40], [60, 40], [60, 0], [60, -150]];
const PERFIS = {
    reta: { nome: 'Reta a 10 m/s', duracao: 26, sigma: 3, trajeto: t => reta(t) },
    curva: {
        nome: 'Curva de 90° prevista', duracao: 28, sigma: 3.5, trajeto: curva90,
        rota: [...arcoPlanejado, [80 + RAIO_CURVA_M, 500]],
    },
    paralela: {
        nome: 'Rua paralela a 20 m', duracao: 33, sigma: 3.5, evento: 8,
        trajeto(t) {
            if (t < 8) return reta(t);
            const transicao = Math.min(t - 8, 4), vx = Math.sqrt(75);
            return movimento(80 + vx * transicao + 10 * Math.max(0, t - 12), 5 * transicao, t < 12 ? vx : 10, t < 12 ? 5 : 0);
        },
    },
    perpendicular: { nome: 'Rua perpendicular', duracao: 32, sigma: 4, evento: INICIO_CURVA_S, trajeto: curva90 },
    retorno: {
        nome: 'Retorno em U', duracao: 32, sigma: 3.5, evento: INICIO_CURVA_S,
        trajeto: t => depoisDeVirar(t, Math.PI),
    },
    semaforo: {
        nome: 'Semáforo parado por 30 s', duracao: 46, sigma: 4, parada: [8, 38],
        trajeto(t) {
            if (t < 8) return reta(t);
            if (t < 38) return movimento(80, 0, 0, 0);
            return movimento(80 + (t - 38) * 10, 0, 10, 0);
        },
    },
    tunel: { nome: 'Túnel sem sinal por 8 s', duracao: 29, sigma: 4, tunel: [8, 16], trajeto: t => reta(t) },
    salto: { nome: 'Salto falso de 80 m', duracao: 27, sigma: 3, salto: 10, trajeto: t => reta(t) },
    alta: { nome: 'Velocidade de 25 m/s', duracao: 29, sigma: 4.5, trajeto: t => reta(t, 25), rota: [[1_100, 0]] },
    impreciso: { nome: 'Precisão de 60 a 100 m', duracao: 30, sigma: 6, impreciso: 8, trajeto: t => reta(t) },
};

// Perfis adicionais da experiência, separados da matriz já validada.
const ADICIONAIS = {
    cruzamento: { nome: 'Trajeto que reencontra o mesmo cruzamento', duracao: 32, sigma: 3.5,
        trajeto: percorrerTrechos(VIA_CRUZADA, 10), rota: VIA_CRUZADA.slice(1) },
    'retorno-rota': { nome: 'Desvio de 20 m com retorno à rua original', duracao: 32, sigma: 3.5,
        evento: 8, fimEvento: 18,
        trajeto: percorrerTrechos([[0, 0], [80, 0], [110, 20], [140, 20], [165, 0], [600, 0]], 10) },
    lento: { nome: 'Trânsito lento a 2 m/s', duracao: 30, sigma: 3.5, trajeto: t => reta(t, 2) },
    'oscilacao-precisao': PERFIS.reta,
    reconexao: PERFIS.reta,
    'fora-de-ordem': PERFIS.reta,
    'rumo-brusco': PERFIS.reta,
};

function gerarTrilha(id, { semente = 19, perda = 0.06, sigma, atraso = [45, 254] } = {}) {
    const perfil = PERFIS[id] ?? ADICIONAIS[id];
    if (!perfil) throw new RangeError('Cenário de GPS desconhecido.');
    const random = aleatorio(semente);
    const desvioPadrao = sigma ?? perfil.sigma;
    const amostras = [];
    const perdaProgramada = perfil.tunel?.map(t => t * 1000);
    let ruidoX = 0, ruidoY = 0, amostrasPerdidas = 0, saltoEm = null;
    for (let observadoEm = 0; observadoEm <= perfil.duracao * 1000; observadoEm += INTERVALO_FIX_MS) {
        const t = observadoEm / 1000;
        const verdade = perfil.trajeto(t);
        const primeiroSalto = perfil.salto !== undefined && saltoEm === null && t >= perfil.salto;
        const semSinal = perdaProgramada && perdaProgramada[0] <= observadoEm && observadoEm < perdaProgramada[1];
        if (semSinal || (observadoEm > 0 && !primeiroSalto && random() < perda)) {
            amostrasPerdidas++;
            continue;
        }
        // Ruído parcialmente correlacionado e uma deriva lenta extra enquanto o veículo está parado.
        ruidoX = 0.35 * ruidoX + Math.sqrt(1 - 0.35 ** 2) * desvioPadrao * normal(random);
        ruidoY = 0.35 * ruidoY + Math.sqrt(1 - 0.35 ** 2) * desvioPadrao * normal(random);
        const parado = verdade.velocidade < 1;
        const deriva = parado ? 3 * (desvioPadrao / perfil.sigma) * Math.sin((t - perfil.parada[0]) / 9) : 0;
        const ruim = perfil.impreciso !== undefined && t >= perfil.impreciso;
        const recebidoEm = observadoEm + atraso[0] + Math.floor((atraso[1] - atraso[0] + 1) * random());
        if (primeiroSalto) saltoEm = recebidoEm;
        amostras.push({
            observadoEm, recebidoEm, salto: primeiroSalto,
            coordenada: ponto(verdade.x + ruidoX + deriva, verdade.y + ruidoY + (primeiroSalto ? 80 : 0)),
            precisao: ruim ? 60 + 40 * random() : desvioPadrao === 0 ? 7 : 7 + Math.abs(normal(random)) * 2,
            velocidade: desvioPadrao === 0 ? verdade.velocidade
                : parado ? random() * 0.75 : Math.max(0, verdade.velocidade + normal(random) * 0.4),
            rumo: desvioPadrao === 0 ? verdade.rumo
                : parado ? random() * 360 : (verdade.rumo + 360 + 3 * normal(random)) % 360,
        });
    }
    return {
        id, nome: perfil.nome, semente, sigma: desvioPadrao, amostras, amostrasPerdidas, saltoEm, perdaProgramada,
        duracaoMs: perfil.duracao * 1000, eventoMs: perfil.evento == null ? null : perfil.evento * 1000,
        fimEventoMs: perfil.fimEvento == null ? null : perfil.fimEvento * 1000,
        parada: perfil.parada?.map(t => t * 1000),
        rota: (perfil.rota ?? [[600, 0]]).map(([x, y]) => ponto(x, y)),
        fisicaEm: ms => perfil.trajeto(ms / 1000),
    };
}

const CENARIOS_DEGRADADOS = Object.freeze([
    'reta', 'curva', 'paralela', 'cruzamento', 'perpendicular', 'retorno', 'retorno-rota', 'semaforo',
    'lento', 'salto', 'oscilacao-precisao', 'tunel', 'reconexao', 'fora-de-ordem', 'rumo-brusco',
]);

function degradarTrilha(id, precisao, semente) {
    if (!CENARIOS_DEGRADADOS.includes(id) || !Number.isFinite(precisao) || precisao <= 0)
        throw new RangeError('Cenário ou precisão inválida.');
    const trilha = gerarTrilha(id, { semente });
    const janelaMs = [8000, 24000];
    const rede = id === 'reconexao'
        ? [{ tempo: 7800, online: false }, { tempo: 15800, online: true }] : [];
    const combinada = id === 'oscilacao-precisao' || id === 'reconexao';
    const amostras = trilha.amostras.map((amostra, i) => {
        const dentro = amostra.observadoEm >= janelaMs[0] && amostra.observadoEm < janelaMs[1];
        if (!dentro) return amostra;
        const injetarAtraso = id === 'fora-de-ordem' && i % 5 === 2;
        const inverterRumo = id === 'rumo-brusco' && amostra.observadoEm >= 11000 && amostra.observadoEm < 13000;
        return {
            ...amostra,
            precisao: combinada && i % 2 === 0 ? 35 : precisao,
            recebidoEm: amostra.recebidoEm + (injetarAtraso ? 1513 : 0),
            rumo: inverterRumo ? (amostra.rumo + 180) % 360 : amostra.rumo,
        };
    }).sort((a, b) => a.recebidoEm - b.recebidoEm || a.observadoEm - b.observadoEm);
    return { ...trilha, amostras, janelaMs, rede };
}

module.exports = { cenariosGps: Object.keys(PERFIS), gerarTrilha, metros, ponto, INTERVALO_FIX_MS,
    CENARIOS_DEGRADADOS, degradarTrilha };
