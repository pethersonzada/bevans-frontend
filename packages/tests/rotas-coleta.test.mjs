import test from 'node:test';
import assert from 'node:assert/strict';
import {criarServicosRotas,corpoRotaPublica} from '../operations/rotas/index.ts';
import {criarServicosColeta,normalizarColeta} from '../operations/coleta/index.ts';
const dados={turmaId:7,nome:'Rota QA',cidade:'Caruaru',categoria:'UNIVERSITARIA',modo:'FIXA',origemNome:'Terminal',origemLatitude:-8.2,origemLongitude:-35.9,destinoNome:'Campus',destinoLatitude:-8.3,destinoLongitude:-36,dias:['MONDAY'],horarioIda:'07:00',horarioVolta:null,descricao:null,regiao:null,campus:null};
const p={id:11,nome:'Praça',latitude:-8.25,longitude:-35.95,horario:'07:15'};
const rota={...dados,id:9,publicada:false,ativa:true,vagas:{capacidade:10,ocupados:0,disponiveis:10,configurada:true},paradas:[p]};
test('rotas: campos autorizados e confirmação de ordem, identidade e pontos',async()=>{
 const calls=[];let retorno=rota;
 const s=criarServicosRotas(async(path,opt)=>{calls.push([path,opt]);return retorno;});
 const body=corpoRotaPublica({...dados,usuario:{id:99},gps:{latitude:1},publicada:true});
 assert.equal(body.usuario,undefined);assert.equal(body.publicada,undefined);
 assert.equal((await s.salvarRotaPublica(null,dados)).id,9);assert.equal(calls[0][1].method,'POST');
 await s.salvarParadasPublicas(9,[p]);
 await assert.rejects(()=>s.salvarParadasPublicas(9,[p,p]),/duplicada/);assert.equal(calls.length,2);
 retorno={...rota,paradas:[{...p,latitude:-8.8}]};await assert.rejects(()=>s.salvarParadasPublicas(9,[p]),/não confirmou/);
 await assert.rejects(()=>s.planejarRotaPublica(9,'OUTRO',false),/Sentido/);
});
test('coleta: versão e sentido vinculam edição, escolha e remoção ao contrato oficial',async()=>{
 const calls=[];let versao=4;const base={turmaId:7,sentido:'VOLTA',modo:'PARADAS_DEFINIDAS',versao:4,paradas:[p],escolhidaId:11,sugestao:null,viagemId:null};
 const s=criarServicosColeta(async(path,opt)=>{calls.push([path,opt]);return opt?.method==='PUT'?{...base,versao:++versao}:base;});
 await s.consultarColetaPrivada('7','VOLTA','3');
 assert.equal(calls[0][0],'/turmas/7/coleta/VOLTA?enderecoId=3');
 await s.salvarColetaPrivada(7,'VOLTA',4,'PARADAS_DEFINIDAS',[p]);
 assert.equal(JSON.parse(calls[1][1].body).versao,4);
 await s.escolherParadaPrivada(7,'VOLTA',5,11);
 await s.removerEscolhaPrivada(7,'VOLTA',5);
 assert.equal(calls[3][0],'/turmas/7/coleta/VOLTA/minha-parada?versao=5');assert.equal(calls[3][1].method,'DELETE');
 await assert.rejects(()=>s.removerEscolhaPrivada(7,'VOLTA',-1));assert.equal(calls.length,4);
 assert.throws(()=>normalizarColeta('PARADAS_DEFINIDAS',3,[p,p]),/repetido/);
});
test('coleta: conflito e resposta de outro sentido não são aceitos nem repetidos',async()=>{
 let chamadas=0;const s=criarServicosColeta(async()=>{chamadas++;throw Object.assign(Error('Versão mudou'),{status:409});});
 await assert.rejects(()=>s.escolherParadaPrivada(7,'IDA',4,11),e=>e.status===409);assert.equal(chamadas,1);
 const antiga=criarServicosColeta(async()=>({turmaId:7,sentido:'VOLTA',modo:'PORTA_A_PORTA',versao:4,paradas:[]}));
 await assert.rejects(()=>antiga.consultarColetaPrivada(7,'IDA'),/inválida/);
});
