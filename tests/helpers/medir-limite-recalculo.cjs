const { gerarTrilha, metros } = require('./trilhas-gps.cjs');
const { estatistica, graus, SEMENTES } = require('./medir-trilhas-gps.cjs');

function confirmar(trilha, leituraIdeal) {
    // A geometria inicial da bancada é reta nesses três cenários.
    const origem = leituraIdeal ? { x: 0, y: 0 } : metros(trilha.amostras[0].coordenada);
    const destino = metros(trilha.rota.at(-1));
    const dx = destino.x - origem.x;
    const dy = destino.y - origem.y;
    const comprimento = Math.hypot(dx, dy);
    const rumoRota = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
    const desvios = [];
    let fixesDeRumo = 0;

    for (const fix of trilha.amostras) {
        if (fix.precisao > 55) continue;
        const posicao = leituraIdeal ? trilha.fisicaEm(fix.observadoEm) : metros(fix.coordenada);
        const rumo = leituraIdeal ? posicao.rumo : fix.rumo;
        const velocidade = leituraIdeal ? posicao.velocidade : fix.velocidade;
        const precisao = leituraIdeal ? 7 : fix.precisao;
        const distancia = Math.abs(dx * (posicao.y - origem.y) - dy * (posicao.x - origem.x)) / comprimento;

        desvios.push(distancia);
        if (desvios.length > 3) desvios.shift();
        const lateral = desvios.length === 3 && desvios.reduce((a, b) => a + b, 0) / 3 > Math.max(12, 1.2 * precisao);
        fixesDeRumo = velocidade > 3 && graus(rumo, rumoRota) > 60 ? fixesDeRumo + 1 : 0;
        const tempo = leituraIdeal ? fix.observadoEm : fix.recebidoEm;
        if (tempo >= trilha.eventoMs && (lateral || fixesDeRumo >= 2)) return tempo - trilha.eventoMs;
    }
    return null;
}

for (const [cenario, metaMs] of [['paralela', 6000], ['perpendicular', 3000], ['retorno', 3000]]) {
    const trilhas = SEMENTES.map(semente => gerarTrilha(cenario, { semente }));
    // O controle ideal mantém os fixes perdidos de cada semente e zera ruído e latência dos demais.
    for (const [perfil, ideal] of [['bancada', false], ['ideal', true]]) {
        const tempos = trilhas.map(trilha => confirmar(trilha, ideal));
        const atrasos = SEMENTES.filter((_, indice) => tempos[indice] === null || tempos[indice] > metaMs);
        console.log(JSON.stringify({ cenario, perfil, metaMs, ...estatistica(tempos), observacoes: tempos.length, atrasos }));
    }
}
