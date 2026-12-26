import test from 'node:test';
import assert from 'node:assert/strict';
import {consultarHistoricoTurma,dataRegistroHistorico,rotuloHistoricoPassageiro} from '../operations/historico/index.ts';
import {criarFavoritosPresenca,favoritosDisponiveis} from '../operations/enderecos/favoritos.ts';
const r=(id)=>({viagemId:id,sentido:'IDA',dataCriacao:'2026-12-14T07:30:00',modalidade:'PRIVADA',status:'FINALIZADA',estadoPassageiro:'DESEMBARCADO',gps:{latitude:0},telefone:'fixture-private'});
test('histórico autorizado usa cursor estrito, projeção mínima e 404 indistinguível',async()=>{
 let paths=[];const api=async(path)=>{paths.push(path);return [r(100),r(99)]};
 const first=await consultarHistoricoTurma(api,7,null);assert.equal(paths[0],'/turmas/7/historico');assert.equal(first.registros.length,2);
 assert.equal(first.registros[0].gps,undefined);assert.equal(first.registros[0].telefone,undefined);
 assert.equal(dataRegistroHistorico(first.registros[0].dataCriacao),'14/12/2026 às 07:30');
 assert.equal(rotuloHistoricoPassageiro(first.registros[0].estadoPassageiro),'Desembarque registrado');
 const legados=await consultarHistoricoTurma(async()=>[{...r(100),modalidade:null},{...r(99),modalidade:'PRIVADA'}],7,null);assert.equal(legados.registros[0].modalidade,null);assert.equal(legados.registros[1].modalidade,'PRIVADA');
 await assert.rejects(()=>consultarHistoricoTurma(async()=>[{...r(100),modalidade:7}],7,null),/formato inválido/);
 const second=await consultarHistoricoTurma(async p=>{assert.equal(p,'/turmas/7/historico?antes=99');return [r(98)]},7,99);assert.equal(second.registros[0].viagemId,98);
 assert.deepEqual(await consultarHistoricoTurma(async()=>{throw Object.assign(Error('Recurso indisponível.'),{status:404})},7,null),{registros:[],indisponivel:true});
 await assert.rejects(()=>consultarHistoricoTurma(async()=>{throw Object.assign(Error('Sessão'),{status:401})},7,null),/Sessão/);
 for(const bad of [[r(99),r(99)],[r(100)],[{...r(98),status:'ATIVA'}],Array.from({length:51},(_,i)=>r(98-i))])await assert.rejects(()=>consultarHistoricoTurma(async()=>bad,7,99),/formato inválido/);
});
test('favoritos isolados por conta/turma, serializam gravações e não aplicam parada nem endereço removido',async()=>{
 const values=new Map(),store={getItem:key=>values.get(key)??null,setItem:async(key,value)=>{await Promise.resolve();values.set(key,value);}};
 const s=criarFavoritosPresenca(store);
 await Promise.all([s.salvarFavoritosPresenca('1',7,{ida:4,volta:5}),s.salvarFavoritosPresenca('1',7,{ida:6,volta:7})]);
 assert.deepEqual(await s.lerFavoritosPresenca('1',7),{ida:6,volta:7});
 assert.deepEqual(await s.lerFavoritosPresenca('2',7),{ida:null,volta:null});
 assert.deepEqual(await s.lerFavoritosPresenca('1',8),{ida:null,volta:null});
 assert.deepEqual(favoritosDisponiveis({ida:6,volta:7},[{id:6}],false,false),{ida:6,volta:null});
 assert.deepEqual(favoritosDisponiveis({ida:6,volta:7},[{id:6},{id:7}],true,false),{ida:null,volta:7});
 assert.throws(()=>s.salvarFavoritosPresenca('1?x',7,{ida:6,volta:7}));
});
