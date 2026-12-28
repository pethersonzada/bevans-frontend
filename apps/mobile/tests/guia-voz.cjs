const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./helpers/excursoes.cjs');
const {criarGuiaVoz}=harness('src/services/guiaVoz.ts').mod;
const resumo=(d,now=10000)=>({instrucao:'Vire à direita',distanciaManobra:d,validoAte:now+5000});
test('voz anuncia aproximação e manobra uma vez, sem repetir a cada GPS',()=>{
 const g=criarGuiaVoz();
 assert.equal(g.avaliar('a',resumo(201),10000),null);
 assert.equal(g.avaliar('a',resumo(150),10000),'Em 150 metros, vire à direita');
 assert.equal(g.avaliar('a',resumo(140,11000),11000),null);
 assert.equal(g.avaliar('a',resumo(45,12000),12000),null);
 assert.equal(g.avaliar('a',resumo(40,15000),15000),'Vire à direita');
 assert.equal(g.avaliar('a',resumo(10,20000),20000),null);
 assert.equal(g.avaliar('b',resumo(30,20000),20000),'Vire à direita');
});
test('voz não aceita orientação vencida, desconhecida ou distância inválida',()=>{
 const g=criarGuiaVoz();
 for(const x of [null,{...resumo(20),validoAte:10000},{...resumo(20),validoAte:30000},
  {...resumo(20),instrucao:'Confira o trajeto no mapa'},{...resumo(20),instrucao:'Rua particular de um aluno'},resumo(NaN),resumo(null),resumo(-1)]){
  assert.equal(g.avaliar('a',x,10000),null);
 }
 assert.equal(g.avaliar('',resumo(10),10000),null);
 assert.equal(g.avaliar('a',resumo(10),10000),'Vire à direita');
 g.reset();assert.equal(g.avaliar('a',resumo(10),10000),'Vire à direita');
});
