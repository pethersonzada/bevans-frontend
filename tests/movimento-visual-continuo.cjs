const assert = require('node:assert/strict');
const { test } = require('node:test');
const { medirTrilha } = require('./helpers/medir-trilhas-gps.cjs');
const { gerarTrilha } = require('./helpers/trilhas-gps.cjs');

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
