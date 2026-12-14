import test from 'node:test';
import assert from 'node:assert/strict';
import {calcularDirecoesExcursao} from '../operations/excursoes/navegacao.ts';
import {pedidoGatewayExcursao,buscarDirecoesExcursao} from '../navigation/direcoes.ts';
const ponto=(i)=>({paradaId:i||null,nome:'P'+i,tipo:i===0?'ORIGEM':'COLETA',latitude:-8-i*0.01,longitude:-35});
const execucao={id:7,excursaoId:9,versao:3,sentido:'IDA',estado:'EM_ANDAMENTO',pontos:Array.from({length:30},(_,i)=>ponto(i))};
test('janela de excursão autorizada, sem coordenadas no pedido e sem fallback',async()=>{
 let calls=0,leituras=0;
 const api=async path=>{assert.equal(path,'/excursoes/9/execucoes');leituras++;return [execucao];};
 const transporte=async(path,opts)=>{calls++;assert.equal(path,'/excursoes/9/execucoes/7/directions');const b=JSON.parse(opts.body);
 assert.deepEqual(Object.keys(b).sort(),['fim','inicio','requestId','revisao','tentativa'].sort());assert.equal(b.inicio,1);assert.equal(b.fim,24);assert.equal(b.revisao,3);
 return new Response(JSON.stringify({estado:'LOCAL',codigo:'SemGps',revisao:3}));};
 await assert.rejects(calcularDirecoesExcursao(execucao,1,api,transporte,new AbortController().signal),e=>e.codigo==='SemGps');
 assert.equal(calls,1);assert.equal(leituras,1);
});
test('revisão alterada antes da consulta impede chamada',async()=>{
 let calls=0;await assert.rejects(calcularDirecoesExcursao(execucao,1,async()=>[{...execucao,versao:4}],async()=>{calls++;},new AbortController().signal),/mudou/);assert.equal(calls,0);
});
test('IDs e revisão validados pelo mesmo parser; uma resposta 409 não repete POST',async()=>{
 assert.throws(()=>pedidoGatewayExcursao(9,7,3,[1,3],'PADRAO'));
 const p=pedidoGatewayExcursao(9,7,3,[1],'PADRAO');let calls=0;
 await assert.rejects(buscarDirecoesExcursao(p,async path=>{calls++;assert.equal(path,'/excursoes/9/execucoes/7/directions');return new Response('{}',{status:409});},new AbortController().signal),e=>e.codigo==='Revisao');
 assert.equal(calls,1);
});
