const assert = require('node:assert/strict');
const { test } = require('node:test');
const { CENARIOS_DEGRADADOS, degradarTrilha } = require('./helpers/trilhas-gps.cjs');
const { NIVEIS, SEMENTES, configuracoes, executar, estatistica, medirOperacao } = require('./helpers/bancada-gps-degradado.cjs');

const medir = (cenario, precisao, modo = 'degradado', trace = false) =>
    executar({ cenario, precisao, modo, variante: 'exata' }, 19, trace);

test('a matriz cruza todos os cenários e precisões com 30 sementes únicas', () => {
    assert.equal(new Set(SEMENTES).size, 30);
    const degrada = configuracoes().filter(c => c.modo === 'degradado');
    assert.deepEqual(degrada.map(c => [c.cenario, c.precisao]),
        CENARIOS_DEGRADADOS.flatMap(c => NIVEIS.map(p => [c, p])));
    assert.deepEqual(estatistica([10, 0, 8, 1, null]), { n: 4, minimo: 0, mediana: 4.5, p95: 10, maximo: 10 });
});

test('o relógio controlado reproduz o mesmo traço nos dois canais', async () => {
    const primeiro = await medir('reta', 66, 'degradado', true);
    assert.deepEqual(await medir('reta', 66, 'degradado', true), primeiro);
    assert.ok(primeiro.visual.erroPosicaoM.n > 0);
    assert.equal(primeiro.operacional.porPrecisao[66].aceitos, 0);
    assert.ok(primeiro.operacional.porPrecisao[66].rejeitados > 0);
    assert.equal(primeiro.operacional.publicacoesJanela, 0);
    assert.equal(primeiro.operacional.directionsJanela, 0);
    assert.deepEqual(primeiro.operacional.violacoes, []);
    assert.equal(primeiro.trace.estadoViagem.alterado, false);
});

test('a precisão de 35 m publica, acima de 35 m aceita sem publicar', async () => {
    for (const nivel of [34.99, 35, 35.01]) {
        const { operacional: o } = await medir('reta', nivel, 'fronteira');
        assert.ok(o.fixesAceitos > 0);
        assert.equal(o.publicacoesJanela > 0, nivel <= 35);
        assert.deepEqual(o.violacoes, []);
    }
});

test('a orientação muda após 50 m e Directions respeita 55 m no mesmo fix', async () => {
    for (const nivel of [49.99, 50, 50.01]) {
        const { operacional: o } = await medir('reta', nivel, 'fronteira');
        assert.equal(o.sinaisOrientacaoDegradada > 0, nivel > 50);
    }
    for (const nivel of [54.99, 55, 55.01]) {
        const { operacional: o } = await medir('perpendicular', nivel, 'fronteira');
        assert.ok(o.fixesAceitos > 0);
        assert.equal(o.directionsJanela, nivel <= 55 ? 1 : 0);
        if (nivel <= 55) {
            assert.ok(o.confirmacaoMs <= 3500);
            assert.equal(o.pedidoMs, 0);
        }
        assert.deepEqual(o.violacoes, []);
    }
});

test('o motor aceita até 65 m e rejeita valores imediatamente acima', async () => {
    for (const nivel of [64.99, 65, 65.01]) {
        const { operacional: o } = await medir('reta', nivel, 'fronteira');
        assert.equal(o.fixesAceitos, nivel <= 65 ? o.fixesRecebidos : 0);
        assert.equal(o.fixesRejeitados, nivel <= 65 ? 0 : o.fixesRecebidos);
        assert.equal(o.fixesSemDiagnostico, 0);
    }
});

test('a reconexão publica apenas um fix atual e ignora leituras atrasadas', async () => {
    const r = await medir('reconexao', 80, 'degradado', true);
    const reconexao = r.trace.rede.find(e => e.online).tempo;
    const offline = r.trace.rede.find(e => !e.online).tempo;
    assert.ok(r.trace.fixes.some(f => f.motivo === 'ok' && f.precisao === 35 && f.recebidoEm >= offline && f.recebidoEm < reconexao));
    const posteriores = r.trace.publicacoes.filter(p => p.tempo >= reconexao);
    assert.ok(posteriores.length);
    assert.ok(posteriores.every(p => p.observadoEm >= reconexao && p.corresponde));
    assert.ok(r.trace.publicacoes.every(p => p.online));
    const primeiroPublicado = r.trace.fixes.find(f => f.observadoEm === posteriores[0].observadoEm);
    assert.equal(posteriores[0].tempo, primeiroPublicado.recebidoEm);
    assert.deepEqual(r.operacional.violacoes, []);
    const atrasado = await medir('fora-de-ordem', 65);
    assert.ok(atrasado.operacional.motivosRejeicao['fora-de-ordem'] > 0);
    assert.deepEqual(atrasado.operacional.violacoes, []);
});

test('a auditoria acusa origem visual incorreta e replay mesmo com precisão válida', () => {
    const trilha = degradarTrilha('reconexao', 80, 19);
    const momento = trilha.rede.find(e => e.online).tempo;
    const fix = { ...trilha.amostras.find(f => f.precisao === 35 && f.recebidoEm < momento), motivo: 'ok' };
    const inicio = 100000, observadoEm = new Date(inicio + fix.observadoEm).toISOString();
    const { latitude, longitude } = fix.coordenada;
    const o = medirOperacao(trilha, { inicio, fixes: [fix], confirmacoes: [], estadoViagem: { alterado: false },
        publicacoes: [{ tempo: momento, observadoEm, latitude, longitude, precisao: 35, online: true }],
        pedidos: [{ tempo: fix.recebidoEm, observadoEm, latitude: latitude + 0.0001, longitude, accuracy: 35, online: true }],
    });
    assert.ok(o.violacoes.some(v => v.tipo === 'directions' && v.motivo === 'origem-nao-operacional'));
    assert.ok(o.violacoes.some(v => v.tipo === 'publicacao' && v.motivo === 'replay-de-fix-recebido-offline'));
});

test('a auditoria distingue a entrega tardia do sistema de um replay', () => {
    const trilha = degradarTrilha('reconexao', 80, 17);
    const reconexao = trilha.rede.find(e => e.online).tempo;
    const entregueDepois = trilha.amostras.find(f => f.precisao === 35 && f.observadoEm < reconexao && f.recebidoEm >= reconexao);
    assert.ok(entregueDepois);
    const fix = { ...entregueDepois, motivo: 'ok' };
    const inicio = 100000;
    const o = medirOperacao(trilha, { inicio, fixes: [fix], pedidos: [], confirmacoes: [], estadoViagem: { alterado: false },
        publicacoes: [{ ...fix.coordenada, precisao: fix.precisao, tempo: fix.recebidoEm, online: true,
            observadoEm: new Date(inicio + fix.observadoEm).toISOString() }],
    });
    assert.equal(o.entreguesAposReconexao, 1);
    assert.equal(o.replaysAposReconexao, 0);
    assert.deepEqual(o.violacoes, []);
    assert.deepEqual(o.observacoesD04, [{ tipo: 'publicacao', tempo: fix.recebidoEm, observadoEm: fix.observadoEm,
        recebidoEm: fix.recebidoEm, precisao: 35, motivo: 'fix-observado-antes-da-reconexao' }]);
});
