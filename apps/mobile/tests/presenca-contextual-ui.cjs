const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../src/components/passageiro/AlteracaoViagemAtiva.tsx'), 'utf8');

test('ações de presença são exibidas no contexto da viagem', () => {
  for (const label of ['Não vou na ', 'Vou na ', 'Mudar endereço da ', 'Confirmar volta']) {
    assert.ok(source.includes(label), `Ação contextual ausente: ${label}`);
  }
  assert.ok(source.includes('accessibilityLabel={titulo}'));
});

test('cancelamento preserva aprovação do motorista e evita duplicidade', () => {
  assert.match(source, /solicitarCancelamentoPresenca\(viagemId\)/);
  assert.match(source, /O motorista precisa aprovar/);
  assert.match(source, /if \(pending\.current \|\| bloqueado\) return/);
  assert.match(source, /const podePlanejar = data\?\.podePlanejarVolta === true && !pendente/);
});
