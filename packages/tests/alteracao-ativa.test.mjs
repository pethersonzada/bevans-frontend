import {test} from 'node:test';
import assert from 'node:assert/strict';
import {criarAlteracoesViagem} from '../operations/presenca/alteracao.ts';
const pedido={id:8,nome:'Pessoa teste',enderecoId:2,enderecoNome:'Casa',estado:'PENDENTE',criadaEm:'2026-12-01',novoPassageiro:false};
test('alteração ativa usa a execução esperada e não repete mutação',async()=>{
 const calls=[];const s=criarAlteracoesViagem(async(path,opts)=>{calls.push([path,opts]);return pedido;});
 await assert.rejects(s.solicitarAlteracao(0,2));assert.equal(calls.length,0);
 await s.solicitarAlteracao(42,2);assert.equal(calls[0][0],'/operacoes/VIAGEM/42/minha/alteracao');
 assert.deepEqual(JSON.parse(calls[0][1].body),{enderecoId:2});
 await s.decidirAlteracao(42,8,true,true);assert.deepEqual(JSON.parse(calls[1][1].body),{aprovar:true,confirmouAusencia:true});
 await s.decidirAlteracao(42,8,false,true);assert.deepEqual(JSON.parse(calls[2][1].body),{aprovar:false});
});
test('resposta divergente e falha de transporte não viram aprovação',async()=>{
 await assert.rejects(criarAlteracoesViagem(async()=>({...pedido,enderecoId:3})).solicitarAlteracao(42,2),/corresponde/);
 let calls=0;await assert.rejects(criarAlteracoesViagem(async()=>{calls++;throw Error('offline');}).solicitarAlteracao(42,2));assert.equal(calls,1);
});
