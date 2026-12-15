const {test}=require('node:test'),assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');
const servicePath='src/services/alteracaoViagem.ts';
const pedido={id:8,nome:'Pessoa teste',enderecoId:2,enderecoNome:'Casa',estado:'PENDENTE',criadaEm:'2026-12-01',novoPassageiro:true};
test('pedido de alteração usa execução e endereço explícitos; não grava presença diretamente',async()=>{
 const calls=[];
 const s=load(servicePath,{'./catalogo':{recursoId:id=>{const n=Number(id);if(!Number.isSafeInteger(n)||n<=0)throw Error('id inválido');return n;}},'../config/api':{apiRequest:async(path,opts)=>{calls.push({path,opts});return pedido;}}});
 await assert.rejects(s.solicitarAlteracao(0,2));
 assert.equal(calls.length,0);
 assert.equal((await s.solicitarAlteracao(42,2)).estado,'PENDENTE');
 assert.equal(calls[0].path,'/operacoes/VIAGEM/42/minha/alteracao');
 assert.deepEqual(JSON.parse(calls[0].opts.body),{enderecoId:2});
 await s.decidirAlteracao(42,8,true);assert.deepEqual(JSON.parse(calls[1].opts.body),{aprovar:true});
 await s.cancelarAlteracao(42,8);assert.equal(calls[2].opts.method,'DELETE');
});
test('API antiga ou resposta divergente não assume aprovação',async()=>{
 const mocks={'./catalogo':{recursoId:Number},'../config/api':{apiRequest:async()=>{throw Object.assign(Error('404'),{status:404});}}};
 assert.equal(await load(servicePath,mocks).consultarMinhaAlteracao(42),null);
 mocks['../config/api'].apiRequest=async()=>({...pedido,estado:'APROVADA'});
 await assert.rejects(load(servicePath,mocks).solicitarAlteracao(42,2),/corresponde/);
});

test('planejamento da volta usa endpoint separado e confere confirmação oficial',async()=>{
 const calls=[];
 const s=load(servicePath,{'./catalogo':{recursoId:Number},'../config/api':{apiRequest:async(path,opts)=>{calls.push({path,opts});return opts.method==='PUT'?null:{habilitada:false,sentido:'IDA',podePlanejarVolta:true,enderecoVoltaPlanejadoId:2};}}});
 await s.planejarVoltaDuranteIda(42,2);
 assert.equal(calls[0].path,'/operacoes/VIAGEM/42/minha/planejar-volta');assert.deepEqual(JSON.parse(calls[0].opts.body),{enderecoId:2});
 assert.equal(calls[1].path,'/operacoes/VIAGEM/42/minha/alteracao');
});

test('revogação solicita separadamente e exige confirmação explícita de ausência na decisão',async()=>{
 const calls=[];
 const s=load(servicePath,{'./catalogo':{recursoId:Number},'../config/api':{apiRequest:async(path,opts)=>{calls.push({path,opts});return {...pedido,cancelamento:true,novoPassageiro:false};}}});
 assert.equal((await s.solicitarCancelamentoPresenca(42)).cancelamento,true);
 assert.equal(calls[0].path,'/operacoes/VIAGEM/42/minha/cancelar-presenca');assert.equal(calls[0].opts.method,'POST');
 await s.decidirAlteracao(42,8,true,true);assert.deepEqual(JSON.parse(calls[1].opts.body),{aprovar:true,confirmouAusencia:true});
 await s.decidirAlteracao(42,8,false,true);assert.deepEqual(JSON.parse(calls[2].opts.body),{aprovar:false});
 await assert.rejects(s.solicitarAlteracao(42,2),/corresponde/);
});
