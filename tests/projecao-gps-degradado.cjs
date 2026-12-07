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

function quadros(h, ms, observar) {
    for (let t = 0; t < ms; t += 20) {
        h.advance(Math.min(20, ms - t));
        h.frame(0);
        observar?.();
    }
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
    // A previsão da última leitura válida também avança a linha de navegação.
    // Congele essa referência antes de medir o deslocamento exclusivo do marcador.
    for (const x of [13, 19, 26, 32, 39, 45, 52, 58, 65, 71, 78, 84, 91, 97, 104, 110, 117]) {
        quadros(h, 650);
        await fix(h, x, 4, { accuracy: 80, advance: 0 });
    }
    const inicio = xy(marcador(h));
    const linha = features(h).filter(f => f.geometry.type === 'LineString');
    const camera = h.cameras.at(-1).centerCoordinate;
    for (const x of [123, 130, 136, 143, 149, 156, 162, 169]) {
        quadros(h, 650);
        await fix(h, x, 4, { accuracy: 80, advance: 0 });
    }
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

test('um fix isolado, antigo, repetido ou com salto não altera a estimativa', async t => {
    const h = await mapa(t);
    await fix(h, 0, 0);
    await fix(h, 6, 0);
    await fix(h, 13, 3, { accuracy: 80 });
    assert.notEqual(marcador(h).properties.estimada, true);

    await fix(h, 250, 0, { accuracy: 80 });
    assert.notEqual(marcador(h).properties.estimada, true);
    await fix(h, 26, 3, { accuracy: 80 });
    const ultimo = h.tempo();
    quadros(h, 1200);
    const antes = marcador(h);
    assert.equal(antes.properties.estimada, true);
    await fix(h, 40, 3, { accuracy: 80, timestamp: ultimo });
    await fix(h, 45, 3, { accuracy: 80, timestamp: h.tempo() - 5100 });
    quadros(h, 900);
    assert.deepEqual(marcador(h).geometry, antes.geometry);
    assert.equal(h.gps().enviosGps.length, 1);
});

test('a precisão recuperada retoma o marcador sem salto e sem publicar a estimativa', async t => {
    const h = await mapa(t);
    await fix(h, 0, 0);
    await fix(h, 6, 0);
    for (const x of [13, 19, 26, 32, 39, 45, 52, 58, 65, 71]) {
        quadros(h, 650); await fix(h, x, 2, { accuracy: 80, advance: 0 });
    }
    assert.equal(marcador(h).properties.estimada, true);
    const antes = xy(marcador(h));
    let anterior = antes;
    const observar = () => {
        const atual = xy(marcador(h));
        assert.ok(Math.hypot(atual.x - anterior.x, atual.y - anterior.y) <= 1.6, 'A retomada saltou entre quadros');
        anterior = atual;
    };
    await fix(h, 78, 0);
    observar();
    for (let i = 0; i < 8; i++) {
        quadros(h, 650, observar);
        await fix(h, 84 + 6 * i, 0, { advance: 0 });
        observar();
    }
    quadros(h, 600, observar);
    assert.notEqual(marcador(h).properties.estimada, true);
    assert.ok(xy(marcador(h)).x > antes.x);
    assert.equal(h.gps().enviosGps[1].longitude, ponto(78, 0).longitude);
    assert.equal(h.direcoes.length, 1);
});

test('a estimativa vence sem novas leituras e é descartada ao perder o foco', async t => {
    const h = await mapa(t);
    await fix(h, 0, 0);
    await fix(h, 6, 0);
    await fix(h, 13, 3, { accuracy: 80 });
    await fix(h, 19, 3, { accuracy: 80 });
    quadros(h, 5000);
    const vencido = marcador(h);
    const textos = nodes(h.render()).flatMap(n => n.type === 'Text' ? [n.props.children] : []);
    assert.ok(textos.some(t => String(t).includes('última posição estimada')));
    quadros(h, 1000);
    assert.deepEqual(marcador(h).geometry, vencido.geometry);
    h.blur();
    assert.notEqual(marcador(h).properties.estimada, true);
    h.focus();
    await fix(h, 26, 0, { accuracy: 80 });
    await fix(h, 33, 0, { accuracy: 80 });
    quadros(h, 600);
    assert.notEqual(marcador(h).properties.estimada, true);
});

test('a estimativa no sentido oposto não encaixa no caminho original', async t => {
    const h = await mapa(t);
    await fix(h, 20, 0);
    await fix(h, 27, 0);
    await fix(h, 23, 8, { accuracy: 80, heading: 270 });
    await fix(h, 17, 8, { accuracy: 80, heading: 270 });
    quadros(h, 750);
    const antes = marcador(h);
    assert.equal(antes.properties.estimada, true);
    assert.ok(xy(antes).y > 7, 'Rumo oposto deve preservar o afastamento do caminho original');
    await fix(h, 12, 15, { accuracy: 100.01, heading: 270 });
    quadros(h, 650);
    assert.deepEqual(marcador(h).geometry, antes.geometry);
    assert.equal(h.gps().enviosGps.length, 1);
    assert.equal(h.direcoes.length, 1);
});

test('o marcador degradado exige âncora válida e respeita a visibilidade do app', async t => {
    const h = await mapa(t);
    await fix(h, 0, 0, { accuracy: 80 });
    await fix(h, 6, 0, { accuracy: 80 });
    assert.equal(h.direcoes.length, 0);
    assert.equal(h.gps().enviosGps.length, 0);
    assert.notEqual(marcador(h)?.properties.estimada, true);
    await fix(h, 13, 0);
    await fix(h, 20, 0, { accuracy: 80 });
    await fix(h, 26, 0, { accuracy: 80 });
    quadros(h, 600);
    assert.equal(marcador(h).properties.estimada, true);
    h.appState('background');
    quadros(h, 100);
    assert.notEqual(marcador(h).properties.estimada, true);
    assert.equal(h.gps().enviosGps.length, 1);
});
