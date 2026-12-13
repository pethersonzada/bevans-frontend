const assert = require('node:assert/strict');
const test = require('node:test');
const { cenariosGps, gerarTrilha, metros, ponto } = require('./helpers/trilhas-gps.cjs');
const { medirTrilha, medirMovimento, medirRumo, graus, geometriaSimulada, estatistica, SEMENTES } = require('./helpers/medir-trilhas-gps.cjs');

test('trilhas de GPS são reproduzíveis e distinguem fix físico, atraso, perda e ruído', () => {
    assert.equal(cenariosGps.length, 10);
    for (const id of cenariosGps) {
        const trilha = gerarTrilha(id);
        assert.deepEqual(trilha.amostras, gerarTrilha(id).amostras, id);
        assert.notDeepEqual(trilha.amostras, gerarTrilha(id, { semente: 37 }).amostras, id);
        assert.ok(trilha.amostrasPerdidas > 0, id);
        for (const amostra of trilha.amostras) {
            const atraso = amostra.recebidoEm - amostra.observadoEm;
            assert.ok(atraso >= 45 && atraso <= 254, id);
            assert.ok(amostra.rumo >= 0 && amostra.rumo < 360, id);
        }
    }
    const tunel = gerarTrilha('tunel');
    assert.ok(tunel.amostras.every(a => a.observadoEm < 8000 || a.observadoEm >= 16_000));
    const semaforo = gerarTrilha('semaforo');
    assert.equal(semaforo.fisicaEm(8000).velocidade, 0);
    assert.equal(semaforo.fisicaEm(37_999).velocidade, 0);
    assert.equal(semaforo.fisicaEm(38_000).velocidade, 10);
    const salto = gerarTrilha('salto');
    const falsas = salto.amostras.filter(a => a.salto);
    assert.equal(falsas.length, 1);
    assert.ok(metros(falsas[0].coordenada).y > 70);
    const impreciso = gerarTrilha('impreciso').amostras.filter(a => a.observadoEm >= 8000);
    assert.ok(impreciso.length > 0 && impreciso.every(a => a.precisao >= 60 && a.precisao <= 100));
});

test('bancada mede o marcador e as consultas a partir do harness da tela', async () => {
    const reta = await medirTrilha(gerarTrilha('reta'));
    assert.ok(reta.quadros > 500 && reta.chamadasTotal > 0);
    assert.ok(Number.isFinite(reta.maiorSalto.real) && reta.maiorSalto.real > 0);
    assert.ok(Number.isFinite(reta.maxRumoReta));

    const perpendicular = await medirTrilha(gerarTrilha('perpendicular'));
    assert.notEqual(perpendicular.confirmacaoMs, null);
    assert.notEqual(perpendicular.pedidoMs, null);
    assert.ok(perpendicular.chamadasEvento >= 1);
});

const controle = { perda: 0, sigma: 0, atraso: [0, 0] };
const quadro = (tempo, x, y = 0, rumo = 90) => ({ tempo, posicao: { x, y }, rumo });
const fix = t => ({ observadoEm: t, recebidoEm: t });

function quadrosIdeais(trilha, inicio, fim) {
    return Array.from({ length: (fim - inicio) * 30 / 1000 }, (_, i) => {
        const tempo = inicio + i * 1000 / 30;
        const f = trilha.fisicaEm(tempo);
        return { tempo, posicao: metros(ponto(f.x, f.y)), rumo: f.rumo };
    });
}

test('calibração: reta sem ruído mede v × dt, rumo fixo e deriva zero com o veículo parado', () => {
    const reta = gerarTrilha('reta', controle);
    const a = reta.amostras[1];
    assert.equal(a.observadoEm, a.recebidoEm);
    assert.equal(a.velocidade, 10);
    assert.ok(Math.abs(metros(a.coordenada).x - 6.5) < 1e-7);
    const m = medirMovimento(reta, quadrosIdeais(reta, 0, 2000), reta.amostras);
    assert.ok(Math.abs(m.maiorSalto.real - 1 / 3) < 1e-7);
    assert.ok(Math.abs(m.maiorSalto.esperado - 1 / 3) < 1e-7);
    assert.equal(m.maxRumo, 0);
    assert.equal(m.congelamentoMs, 0);
    const parada = gerarTrilha('semaforo', controle);
    const p = medirMovimento(parada, quadrosIdeais(parada, 8000, 38_000));
    assert.ok(p.derivaParado < 1e-8); // Arredondamento da conversão de coordenadas para metros.
    assert.equal(p.inversoesLentas, 0);
});

test('calibração: graus mede a volta pelo norte e a taxa usa exclusivamente 300 ms', () => {
    assert.equal(graus(359, 1), 2);
    assert.equal(graus(1, 359), 2);
    const reta = gerarTrilha('reta', controle);
    const m = medirRumo(reta, [quadro(0, 0, 0, 359), quadro(290, 2.9, 0, 359), quadro(300, 3, 0, 1)]);
    assert.equal(m.maxRumo, 2 / 0.3);
    assert.equal(m.maxRumoReta, m.maxRumo);
    assert.equal(m.maxRumoDiagnostico, 200);
    const lacuna = medirRumo(reta, [quadro(0, 0), quadro(100, 1, 0, null), quadro(300, 3, 0, 180)]);
    assert.equal(lacuna.janelasRumo, 0);
});

test('calibração: o primeiro quadro de GPS fica fora da medição de salto', () => {
    const reta = gerarTrilha('reta', controle);
    const m = medirMovimento(reta, [{ tempo: 0, posicao: null, rumo: null }, quadro(33, 96), quadro(66, 0.66), quadro(100, 1)]);
    assert.equal(m.teleportes, 0);
    assert.ok(Math.abs(m.maiorSalto.real - 0.34) < 1e-7);
});

test('calibração: perda de fix ou túnel justificam alcance, mas não um salto fora da trilha', () => {
    const reta = gerarTrilha('reta', controle);
    for (const retorno of [1950, 9100]) {
        const antes = [quadro(0, 0), quadro(33, 0.33), quadro(retorno - 33, 6.5)];
        const certo = quadro(retorno, retorno / 100);
        const recebido = [fix(0), fix(650), fix(retorno)];
        const recuperado = medirMovimento(reta, [...antes, certo], recebido);
        assert.equal(recuperado.teleportes, 0);
        assert.equal(recuperado.alcances, 1);
        assert.equal(medirMovimento(reta, [...antes, certo], [fix(retorno - 650), fix(retorno)]).teleportes, 1);
        const falso = medirMovimento(reta, [...antes, quadro(retorno, retorno / 100, 80)], recebido);
        assert.equal(falso.teleportes, 1);
        assert.equal(falso.alcances, 0);
    }
});

test('calibração: normaliza o excesso por sigma e separa congelamento normal e de túnel', () => {
    const reta = { ...gerarTrilha('reta', { sigma: 3 }), perdaProgramada: [250, 400] };
    const quadros = [quadro(0, 0), quadro(100, 1), quadro(200, 1), quadro(300, 1), quadro(400, 1), quadro(500, 11)];
    const m = medirMovimento(reta, quadros, [fix(0), fix(100)]);
    assert.equal(m.maiorExcesso, 9);
    assert.equal(m.excessoSigma, 3);
    assert.equal(m.buracosNormaisPorFix, 0.5);
    assert.equal(m.buracosPerdaPorFix, 1);
    assert.equal(m.congelamentoMs, 300);
    assert.equal(m.tempoNormalParadoMs, 100);
    assert.equal(m.tempoPerdaParadoMs, 200);
});

test('as variantes preservam os fixes e waypoints e deslocam só a geometria de recálculo', () => {
    for (const id of ['paralela', 'perpendicular', 'retorno']) {
        const trilha = gerarTrilha(id);
        const pontos = [[-35.6, -8.6], [-35.595, -8.6]];
        const exata = geometriaSimulada(pontos, trilha, 2, 10_000, 'exata');
        const imperfeita = geometriaSimulada(pontos, trilha, 2, 10_000, 'imperfeita');
        assert.deepEqual(imperfeita[0], exata[0]);
        assert.deepEqual(imperfeita.at(-1), exata.at(-1));
        assert.deepEqual(geometriaSimulada(pontos, trilha, 1, 0, 'exata'), geometriaSimulada(pontos, trilha, 1, 0, 'imperfeita'));
        const [a, b] = [exata[1], imperfeita[1]].map(([longitude, latitude]) => metros({ longitude, latitude }));
        const lateral = Math.hypot(a.x - b.x, a.y - b.y);
        assert.ok(lateral >= 6 - 1e-7 && lateral <= 10 + 1e-7);
    }
});

test('estatística consolida 30 sementes distintas e mantém as três originais', () => {
    assert.equal(new Set(SEMENTES).size, 30);
    assert.ok([19, 37, 83].every(s => SEMENTES.includes(s)));
    assert.deepEqual(estatistica(Array.from({ length: 30 }, (_, i) => 30 - i)),
        { n: 30, mediana: 15.5, p95: 29, pior: 30 });
});

test('o controle da tela entrega e rastreia todos os fixes perfeitos a cada 650 ms', async () => {
    const trilha = gerarTrilha('reta', controle);
    const resultado = await medirTrilha(trilha, 'exata', { capturarTrace: true });
    assert.equal(resultado.trace?.length, 41, 'O trace precisa registrar os 41 fixes entregues à tela.');
    assert.deepEqual(resultado.motivosRejeicao, {});
    assert.equal(resultado.fixesSemDiagnostico, 0);
    for (const [i, fix] of resultado.trace.entries()) {
        assert.equal(fix.recebidoEm, i * 650);
        assert.equal(fix.observadoEm, fix.recebidoEm);
        assert.equal(fix.motivo, 'ok');
        assert.equal(fix.estado, 'aceito');
        if (i === 0) assert.ok(fix.movimentoAteProximoFixM >= 0 && fix.movimentoAteProximoFixM < 13);
        else if (i < 40) assert.ok(fix.movimentoAteProximoFixM > 0 && fix.movimentoAteProximoFixM < 13);
        else assert.equal(fix.movimentoAteProximoFixM, null);
    }
    assert.ok(resultado.trace.reduce((total, fix) => total + (fix.movimentoAteProximoFixM ?? 0), 0) >= 250);
});

test('curva, rua perpendicular e retorno têm raio de 15 m e rumo contínuo a 10 m/s', () => {
    for (const [id, amplitude] of [['curva', 90], ['perpendicular', 90], ['retorno', 180]]) {
        const trilha = gerarTrilha(id, controle);
        const meio = trilha.fisicaEm(8000 + amplitude * Math.PI / 180 * 750);
        assert.ok(Math.abs(graus(90, meio.rumo) - amplitude / 2) < 1e-7, id + ': rumo no meio do arco');
        assert.ok(Math.abs(Math.hypot(meio.x - 80, meio.y - 15) - 15) < 1e-7, id + ': raio');
        const fim = 8000 + amplitude * Math.PI / 180 * 1500;
        for (const tempo of [8000, fim]) {
            assert.ok(graus(trilha.fisicaEm(tempo - 1).rumo, trilha.fisicaEm(tempo + 1).rumo) < 0.1, id);
            assert.ok(Math.abs(trilha.fisicaEm(tempo).velocidade - 10) < 1e-7, id);
        }
    }
});

test('a variante imperfeita mede a distância do marcador à rota três segundos após aplicá-la', async () => {
    const resultado = await medirTrilha(gerarTrilha('perpendicular'), 'imperfeita');
    assert.ok(resultado.rotasMedidas?.length > 0, 'Uma rota aplicada precisa gerar uma leitura de distância.');
    for (const { aplicadaEm, medidaEm, erroM } of resultado.rotasMedidas) {
        assert.ok(medidaEm >= aplicadaEm + 3000 && medidaEm < aplicadaEm + 3034);
        assert.ok(Number.isFinite(erroM) && erroM >= 0);
    }
});
