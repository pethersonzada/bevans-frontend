const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, ponto: pontoRoteiro } = require('./helpers/roteiro.cjs');
const { flush, harness } = require('./helpers/mapa.cjs');
const { medirTrilha } = require('./helpers/medir-trilhas-gps.cjs');
const { gerarTrilha, ponto } = require('./helpers/trilhas-gps.cjs');

for (const [cenario, limite] of [['paralela', 6000], ['perpendicular', 3500], ['retorno', 3500]]) {
    test(`${cenario} confirma e pede rota no mesmo fix, uma vez por desvio`, async () => {
        const resultado = await medirTrilha(gerarTrilha(cenario, { semente: 19 }), 'imperfeita');
        assert.ok(Number.isFinite(resultado.confirmacaoMs) && resultado.confirmacaoMs <= limite,
            `Esperava confirmação em até ${limite} ms, obtive ${resultado.confirmacaoMs}`);
        assert.equal(resultado.pedidoMs, 0);
        assert.equal(resultado.chamadasTotal, 2);
        assert.equal(resultado.chamadasEvento, 1);
    });
}

test('uma viagem privada admite três envios em rajada e repõe uma ficha a cada 12 s', () => {
    const e = load('src/services/economiaDirecoes.ts');
    const s = e.obterSessaoDirecoes({ usuarioId: 'driver', turmaId: 7, viagemId: 42, sentido: 'IDA', privadaConfirmada: true });
    for (let i = 0; i < 3; i++) {
        assert.equal(e.iniciarConsulta(s, 100000), true, `Ficha da rajada ${i + 1}`);
        assert.equal(e.reservarEnvio(s), true);
        assert.equal(e.reservarEnvio(s), false, 'Um voo só consome uma ficha');
        assert.equal(e.iniciarConsulta(s, 100000), false, 'Mesmo com fichas a viagem mantém um único voo');
        e.finalizarConsulta(s, 100000);
    }
    assert.equal(e.iniciarConsulta(s, 111999, true, true), false);
    assert.equal(e.iniciarConsulta(s, 112000), true);
    assert.equal(e.reservarEnvio(s), true);
    e.finalizarConsulta(s);
    assert.equal(e.iniciarConsulta(s, 123999), false);
    assert.equal(e.iniciarConsulta(s, 124000), true);
});

test('LOCAL EmCurso aguarda Retry-After exato e usa nova identidade quando o fix mudou', async t => {
    const dados = [pontoRoteiro('ORIGEM', 'Origem sintética', ponto(0, 0).latitude, ponto(0, 0).longitude),
        pontoRoteiro('DESTINO', 'Destino sintético', ponto(600, 0).latitude, ponto(600, 0).longitude)];
    const pedidos = [];
    let responder;
    const h = harness({
        dados, primeiraAmostra: false, statusCampos: { modalidade: 'PRIVADA' },
        mapboxHandler: async (coords, n, _url, pedido) => {
            pedidos.push(pedido);
            if (n === 2) {
                return await new Promise(resolve => { responder = resolve; });
            }
            return Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: coords },
                legs: [{ steps: [] }] }], waypoints: coords.map(location => ({ location })) });
        },
    });
    t.after(() => h.unmount());
    h.render(); await flush(); h.render();
    h.tick(ponto(0, 0), { advance: 650, speed: 10, heading: 90 }); await flush();
    for (const x of [8, 14, 20, 26]) {
        h.tick(ponto(x, 24), { advance: 650, speed: 10, heading: 90 }); await flush();
    }
    assert.equal(pedidos.length, 2, 'Recálculo disparado com ficha disponível');
    assert.ok(responder);
    h.advance(650); h.tick(ponto(32, 24), { advance: 0, speed: 10, heading: 90 }); await flush();
    assert.equal(pedidos.length, 2, 'Vários fixes com resposta pendente não abrem outro voo');
    responder(Response.json({ estado: 'LOCAL', codigo: 'EmCurso', revisao: 0 },
        { headers: { 'Retry-After': '2' } }));
    await flush();
    h.advance(1300);
    h.tick(ponto(45, 24), { advance: 0, speed: 10, heading: 90 }); await flush();
    h.advance(699); await flush();
    assert.equal(pedidos.length, 2);
    h.advance(1); await flush();
    assert.equal(pedidos.length, 3, 'A posição estava fresca no vencimento do Retry-After');
    assert.notEqual(pedidos[2].requestId, pedidos[1].requestId, 'Fix alterado não pode reutilizar a identidade anterior');
    assert.notEqual(pedidos[1].requestId, pedidos[0].requestId);
    assert.ok(Date.parse(pedidos[2].origem.observadoEm) > Date.parse(pedidos[1].origem.observadoEm));
    assert.notDeepEqual(pedidos[2].origem, pedidos[1].origem);
});

test('dois rumos opostos confirmam retorno mesmo com desvio lateral zero', async t => {
    const inicio = ponto(0, 0), fim = ponto(600, 0);
    const h = harness({ primeiraAmostra: false, statusCampos: { modalidade: 'PRIVADA' },
        dados: [pontoRoteiro('ORIGEM', 'Origem sintética', inicio.latitude, inicio.longitude),
            pontoRoteiro('DESTINO', 'Destino sintético', fim.latitude, fim.longitude)] });
    t.after(() => h.unmount());
    h.render(); await flush(); h.render();
    for (const x of [0, 7, 14, 21, 28]) {
        h.tick(ponto(x, 0), { advance: 650, speed: 10, heading: 90 }); await flush();
    }
    h.tick(ponto(21, 0), { advance: 650, speed: 10, heading: 270 }); await flush();
    assert.equal(h.direcoes.length, 1);
    h.tick(ponto(14, 0), { advance: 650, speed: 10, heading: 270 }); await flush();
    assert.equal(h.direcoes.length, 2);
    assert.ok(h.gps().diagnosticosGps.some(d => d[0] === 'desvio' && d[2] === 'contramao'));
});

test('ruído no começo da rota e na saída do semáforo não gastam fichas', async () => {
    for (const [id, semente] of [['alta', 13], ['tunel', 13], ['semaforo', 2]]) {
        const resultado = await medirTrilha(gerarTrilha(id, { semente }));
        assert.equal(resultado.chamadasTotal, 1, `Consulta extra em ${id} com semente ${semente}`);
    }
});

test('429 bloqueia a viagem até Retry-After mesmo após reconectar', async t => {
    const pedidos = [];
    const h = harness({
        primeiraAmostra: false, statusCampos: { modalidade: 'PRIVADA' },
        mapboxHandler: (_coords, n, _url, pedido) => {
            pedidos.push(pedido);
            return new Response(null, { status: 429, headers: { 'Retry-After': '20' } });
        },
    });
    t.after(() => h.unmount());
    h.render(); await flush(); h.render();
    h.tick(ponto(0, 0), { advance: 650, speed: 10, heading: 90 }); await flush();
    assert.equal(pedidos.length, 1);
    h.setOnline(false); h.setOnline(true); await flush();
    h.advance(19999);
    h.tick(ponto(200, 0), { advance: 0, speed: 10, heading: 90 }); await flush();
    assert.equal(pedidos.length, 1);
    h.advance(1); await flush();
    assert.equal(pedidos.length, 2);
    assert.notEqual(pedidos[1].requestId, pedidos[0].requestId, 'Reconexão com novo fix não reutiliza UUID');
    assert.ok(Date.parse(pedidos[1].origem.observadoEm) > Date.parse(pedidos[0].origem.observadoEm));
    assert.notDeepEqual(pedidos[1].origem, pedidos[0].origem);
});

test('EmCurso com payload ainda fresco e idêntico conserva UUID sem antecipar Retry-After', async t => {
    const pedidos = [];
    const h = harness({
        primeiraAmostra: false, statusCampos: { modalidade: 'PRIVADA' },
        dados: [pontoRoteiro('ORIGEM', 'Origem sintética', ponto(0,0).latitude, ponto(0,0).longitude),
            pontoRoteiro('DESTINO', 'Destino sintético', ponto(600,0).latitude, ponto(600,0).longitude)],
        mapboxHandler: (coords,n,_url,pedido) => {
            pedidos.push(pedido);
            if(n===1)return Response.json({estado:'LOCAL',codigo:'EmCurso',revisao:0},
                {headers:{'Retry-After':'2'}});
            return Response.json({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:coords},
                legs:[{steps:[]}]}],waypoints:coords.map(location=>({location}))});
        },
    });
    t.after(()=>h.unmount());
    h.render();await flush();h.render();
    h.tick(ponto(0,0),{advance:650,speed:0});await flush();
    assert.equal(pedidos.length,1);
    h.advance(1999);await flush();
    assert.equal(pedidos.length,1);
    h.advance(1);await flush();
    assert.equal(pedidos.length,2);
    assert.deepEqual(pedidos[1],pedidos[0],'mesmo payload ainda válido preserva a idempotência');
});
