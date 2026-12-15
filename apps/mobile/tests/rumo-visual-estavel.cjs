const assert = require('node:assert/strict');
const { test } = require('node:test');
const { medirTrilha, graus, SEMENTES, estatistica } = require('./helpers/medir-trilhas-gps.cjs');
const { gerarTrilha, ponto } = require('./helpers/trilhas-gps.cjs');
const { flush, harness, nodes } = require('./helpers/mapa.cjs');
const { ponto: registro } = require('./helpers/roteiro.cjs');

async function medirCenario(id) {
    const resultados = [];
    for (const semente of SEMENTES) resultados.push(await medirTrilha(gerarTrilha(id, { semente })));
    return resultados;
}

function p95NoMaximo(resultados, campo, teto) {
    const resumo = estatistica(resultados.map(r => r[campo]));
    assert.equal(resumo.n, 30);
    assert.ok(resumo.p95 <= teto, `${campo}: p95 medido de ${resumo.p95}°/s, teto de ${teto}°/s.`);
}

test('reta mantém variação de rumo de até 30°/s na janela de 300 ms em 30 sementes', async () => {
    const resultados = await medirCenario('reta');
    assert.ok(resultados.every(r => r.janelasRumo >= 700));
    p95NoMaximo(resultados, 'maxRumo', 30);
});

test('semáforo limita o rumo a 10°/s na janela de 300 ms e zera inversões abaixo de 2 m/s', async t => {
    const resultados = await medirCenario('semaforo');
    await t.test('p95 do cenário inteiro em janela de 300 ms', () => p95NoMaximo(resultados, 'maxRumo', 10));
    await t.test('p95 no intervalo parado em janela de 300 ms', () => {
        assert.ok(resultados.every(r => r.janelasRumoParado >= 800));
        p95NoMaximo(resultados, 'maxRumoParado', 10);
    });
    await t.test('nenhuma das 30 sementes inverte rumo em baixa velocidade', () => {
        assert.deepEqual(resultados.filter(r => r.inversoesLentas > 0).map(r => r.semente), []);
    });
});

test('perpendicular respeita 848°/s no p95 do diagnóstico por par de quadros', async () => {
    p95NoMaximo(await medirCenario('perpendicular'), 'maxRumoDiagnostico', 848);
});

test('van encaixada prefere o rumo da rota e conserva o último rumo ao parar', async () => {
    const a = ponto(0, 0), b = ponto(200, 0);
    const h = harness({ primeiraAmostra: false, dados: [
        registro('ORIGEM', 'Origem sintética', a.latitude, a.longitude),
        registro('DESTINO', 'Destino sintético', b.latitude, b.longitude),
    ] });
    const rumo = () => {
        const fonte = nodes(h.render()).find(n => n.props.id === 'navegacaoVisualSource');
        return fonte.props.shape.features.find(f => f.properties.tipo === 'van')?.properties.heading;
    };
    const fix = (x, speed, heading) => h.tick(ponto(x, 0), { speed, heading, advance: 0 });
    const avancar = () => { for (let i = 0; i < 20; i++) h.frame(33); };
    try {
        h.render(); await flush(); h.render();
        fix(0, 10, 104); await flush();
        for (let i = 1; i <= 6; i++) {
            avancar();
            fix(i * 6.6, 10, 104);
        }
        avancar();
        assert.ok(Number.isFinite(rumo()) && graus(rumo(), 90) <= 2, `Rumo encaixado medido em ${rumo()}°.`);
        const anterior = rumo();
        for (const heading of [220, 32, 310, 140]) {
            fix(43, 0.4, heading);
            avancar();
            assert.equal(rumo(), anterior);
        }
    } finally {
        h.unmount();
    }
});
