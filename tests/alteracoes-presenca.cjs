const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./helpers/excursoes.cjs');
const {compararPresencas,acumularMudancasPresenca,assinaturaPresencas,diaOperacionalPresenca}=harness('src/services/motoristaHome.ts',{extras:{'../config/api':{},'./catalogo':{},'./turmas':{}}}).mod;
const p=(id,status,enderecoIda=null)=>({id,nome:'Passageiro '+id,status,enderecoIda});
test('detecta mudança de endereço com mesma presença e mesmo total',()=>{
 const a=[p(1,'AMBOS',{id:3,rua:'Rua A'})];
 for(const novo of [{id:4,rua:'Rua B'},{id:3,rua:'Rua B'}]){
  const b=[p(1,'AMBOS',novo)];
  const m=compararPresencas(a,b);
  assert.equal(m.length,1);assert.equal(m[0].idaAlterada,true);assert.equal(m[0].antes,m[0].depois);
  assert.notEqual(assinaturaPresencas(a),assinaturaPresencas(b));
 }
});
test('distingue resposta, ingresso e remoção e mantém avisos até conferência',()=>{
 const a=[p(1,'IDA'),p(2,'AMBOS'),p(3,'VOLTA')];
 const b=[p(1,'NAO_VOU'),p(2,'AMBOS'),p(4,'IDA')];
 const m=compararPresencas(a,b);
 assert.equal(m.length,3);assert.equal(m.find(x=>x.id===1).tipo,'alterou');assert.equal(m.find(x=>x.id===3).tipo,'saiu');assert.equal(m.find(x=>x.id===4).tipo,'entrou');
 assert.equal(compararPresencas(b,[...b].reverse()).length,0);
 assert.equal(acumularMudancasPresenca(m,[]).length,3);
 const c=[p(1,'VOLTA'),p(2,'AMBOS'),p(4,'IDA')];
 const acum=acumularMudancasPresenca(m,compararPresencas(b,c));
 assert.equal(acum.length,3);assert.equal(acum.find(x=>x.id===1).depois,'VOLTA');
});
test('dia operacional acompanha Recife na virada de data',()=>{
 assert.equal(diaOperacionalPresenca(Date.parse('2026-12-12T01:59:00Z')),diaOperacionalPresenca(Date.parse('2026-12-11T10:00:00Z')));
 assert.notEqual(diaOperacionalPresenca(Date.parse('2026-12-12T03:00:00Z')),diaOperacionalPresenca(Date.parse('2026-12-12T02:59:00Z')));
});
