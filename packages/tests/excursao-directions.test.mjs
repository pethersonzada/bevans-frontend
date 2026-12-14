import test from 'node:test';
import assert from 'node:assert/strict';
import {calcularDirecoesExcursao,validarProgressoExcursao,concluirParadaExcursao} from '../operations/excursoes/navegacao.ts';
import {pedidoGatewayExcursao,buscarDirecoesExcursao} from '../navigation/direcoes.ts';
const ponto=(i)=>({paradaId:i||null,nome:'P'+i,tipo:i===0?'ORIGEM':'COLETA',latitude:-8-i*0.01,longitude:-35});
const execucao={id:7,excursaoId:9,versao:3,sentido:'IDA',estado:'EM_ANDAMENTO',pontos:Array.from({length:30},(_,i)=>ponto(i))};
test('janela de excursão autorizada, sem coordenadas no pedido e sem fallback',async()=>{
 let calls=0,leituras=0;
 const api=async path=>{leituras++;if(path==='/excursoes/9/execucoes')return [execucao];assert.equal(path,'/operacoes/EXCURSAO/7/progresso');return {excursaoId:9,execucaoId:7,revisao:8,indicesPendentes:Array.from({length:27},(_,i)=>i+3)};};
 const transporte=async(path,opts)=>{calls++;assert.equal(path,'/excursoes/9/execucoes/7/directions');const b=JSON.parse(opts.body);
 assert.deepEqual(Object.keys(b).sort(),['fim','inicio','requestId','revisao','tentativa'].sort());assert.equal(b.inicio,3);assert.equal(b.fim,26);assert.equal(b.revisao,8);
 return new Response(JSON.stringify({estado:'LOCAL',codigo:'SemGps',revisao:8}));};
 await assert.rejects(calcularDirecoesExcursao(execucao,null,api,transporte,new AbortController().signal),e=>e.codigo==='SemGps');
 assert.equal(calls,1);assert.equal(leituras,2);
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
test('progresso exige sufixo oficial e confirmação com revisão nova',async()=>{
 const p={excursaoId:9,execucaoId:7,revisao:8,indicesPendentes:[28,29]};
 assert.deepEqual(validarProgressoExcursao(p,execucao),p);
 for(const invalido of [{...p,execucaoId:8},{...p,indicesPendentes:[1,29]},{...p,indicesPendentes:[28]}])assert.throws(()=>validarProgressoExcursao(invalido,execucao));
 const r=await concluirParadaExcursao(execucao,p,async(path,opts)=>{assert.equal(path,'/operacoes/EXCURSAO/7/paradas/conclusao');assert.deepEqual(JSON.parse(opts.body),{indice:28,revisao:8});return {...p,revisao:9,indicesPendentes:[29]};});
 assert.equal(r.revisao,9);
});
