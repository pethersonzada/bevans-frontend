import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {criarOperacaoExcursaoPassageiro} from '../../packages/operations/excursoes/passageiro.ts';
const f=JSON.parse(readFileSync(process.argv[2],'utf8'));
const base='/operacoes/EXCURSAO/'+f.execucaoId+'/minha';
const expected=[['GET','/operacoes/EXCURSAO/inscricao/'+f.inscricaoId+'/minhas',f.lista],['GET',base,f.registro],['PUT',base+'/estado',f.embarque,{estado:'EMBARCADO',versao:f.registro.versao,correcao:false}],['PUT',base+'/estado',f.desembarque,{estado:'DESEMBARCADO',versao:f.embarque.versao,correcao:false}],['GET',base+'/historico',f.historico]];
const api=async(path,opts={})=>{const row=expected.shift();assert.ok(row,'requisição inesperada');assert.equal(opts.method||'GET',row[0]);assert.equal(path,row[1]);if(row[3])assert.deepEqual(JSON.parse(opts.body),row[3]);return row[2];};
const s=criarOperacaoExcursaoPassageiro(api,f.inscricaoId);const lista=await s.listar();assert.equal(lista[0].execucaoId,f.execucaoId);const r=await s.consultar(f.execucaoId);const embarque=await s.alterar(f.execucaoId,r,'EMBARCADO');const desembarque=await s.alterar(f.execucaoId,embarque,'DESEMBARCADO');assert.equal(desembarque.estado,'DESEMBARCADO');const historia=await s.historico(f.execucaoId);assert.ok(historia.some(e=>e.novo==='EMBARCADO'));assert.ok(historia.some(e=>e.novo==='DESEMBARCADO'));assert.equal(expected.length,0);console.log('Contrato individual: respostas reais do MockMvc consumidas pelo núcleo Android/Web.');
