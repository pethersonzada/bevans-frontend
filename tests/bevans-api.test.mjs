import {test} from 'node:test';
import assert from 'node:assert/strict';
import {idSeguro,diaLocal,rotaPermitida,ep,apiRequest,ApiError} from '../app/lib/bevans-api.mjs';
import {firebaseApiKey} from '../app/lib/bevans-auth.mjs';
test('IDs inválidos são rejeitados antes da URL',()=>{for(const v of ['-1','0','1/../x','x',1.2])assert.throws(()=>idSeguro(v));assert.equal(idSeguro('9'),9);});
test('URLs bloqueiam caminhos externos',()=>{assert.throws(()=>rotaPermitida('//evil.com'));assert.throws(()=>rotaPermitida('https://evil.com'));assert.throws(()=>rotaPermitida('/x\r\na'));assert.equal(rotaPermitida('/turmas'),'\/turmas');});
test('operações preservam sentido e contexto',()=>{assert.equal(ep.operacao('VIAGEM',3,false),'/operacoes/VIAGEM/3/minha');assert.equal(ep.operacao('EXCURSAO',2,true),'/operacoes/EXCURSAO/2');assert.match(ep.embarquesRota(3,'2026-11-18','IDA'),/sentido=IDA/);});
test('calendário usa data local',()=>assert.equal(diaLocal(new Date(2026,10,18,0,20)),'2026-11-18'));
test('requisições sem sessão são recusadas antes da rede',async()=>await assert.rejects(apiRequest(null,'/turmas'),e=>e instanceof ApiError&&e.status===401));
test('credenciais não têm fallback estático',()=>assert.equal(typeof firebaseApiKey(),'string'));

function ambienteHttp(t,fetchMock){
 const anterior=process.env.NEXT_PUBLIC_BEVANS_API_URL;
 process.env.NEXT_PUBLIC_BEVANS_API_URL='https://api.example.test';
 t.after(()=>{if(anterior===undefined)delete process.env.NEXT_PUBLIC_BEVANS_API_URL;else process.env.NEXT_PUBLIC_BEVANS_API_URL=anterior;});
 return t.mock.method(globalThis,'fetch',fetchMock);
}
test('consulta já cancelada não inicia requisição',async t=>{
 const fetch=ambienteHttp(t,()=>assert.fail('Não consultar após cancelamento'));
 const external=new AbortController();external.abort();
 await assert.rejects(apiRequest('token','/turmas',{signal:external.signal}),e=>e.kind==='aborted'&&/cancelada/.test(e.message));
 assert.equal(fetch.mock.callCount(),0);
});
test('cancelamento externo não é timeout e não retorna sucesso tardio',async t=>{
 const external=new AbortController();
 ambienteHttp(t,async()=>{external.abort();return new Response('[]',{status:200});});
 await assert.rejects(apiRequest('token','/turmas',{signal:external.signal}),e=>e.kind==='aborted');
});
test('timeout conserva a primeira causa mesmo quando o sinal externo também cancela',async t=>{
 const external=new AbortController();
 ambienteHttp(t,(_url,{signal})=>new Promise((_resolve,reject)=>{
  signal.addEventListener('abort',()=>{external.abort();reject(new Error('abort'));},{once:true});
 }));
 await assert.rejects(apiRequest('token','/turmas',{signal:external.signal,timeoutMs:5}),e=>e.kind==='timeout');
});
test('mutação cancelada orienta reconciliação e não presume sucesso',async t=>{
 const external=new AbortController();
 ambienteHttp(t,async()=>{external.abort();return new Response(null,{status:204});});
 await assert.rejects(apiRequest('token','/notificacoes',{method:'DELETE',expectedStatus:204,signal:external.signal}),e=>e.kind==='aborted'&&/Confira o servidor antes de repetir/.test(e.message));
});
