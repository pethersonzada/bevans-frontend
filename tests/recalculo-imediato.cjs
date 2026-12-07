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

test('LOCAL EmCurso aguarda o Retry-After exato e repete com o mesmo requestId', async t => {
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
    assert.equal(pedidos[2].requestId, pedidos[1].requestId);
    assert.notEqual(pedidos[1].requestId, pedidos[0].requestId);
});
