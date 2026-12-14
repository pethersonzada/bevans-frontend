import test from 'node:test';
import assert from 'node:assert/strict';
import {criarServicosTurmas,lerAssentos} from '../operations/turmas/index.ts';
import {criarServicosPassageiros} from '../operations/passageiros/index.ts';
import {criarServicosEnderecos,corpoEndereco} from '../operations/enderecos/index.ts';

test('turmas: capacidade, escopo, edição concorrente e leitura de confirmação',async()=>{
 let turma={id:4,nome:'Turma A',turno:'MANHA',capacidade:3};
 let calls=[];
 const api=async(path,opt)=>{calls.push([path,opt?.method]);if(path.endsWith('/vagas'))return {capacidade:turma.capacidade,ocupados:2,disponiveis:turma.capacidade-2,configurada:true};if(opt?.method==='PUT'){turma={...turma,...JSON.parse(opt.body)};return turma;}return [turma];};
 const s=criarServicosTurmas(api);
 await assert.rejects(()=>s.salvarDadosTurma(7,turma,'Turma B','MANHA',1),/capacidade/);
 await assert.rejects(()=>s.salvarDadosTurma(7,{...turma,nome:'Antiga'},'Turma B','MANHA',4),/mudou/);
 assert.equal(calls.filter(c=>c[1]==='PUT').length,0);
 const r=await s.salvarDadosTurma(7,turma,'Turma B','MANHA',4);
 assert.equal(r.nome,'Turma B');assert.equal(r.capacidade,4);assert.equal(calls.filter(c=>c[1]==='PUT').length,1);
 assert.ok(calls.some(c=>c[0]==='/turmas/motorista/7'));assert.throws(()=>lerAssentos('1.5'));
});
test('vínculos: convite normalizado, decisão fechada, duplicidade e escopo de remoção',async()=>{
 const calls=[];const s=criarServicosPassageiros(async(path,opt)=>{calls.push([path,opt?.method]);return []});
 await s.solicitarEntrada(7,' abc123 ');await s.analisarVinculo(9,'APROVADO');await s.analisarVinculo(9,'REJEITADO');await s.removerPassageiroTurma(4,7);
 assert.deepEqual(calls,[['/turmas/entrar/7?codigo=ABC123','POST'],['/turmas/analisar/9?status=APROVADO','PUT'],['/turmas/analisar/9?status=REJEITADO','PUT'],['/turmas/4/alunos/7','DELETE']]);
 await assert.rejects(()=>s.analisarVinculo(9,'INVALIDO'));await assert.rejects(()=>s.solicitarEntrada(7,'a b'));
 assert.equal(calls.length,4);
 const d=criarServicosPassageiros(async()=>[{id:1},{id:1}]);await assert.rejects(()=>d.fetchSolicitacoesTurma(4),/duplicado/);
});
test('endereços: lista de campos permitidos, coordenadas físicas, confirmação e falhas sem replay',async()=>{
 const dados={apelido:'Casa',rua:'Rua A',numero:'1',bairro:'B',latitude:-8,longitude:-35,id:123,usuario:{id:99}};
 assert.equal(corpoEndereco(dados,true).usuario,undefined);assert.equal(corpoEndereco(dados,true).id,undefined);
 assert.throws(()=>corpoEndereco({...dados,latitude:0,longitude:0},true));assert.throws(()=>corpoEndereco({latitude:1},false));
 const calls=[];const s=criarServicosEnderecos(async(path,opt)=>{calls.push([path,opt]);return {id:3,...JSON.parse(opt.body)};});
 assert.equal((await s.salvarEndereco(7,null,dados)).id,3);assert.equal(calls[0][0],'/enderecos/usuario/7');assert.equal(JSON.parse(calls[0][1].body).usuario,undefined);
 await assert.rejects(()=>s.salvarEndereco(7,4,dados),/confirmou/);
 let count=0;const failed=criarServicosEnderecos(async()=>{count++;throw Object.assign(Error('timeout'),{status:408});});await assert.rejects(()=>failed.salvarEndereco(7,null,dados));assert.equal(count,1);
});
