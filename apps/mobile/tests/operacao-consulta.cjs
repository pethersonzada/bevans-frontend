const {test}=require('node:test'),assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');
const {harness}=require('./helpers/excursoes.cjs');

test('timeout de consulta não sugere confirmação enviada; escrita incerta continua explícita',async()=>{
 const service=load('src/services/operacoes.ts',{'../config/api':{apiRequest:async()=>{throw {kind:'timeout'};}},'./catalogo':{recursoId:Number}});
 let consult;
 const h=harness('src/app/controle-viagem.tsx',{
  resources:(key,fn)=>{if(String(key).startsWith('operacao:'))consult=fn;return {data:null,error:'',reload(){}};},
  extras:{'../components/EditorOrdemRoteiro':{EditorOrdemRoteiro:'Editor'},'../services/operacoes':service,'../components/RastreamentoViagem':{RastreamentoViagem:'GPS'}},
 });
 const tree=h.render('Painel',{tipo:'VIAGEM',id:'73',motorista:false});
 assert.ok(JSON.stringify(tree).includes('73'),'referência da execução aparece mesmo sem sentido no registro próprio');
 await assert.rejects(consult(new AbortController().signal),error=>/consulta da operação demorou/.test(error.message)&&!/pode ter sido registrada/.test(error.message));
 assert.match(service.mensagemErroOperacao({kind:'timeout'}),/pode ter sido registrada/);
 h.unmount();
});

test('snapshot operacional incompleto ou com registro nulo é rejeitado antes de chegar à tela',async()=>{
 let raw;
 const service=load('src/services/operacoes.ts',{'../config/api':{apiRequest:async()=>raw},'./catalogo':{recursoId:Number}});
 const record={id:9,estado:'AGUARDANDO',versao:0,ordem:1,nome:'Teste'};
 const panel={referenciaId:73,tipo:'VIAGEM',registros:[record],contadores:{esperados:1,aguardando:1,naVan:0,naoEmbarcaram:0,desembarcados:0}};
 for(const invalid of ['erro', {...panel,registros:[null]}, {...panel,registros:[record,record]}, {...panel,contadores:{}}, {...panel,registros:[{...record,estado:'INVALIDO'}]}]){
  raw=invalid;await assert.rejects(service.consultarOperacao('VIAGEM','73',true),/Estado operacional inválido/);
 }
 raw=panel;assert.equal(await service.consultarOperacao('VIAGEM','73',true),panel);
 for(const invalid of [true,{versao:0},{...record,ordem:-1}]){
  raw=invalid;await assert.rejects(service.consultarOperacao('VIAGEM','73',false),/Estado operacional inválido/);
 }
 raw=record;assert.equal(await service.consultarOperacao('VIAGEM','73',false),record);
});
