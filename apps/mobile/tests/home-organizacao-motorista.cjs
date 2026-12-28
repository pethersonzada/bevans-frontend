const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = path => fs.readFileSync(path, 'utf8');

test('ida e volta ficam lado a lado sem perder ações de viagem', () => {
    const home = read('src/app/home-motorista.tsx');
    assert.match(home, /tripList:\s*\{\s*flexDirection: 'row'/);
    assert.match(home, /tripTile:\s*\{\s*flex: 1/);
    assert.match(home, /\(\['IDA', 'VOLTA'\] as const\)/);
    assert.match(home, /solicitarEncerramentoViagem/);
    assert.match(home, /iniciarRota\(sentido\)/);
});

test('home oferece engrenagem e mantém gestão secundária recolhida', () => {
    const home = read('src/app/home-motorista.tsx');
    assert.match(home, /accessibilityLabel="Configurações da turma"/);
    assert.match(home, /Mais opções da turma/);
    assert.match(home, /gestaoAberta &&/);
    assert.ok(home.indexOf('Histórico de viagens') > home.indexOf('{gestaoAberta &&'));
    assert.match(home, /solicitarCancelamentoViagem/);
    assert.match(home, /display: 'none'/);
    assert.match(home, /<LembretesHome/);
});

test('lembretes ficam acessíveis pela configuração da turma e preservam o componente existente', () => {
    const config = read('src/app/configuracoes-turma.tsx');
    const page = read('src/app/lembretes-turma.tsx');
    const layout = read('src/app/_layout.tsx');
    assert.match(layout, /Stack.Screen name="lembretes-turma"/);
    assert.match(config, /pathname: '\/lembretes-turma'/);
    assert.match(page, /<LembretesHome/);
    assert.match(page, /buscarTurmaMotorista/);
    assert.match(page, /perfil="motorista"/);
    assert.ok(page.includes('^\\d+$'));
    assert.ok(!page.includes('^\\\\d+$'));
});
