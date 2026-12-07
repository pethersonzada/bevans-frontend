const assert = require('node:assert/strict');
const { test } = require('node:test');
const { harness, flush, nodes } = require('./helpers/mapa.cjs');
const { ponto, metros } = require('./helpers/trilhas-gps.cjs');
const { ponto: pontoRoteiro } = require('./helpers/roteiro.cjs');

async function mapa(t, opcoes = {}) {
    const origem = ponto(0, 0), destino = ponto(600, 0);
    const h = harness({ primeiraAmostra: false, gpsApiStatus: 200, statusCampos: { modalidade: 'PRIVADA' },
        dados: [pontoRoteiro('ORIGEM', 'Origem sintética', origem.latitude, origem.longitude),
            pontoRoteiro('DESTINO', 'Destino sintético', destino.latitude, destino.longitude)], ...opcoes });
    t.after(() => h.unmount());
    h.render(); await flush(); h.render();
    return h;
}

function features(h) {
    return nodes(h.render()).find(n => n.props.id === 'navegacaoVisualSource').props.shape.features;
}

function marcador(h) {
    return features(h).find(f => f.geometry.type === 'Point');
}

function xy(feature) {
    const [longitude, latitude] = feature.geometry.coordinates;
    return metros({ longitude, latitude });
}

async function fix(h, x, y, opcoes = {}) {
    h.tick(ponto(x, y), { accuracy: 5, speed: 10, heading: 90, advance: 650, ...opcoes });
    await flush();
    h.frame(0);
}

function quadros(h, ms) {
    for (let t = 0; t < ms; t += 20) { h.advance(Math.min(20, ms - t)); h.frame(0); }
}

test('a faixa visual é maior que 65 m e inclui exatamente 100 m', async t => {
    for (const [accuracy, estimada] of [[65, false], [65.01, true], [100, true], [100.01, false]]) {
        await t.test(String(accuracy), async caso => {
            const h = await mapa(caso);
            await fix(h, 0, 0);
            await fix(h, 6, 0);
            await fix(h, 13, 3, { accuracy });
            await fix(h, 19, 3, { accuracy });
            quadros(h, 600);
            assert.equal(marcador(h).properties.estimada === true, estimada);
            assert.equal(h.gps().enviosGps.length, 1);
            assert.equal(h.direcoes.length, 1);
        });
    }
});

test('a estimativa avança o marcador na rota mantendo câmera, linha e envio na referência operacional', async t => {
    const h = await mapa(t);
    await fix(h, 0, 0);
    await fix(h, 6, 0);
    await fix(h, 13, 4, { accuracy: 80 });
    await fix(h, 19, 4, { accuracy: 80 });
    quadros(h, 600);
    const inicio = xy(marcador(h));
    const linha = features(h).filter(f => f.geometry.type === 'LineString');
    const camera = h.cameras.at(-1).centerCoordinate;
    for (const x of [26, 32, 39, 45, 52, 58, 65, 71]) await fix(h, x, 4, { accuracy: 80 });
    quadros(h, 600);
    const marca = marcador(h), posicao = xy(marca);
    assert.equal(marca.properties.estimada, true);
    assert.ok(posicao.x - inicio.x > 40);
    assert.ok(Math.abs(posicao.y) < 0.1, `O marcador deve ficar no trecho compatível, y=${posicao.y}`);
    assert.deepEqual(h.cameras.at(-1).centerCoordinate, camera);
    assert.deepEqual(features(h).filter(f => f.geometry.type === 'LineString'), linha);
    assert.equal(h.direcoes.length, 1);
    assert.equal(h.gps().enviosGps.length, 1);
    assert.deepEqual(h.gps().mutacoesOperacionais, []);
});

test('o primeiro callback após reconectar preserva a fronteira de idade e de precisão', async t => {
    for (const [idade, accuracy, publica] of [[4999, 35, true], [5000, 35, false], [4999, 35.01, false]]) {
        await t.test(`${idade} ms, ${accuracy} m`, async caso => {
            const h = await mapa(caso);
            await fix(h, 0, 0);
            h.setOnline(false);
            h.advance(6000);
            const observado = h.tempo() - idade;
            h.setOnline(true);
            await flush();
            assert.equal(h.gps().enviosGps.length, 1);
            await fix(h, 5, 0, { accuracy, advance: 0, timestamp: observado });
            const envios = h.gps().enviosGps;
            assert.equal(envios.length, publica ? 2 : 1);
            if (publica) assert.equal(Date.parse(envios.at(-1).observadoEm), observado);
        });
    }
});

test('latest-wins descarta dados recebidos offline, reentregas e um salto após reconectar', async t => {
    const h = await mapa(t);
    await fix(h, 0, 0);
    h.advance(5500);
    h.setOnline(false);
    await fix(h, 6, 0);
    const antiga = h.tempo();
    await fix(h, 13, 0);
    const recente = h.tempo();
    h.setOnline(true);
    await flush();
    for (const [x, timestamp] of [[6, antiga], [13, recente]]) await fix(h, x, 0, { timestamp, advance: 0 });
    await fix(h, 1000, 0);
    assert.equal(h.gps().enviosGps.length, 1);
    await fix(h, 25, 0);
    assert.equal(h.gps().enviosGps.length, 2);
    assert.equal(h.gps().enviosGps.at(-1).longitude, ponto(25, 0).longitude);
});
