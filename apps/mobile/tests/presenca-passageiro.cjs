const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./helpers/excursoes.cjs');
function setup({failure,commit=true,unreadable=false,mismatch=false}={}){
 let saved={status:'IDA',enderecoIda:{id:3},enderecoVolta:null};const writes=[];
 const {recursoId}=harness('src/services/catalogo.ts').mod;
 const service=harness('src/services/presencaPassageiro.ts',{extras:{
  './catalogo':{recursoId},'./passageiroHome':{fetchMinhaConfirmacao:async()=>{if(unreadable)throw Error('Rede');return mismatch?{status:'VOLTA'}:saved;}},
  '../config/api':{apiFetch:async path=>{writes.push(path);const p=new URL('https://api.test'+path).searchParams;if(commit)saved=p.get('status')==='LIMPAR'?null:{status:p.get('status'),enderecoIda:p.has('enderecoIda')?{id:Number(p.get('enderecoIda'))}:null,enderecoVolta:p.has('enderecoVolta')?{id:Number(p.get('enderecoVolta'))}:null};if(failure)throw failure;return {ok:true};},readApiError:async()=>Error('Recusado')}
 }}).mod;return {service,writes};
}
test('presença valida identidade e status antes de escrever e confere endereços por sentido',async()=>{
 const h=setup();for(const args of [['x',2,'IDA'],['1',0,'IDA'],['1',2,'INVENTADO'],['1',2,'IDA',-1]])await assert.rejects(h.service.salvarPresencaPassageiro(...args));assert.equal(h.writes.length,0);
 const saved=await h.service.salvarPresencaPassageiro('1',2,'AMBOS',3,4);assert.equal(saved.enderecoIda.id,3);assert.equal(saved.enderecoVolta.id,4);
 await h.service.salvarPresencaPassageiro('1',2,'NAO_VOU',3,4);assert.ok(!h.writes.at(-1).includes('endereco'));
});
test('limpeza exige releitura vazia e recupera timeout gravado sem repetir POST',async()=>{
 const h=setup({failure:Object.assign(Error('Timeout'),{kind:'timeout'})});assert.equal(await h.service.salvarPresencaPassageiro('1',2,'LIMPAR'),null);assert.equal(h.writes.length,1);
 const rejected=setup({failure:Object.assign(Error('Sem rede'),{kind:'network'}),commit:false});await assert.rejects(rejected.service.salvarPresencaPassageiro('1',2,'LIMPAR'),/Sem rede/);assert.equal(rejected.writes.length,1);
});
test('presença não assume sucesso quando GET falha ou retorna dados diferentes',async()=>{
 for(const options of [{unreadable:true},{mismatch:true}]){const h=setup(options);await assert.rejects(h.service.salvarPresencaPassageiro('1',2,'IDA',3),/conferir|diferente/);assert.equal(h.writes.length,1);}
});

test('resultado indeterminado é tipado e conferência explícita não repete a escrita',async()=>{
 const h=setup({unreadable:true});
 await assert.rejects(h.service.salvarPresencaPassageiro('1',2,'AMBOS',3,4),e=>e instanceof h.service.PresencaIndeterminadaError);
 assert.equal(h.writes.length,1);
 await assert.rejects(h.service.conferirPresencaPassageiro('1',2));
 assert.equal(h.writes.length,1);
 const ok=setup();
 await ok.service.salvarPresencaPassageiro('1',2,'AMBOS',3,4);
 const oficial=await ok.service.conferirPresencaPassageiro('1',2);
 assert.equal(oficial.status,'AMBOS');
 assert.equal(oficial.enderecoVolta.id,4);
 assert.equal(ok.writes.length,1);
});

test('consulta oficial distingue presença vazia de corpo ausente, inválido e HTTP 404',async()=>{
 let payload={status:'',enderecoIda:null,enderecoVolta:null},status=200,calls=0;
 const m=harness('src/services/passageiroHome.ts',{extras:{
  '../config/api':{apiFetch:async()=>{calls++;return {ok:status===200,status};},readApiJson:async()=>payload,readApiError:async()=>Error('HTTP '+status)}
 }}).mod;
 assert.equal(await m.fetchMinhaConfirmacao('1',2),null);
 for(const invalid of [null,{}, {status:'INVENTADO',enderecoIda:null,enderecoVolta:null},{status:'',enderecoIda:{id:4},enderecoVolta:null},{status:'IDA',enderecoIda:{id:0},enderecoVolta:null}]){
  payload=invalid;await assert.rejects(m.fetchMinhaConfirmacao('1',2),/formato válido/);
 }
 payload={status:'AMBOS',enderecoIda:{id:3},enderecoVolta:{id:4}};
 assert.equal((await m.fetchMinhaConfirmacao('1',2)).enderecoVolta.id,4);
 status=404;await assert.rejects(m.fetchMinhaConfirmacao('1',2),/HTTP 404/);
 const antes=calls;await assert.rejects(m.fetchMinhaConfirmacao('1&turmaId=9',2));assert.equal(calls,antes);
});
