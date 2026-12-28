const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('src/app/home-motorista.tsx','utf8');
const handler=source.split('function solicitarEncerramentoViagem() {')[1]?.split('function solicitarCancelamentoViagem() {')[0];
test('Home oferece encerramento distinto de cancelamento',()=>{
 assert.ok(handler,'handler de encerramento ausente');
 assert.match(source,/accessibilityLabel="Encerrar viagem ativa"/);
 assert.match(source,/onPress=\{solicitarEncerramentoViagem\}/);
 assert.match(source,/onPress=\{solicitarCancelamentoViagem\}/);
 assert.match(handler,/encerrarViagemConferida\(turma\.id, viagemId\)/);
 assert.doesNotMatch(handler,/cancelarViagemConferida\(/);
});
test('Encerramento exige identidade da execução e confirmação explícita',()=>{
 assert.match(handler,/viagemConfirmadaRef\.current\?\.turmaId !== turma\.id/);
 assert.match(handler,/viagemConfirmadaRef\.current\.viagemId !== viagemId/);
 assert.match(handler,/viagemConfirmadaRef\.current\?\.viagemId !== viagemId/);
 assert.match(handler,/Alert\.alert\('Encerrar viagem ativa\?'/);
 assert.match(handler,/style: 'destructive'/);
});
test('Encerramento reconsulta servidor e não anuncia sucesso sem estado oficial',()=>{
 assert.match(handler,/await checarAmnesia\(turma\.id\)/);
 assert.match(handler,/confirmado && viagemConfirmadaRef\.current\?\.viagemId !== viagemId/);
 assert.match(handler,/Estado indisponível/);
 assert.match(handler,/Encerramento não confirmado/);
});
test('Encerramento preserva trava durante operação e protege troca de conta ou turma',()=>{
 assert.match(handler,/conta\.current === owner/);
 assert.match(handler,/turmaSelecionadaRef\.current\?\.id === turma\.id/);
 assert.match(handler,/inicioPendente\.current = true/);
 assert.match(handler,/inicioExecutando\.current = true/);
 assert.match(handler,/finally \{/);
 assert.match(handler,/inicioPendente\.current = false/);
});
test('Ação acessível informa operação em andamento e mantém cancelamento separado',()=>{
 assert.match(source,/accessibilityHint="Finaliza a viagem confirmada pelo servidor sem cancelar o histórico"/);
 assert.match(source,/accessibilityState=\{\{ disabled: iniciando, busy: iniciando \}\}/);
 assert.match(source,/accessibilityLabel="Cancelar viagem"/);
});
test('Encerramento interrompe GPS somente pela confirmação compartilhada',()=>{
 const service=fs.readFileSync('src/services/viagens.ts','utf8');
 const shared=fs.readFileSync('../../packages/operations/viagens/index.ts','utf8');
 assert.match(service,/encerrarViagemConferida=viagensCompartilhadas\.encerrarViagemConferida/);
 assert.match(shared,/if\(finalizadaEsperada\(confirmada,viagemEsperada\)\)\{await onFinish\(viagemEsperada\);return;\}/);
 assert.match(shared,/if\(atual\.status!=='ATIVA'\|\|atual\.viagemId!==viagemEsperada\)throw/);
});
