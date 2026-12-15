const assert = require('node:assert/strict');
const { test } = require('node:test');
const { medirTrilha, SEMENTES, estatistica } = require('./helpers/medir-trilhas-gps.cjs');
const { gerarTrilha, ponto } = require('./helpers/trilhas-gps.cjs');
const { flush, harness, nodes } = require('./helpers/mapa.cjs');
const { load, ponto: registro } = require('./helpers/roteiro.cjs');

const geometria = load('src/services/geometriaNavegacao.ts');
const { criarMotorNavegacao } = load('src/services/motorNavegacao.ts', { './geometriaNavegacao': geometria });
const leitura = (x, timestamp, accuracy = 4) => ({ timestamp, coords: { ...ponto(x, 0), accuracy, speed: 10, heading: 90 } });

test('fix além de 45 m/s vezes o intervalo mais três precisões exige confirmação coerente', () => {
    const motor = criarMotorNavegacao();
    const processar = (x, t) => motor.processar(leitura(x, t), t, null);
    assert.equal(processar(0, 100000).amostra.instante, 100000);
    assert.equal(processar(44, 100650), 'salto');
    assert.equal(processar(82, 101300).amostra.instante, 101300);
});

test('um segundo salto incoerente é rejeitado e não desloca a referência confiável', () => {
    const motor = criarMotorNavegacao();
    const processar = (x, t) => motor.processar(leitura(x, t), t, null);
    processar(0, 100000);
    assert.equal(processar(95, 100650), 'salto');
    assert.equal(processar(148, 101300), 'salto');
    const voltou = processar(20, 101950);
    assert.equal(voltou.intervaloMs, 1950);
    assert.equal(voltou.amostra.instante, 101950);
});

test('precisão acima de 65 m não publica o fix ao mapa nem ao servidor', async () => {
    const a = ponto(0, 0), b = ponto(600, 0);
    const h = harness({ primeiraAmostra: false, gpsApiStatus: 200, dados: [
        registro('ORIGEM', 'Origem sintética', a.latitude, a.longitude),
        registro('DESTINO', 'Destino sintético', b.latitude, b.longitude),
    ] });
    const posicao = () => {
        const fonte = nodes(h.render()).find(n => n.props.id === 'navegacaoVisualSource');
        return Array.from(fonte.props.shape.features.find(f => f.geometry.type === 'Point')?.geometry.coordinates ?? []);
    };
    try {
        h.render(); await flush(); h.render();
        h.tick(a, { speed: 0, accuracy: 4, advance: 0 });
        await flush();
        const antes = posicao(), envios = h.gps().enviosGps.length;
        assert.equal(antes.length, 2);
        h.advance(5500);
        h.tick(ponto(48, 0), { speed: 10, accuracy: 66, heading: 90, advance: 0 });
        await flush();
        for (let i = 0; i < 50; i++) h.frame(33);
        assert.deepEqual(posicao(), antes, 'O fix de baixa precisão não deve mover o marcador.');
        assert.equal(h.gps().enviosGps.length, envios, 'O fix de baixa precisão não deve ser enviado.');
    } finally {
        h.unmount();
    }
});

for (const [cenario, campo, teto] of [
    ['salto', r => r.maxErroSalto, 5],
    ['tunel', r => r.saltoNaRetomadaM, 12],
    ['impreciso', r => r.maiorSalto.real, 15],
]) {
    test(`${cenario}: limite visual p95 em 30 sementes`, async () => {
        const resultados = [];
        for (const semente of SEMENTES) resultados.push(await medirTrilha(gerarTrilha(cenario, { semente })));
        const resumo = estatistica(resultados.map(campo));
        assert.equal(resumo.n, 30);
        assert.ok(resumo.p95 <= teto, `Medido: ${resumo.p95} m. Limite: ${teto} m.`);
        if (cenario === 'salto') {
            assert.deepEqual(resultados.filter(r => !r.rejeitouSalto).map(r => r.semente), [],
                'O fix plantado deve ser rejeitado nas 30 sementes.');
        }
    });
}
