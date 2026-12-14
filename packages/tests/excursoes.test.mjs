import test from 'node:test';
import assert from 'node:assert/strict';
import {criarExcursoes,caminhoPlanejamentoExcursao,impedimentoInicioExcursao} from '../operations/excursoes/index.ts';
const ponto={paradaId:2,nome:'Parada',latitude:-8,longitude:-35,tipo:'COLETA'};
const dados={id:7,titulo:'Excursão de teste',destinoNome:'Destino',destinoLatitude:-8.2,destinoLongitude:-35.2,origemNome:null,origemLatitude:null,origemLongitude:null,partidaEm:new Date(Date.now()+86400000).toISOString(),retornoEm:null,capacidade:12,estado:'PUBLICADA',versao:1,modoColeta:'PORTA_A_PORTA',paradas:[]};
test('serviços de excursão preservam identidade, sentido e estado oficiais',async()=>{
 let calls=[],response={...dados};
 const s=criarExcursoes(async(path,opts)=>{calls.push([path,opts]);return response;});
 assert.equal((await s.buscarExcursao('7')).id,7);
 response={...dados,id:8};await assert.rejects(s.buscarExcursao('7'),/divergente/);
 response={...dados,estado:'RASCUNHO'};await assert.rejects(s.acaoExcursao(7,'publicacao',1),/confirmou/);
 response={id:5,excursaoId:7,sentido:'IDA',estado:'EM_ANDAMENTO',pontos:[ponto]};
 assert.equal((await s.iniciarExcursao(7,'IDA')).id,5);
 assert.equal(calls.at(-1)[0],'/excursoes/7/execucoes?sentido=IDA&otimizar=false');
 await assert.rejects(s.iniciarExcursao(7,'VOLTA'),/sentido/);
 assert.ok(impedimentoInicioExcursao(dados,'VOLTA',[]));
 response={...response,estado:'FINALIZADA'};assert.equal((await s.finalizarExcursao(7,5)).estado,'FINALIZADA');
});
test('planejamento de excursão não usa Directions de viagens e projeta somente dados de mapa',async()=>{
 const s=criarExcursoes(async(path,opts)=>{assert.equal(path,'/excursoes/7/planejamento?sentido=VOLTA&otimizar=false');assert.equal(opts.method,'POST');return [{...ponto,participantes:[{nome:'privado'}]}];});
 assert.deepEqual(await s.planejarExcursao(7,'VOLTA',false),[ponto]);
 assert.throws(()=>caminhoPlanejamentoExcursao(7,'INVALIDO',false));
 assert.throws(()=>caminhoPlanejamentoExcursao(0,'IDA',false));
});
test('coleta compara a ordem e os dados persistidos',async()=>{
 const parada={id:2,nome:'Parada',latitude:-8,longitude:-35,horario:'09:30',instrucoes:null};
 const s=criarExcursoes(async(path,opts)=>{assert.equal(path,'/excursoes/7/coleta');assert.equal(JSON.parse(opts.body).paradas[0].horario,'09:30:00');return {...dados,modoColeta:'PARADA_UNICA',paradas:[{...parada,nome:'Outra'}]};});
 await assert.rejects(s.salvarColetaExcursao(7,'PARADA_UNICA',1,[parada]),/dados das paradas/);
});
