const assert = require('node:assert/strict');
const { test } = require('node:test');
const { medirTrilha, SEMENTES, estatistica } = require('./helpers/medir-trilhas-gps.cjs');
const { gerarTrilha, metros, ponto } = require('./helpers/trilhas-gps.cjs');
const { flush, harness, nodes } = require('./helpers/mapa.cjs');
const { ponto: pontoRoteiro } = require('./helpers/roteiro.cjs');

function medirSemente(cenario, semente) {
    let medicao;
    return () => {
        medicao ??= medirTrilha(gerarTrilha(cenario, { semente }));
        return medicao;
    };
}

const reta = medirSemente('reta', 8);
const tunel = medirSemente('tunel', 37);

function noMaximo(valor, limite, unidade) {
    assert.ok(Number.isFinite(valor) && valor <= limite, `Medido: ${valor} ${unidade}. Limite: ${limite} ${unidade}.`);
}

test('reta com fix perdido e retomada atrasada desloca no máximo 3 m por quadro', async () => {
    noMaximo((await reta()).maiorSalto.real, 3, 'm');
});

test('reta em movimento congela no máximo 150 ms com fixes chegando', async () => {
    noMaximo((await reta()).congelamentoNormalMs, 150, 'ms');
});

test('reta registra no máximo um quadro parado por fix durante recepção normal', async () => {
    noMaximo((await reta()).buracosNormaisPorFix, 1, 'quadros por fix');
});

test('reta excede o avanço físico em no máximo 1 m por quadro', async () => {
    noMaximo((await reta()).maiorExcesso, 1, 'm');
});

test('túnel com perda de sinal e retomada desloca no máximo 3 m por quadro', async () => {
    noMaximo((await tunel()).maiorSalto.real, 3, 'm');
});

test('retomada do túnel não produz salto maior que 12 m no primeiro segundo', async () => {
    noMaximo((await tunel()).saltoNaRetomadaM, 12, 'm');
});

test('posição continua avançando após o aviso de GPS sem sinal no túnel', async () => {
    const avanco = (await tunel()).avancoComAvisoTunelM;
    assert.ok(Number.isFinite(avanco) && avanco > 1, `Avanço durante o aviso: ${avanco} m. Esperado: acima de 1 m.`);
});

const porCenario = new Map();
async function medirTrinta(cenario) {
    if (!porCenario.has(cenario)) {
        const resultados = [];
        for (const semente of SEMENTES) resultados.push(await medirTrilha(gerarTrilha(cenario, { semente })));
        porCenario.set(cenario, resultados);
    }
    return porCenario.get(cenario);
}

function noMaximoP95(resultados, campo, limite, unidade) {
    const s = estatistica(resultados.map(campo));
    assert.equal(s.n, 30, 'A meta exige 30 resultados válidos.');
    noMaximo(s.p95, limite, unidade);
}

for (const cenario of ['reta', 'tunel']) {
    for (const [nome, campo, limite, unidade] of [
        ['salto', r => r.maiorSalto.real, 3, 'm'],
        ['congelamento com fixes chegando', r => r.congelamentoNormalMs, 150, 'ms'],
        ['quadros parados por fix', r => r.buracosNormaisPorFix, 1, 'quadros por fix'],
        ['excesso por quadro', r => r.maiorExcesso, 1, 'm'],
        ...(cenario === 'tunel' ? [['salto na retomada', r => r.saltoNaRetomadaM, 12, 'm']] : []),
    ]) {
        test(`${cenario}: p95 de ${nome} em 30 sementes`, async () => {
            noMaximoP95(await medirTrinta(cenario), campo, limite, unidade);
        });
    }
}

for (const [cenario, limite] of [['reta', 8], ['alta', 12], ['curva', 15], ['retorno', 15]]) {
    test(`${cenario}: p95 do erro de posição visual em 30 sementes`, async () => {
        noMaximoP95(await medirTrinta(cenario), r => r.erroPosicaoM, limite, 'm');
    });
}

test('semáforo limita deriva e velocidade após o primeiro fix de parada', async () => {
    const r = await medirTrilha(gerarTrilha('semaforo'));
    noMaximo(r.movimentoParado?.derivaM, 4, 'm');
    noMaximo(r.movimentoParado?.maiorVelocidade, 2, 'm/s');
});

test('túnel prolongado limita a seis segundos de distância e para em até dez segundos', async () => {
    const trilha = gerarTrilha('tunel', { semente: 37, perda: 0 });
    trilha.amostras = trilha.amostras.filter(a => a.observadoEm < trilha.perdaProgramada[0]);
    trilha.perdaProgramada[1] = trilha.duracaoMs;
    const r = (await medirTrilha(trilha)).extrapolacao;
    assert.ok(r?.velocidadeUltimoFix > 0, 'A última leitura precisa registrar movimento.');
    noMaximo(r.imovelAposMs, 10_000, 'ms');
    noMaximo(r.distanciaM, 6 * r.velocidadeUltimoFix, 'm');
});

test('extrapolação para no background e retoma sem salto maior que 3 m', async () => {
    const origem = ponto(0, 0), destino = ponto(600, 0);
    const h = harness({ primeiraAmostra: false, dados: [
        pontoRoteiro('ORIGEM', 'Origem sintética', origem.latitude, origem.longitude),
        pontoRoteiro('DESTINO', 'Destino sintético', destino.latitude, destino.longitude),
    ] });
    const posicao = () => {
        const fonte = nodes(h.render()).find(n => n.props.id === 'navegacaoVisualSource');
        const [longitude, latitude] = fonte.props.shape.features.find(f => f.geometry.type === 'Point').geometry.coordinates;
        return metros({ longitude, latitude });
    };
    const entregar = x => h.tick(ponto(x, 0), { speed: 10, heading: 90, advance: 0 });
    const quadro = ms => { h.advance(ms); h.frame(0); return posicao(); };
    try {
        h.render(); await flush(); h.render();
        entregar(0); await flush();
        for (let i = 0; i < 20; i++) quadro(33);
        entregar(6.6);
        for (let i = 0; i < 4; i++) quadro(33);
        const antes = posicao();
        h.appState('background');
        for (let restante = 5000; restante > 0;) {
            const dt = Math.min(33, restante);
            assert.deepEqual(quadro(dt), antes, 'O marcador não deve se mover em background.');
            restante -= dt;
        }
        h.appState('active'); await flush();
        entregar(58);
        let anterior = antes;
        for (let i = 0; i < 30; i++) {
            const atual = quadro(33);
            noMaximo(Math.hypot(atual.x - anterior.x, atual.y - anterior.y), 3, 'm');
            anterior = atual;
        }
        assert.ok(anterior.x > antes.x);
    } finally {
        h.unmount();
    }
});
