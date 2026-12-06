const assert = require('node:assert/strict');
const test = require('node:test');
const { cenariosGps, gerarTrilha, metros } = require('./helpers/trilhas-gps.cjs');
const { medirTrilha } = require('./helpers/medir-trilhas-gps.cjs');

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
