const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');
const exec={usuarioId:'driver',turmaId:7,viagemId:42,sentido:'IDA'};
const service=()=>load('src/services/economiaDirecoes.ts');
test('cooldown acompanha a reposição de 1 token a cada 12 s do servidor',()=>{
 const e=service(),s=e.obterSessaoDirecoes(exec);
 assert.equal(e.COOLDOWN_DIRECTIONS_MS,12000);
 assert.equal(e.iniciarConsulta(s,100000),true);
 e.reservarEnvio(s);e.finalizarConsulta(s,101000);
 assert.equal(e.podeConsultar(s,112999),false);
 assert.equal(e.podeConsultar(s,113000),true);
});
test('exceção urgente continua limitada: no máximo uma por janela de 12 s e 5 s de intervalo',()=>{
 const e=service(),s=e.obterSessaoDirecoes(exec);
 e.iniciarConsulta(s,100000);e.reservarEnvio(s);e.finalizarConsulta(s,100000);
 assert.equal(e.podeConsultar(s,104999,true),false);
 assert.equal(e.iniciarConsulta(s,105000,true),true);
 e.reservarEnvio(s);e.finalizarConsulta(s,105000);
 assert.equal(e.podeConsultar(s,110000,true),false);
 assert.equal(e.podeConsultar(s,116999,false),false);
 assert.equal(e.podeConsultar(s,117000,false),true);
});
