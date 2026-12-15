import test from 'node:test';
import assert from 'node:assert/strict';
import {idSeguro,paginaValida,itensPagina,registroBaseValido,estadoViagemValido} from '../types/validation.ts';
import {urlApi,requisitarHTTP,executarComCancelamento,interpretarErroHTTP} from '../api/index.ts';
import {criarRenovacaoToken,limparTokens} from '../auth/index.ts';
import {createPositionSender,criarAmostraPosicao,amostraFisicaPublicavel,caminhoPosicao} from '../tracking/index.ts';

test('contratos rejeitam IDs, páginas, registros e viagens inválidos',()=>{
 for(const v of [0,-1,1.5,'01','1/2',true,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>idSeguro(v));
 assert.equal(idSeguro('42'),42);
 const p={itens:[{id:1}],total:1,pagina:0,tamanho:20,totalPaginas:1};
 assert.deepEqual(itensPagina(p),paginaValida(p).itens);
 assert.throws(()=>paginaValida({...p,total:-1}));
 assert.equal(registroBaseValido({id:1,versao:2,estado:'EMBARCADO'}),true);
 assert.equal(registroBaseValido({id:1,versao:2,estado:'INVENTADO'}),false);
 assert.equal(estadoViagemValido({status:'ATIVA',viagemId:42}),true);
 assert.equal(estadoViagemValido({status:'ATIVA'}),false);
 assert.equal(caminhoPosicao('EXCURSAO',42),'/execucoes-excursao/42/localizacao');
 assert.throws(()=>caminhoPosicao('OUTRO',42));
});
test('transporte não permite fuga de origem, traversal ou redirecionamento de credenciais',async()=>{
 for(const path of ['//evil.invalid','/../x','/x/%2e%2e/y','/x/%252f','/\\evil.invalid','/x#fragmento','/x\r\ny'])assert.throws(()=>urlApi('https://api.invalid',path));
 const calls=[];
 const response=await requisitarHTTP(async(url,opt)=>{calls.push({url,opt});return new Response('{}',{status:409});},'https://api.invalid/base','/viagens/42?x=1',{method:'PUT',headers:{Authorization:'indevido'}},'synthetic');
 assert.equal(response.status,409);assert.equal(calls.length,1);
 assert.equal(calls[0].url,'https://api.invalid/base/viagens/42?x=1');assert.equal(calls[0].opt.redirect,'error');
 assert.equal(calls[0].opt.headers.get('Authorization'),'Bearer synthetic');
 for(const status of [401,403,409,429])assert.equal(interpretarErroHTTP(status,'{"codigo":"SINTETICO","erro":"fixture"}').status,status);
 assert.equal(interpretarErroHTTP(401,'{"codigo":"ID_TOKEN_EXPIRED"}').code,'ID_TOKEN_EXPIRED');
 assert.equal(interpretarErroHTTP(403,'Sem permissão').message,'Sem permissão');
 assert.equal(interpretarErroHTTP(502,'<html>proxy</html>','Falha').message,'Falha');
 assert.equal(interpretarErroHTTP(502,'Authorization: secret','Falha').message,'Falha');
});
test('timeout e cancelamento externo descartam sucesso tardio e não repetem escrita',async()=>{
 for(const cause of ['aborted','timeout']){
  const external=new AbortController(),gate=Promise.withResolvers();let calls=0;
  const task=executarComCancelamento(async()=>{calls++;return gate.promise;},{timeoutMs:cause==='timeout'?5:1000,signals:[external.signal],erro:kind=>Error(kind)});
  await Promise.resolve();
  if(cause==='aborted')external.abort();
  await assert.rejects(task,new RegExp(cause));gate.resolve('tardio');assert.equal(calls,1);
 }
});
test('renovação concorrente e 401 tardio compartilham uma geração',async()=>{
 let agora=10000,forcadas=0;const gate=Promise.withResolvers();
 const s={owner:{uid:'fixture',getIdToken:async force=>{if(force){forcadas++;return gate.promise;}return 'antigo';}},version:0};
 let vigente=true;
 const motor=criarRenovacaoToken(()=>{if(!vigente)throw Error('sessao');},(_,e)=>{throw e;},()=>agora);
 const original=await motor.readToken(s);
 const tasks=Array.from({length:10},()=>motor.refreshToken(s,original));await Promise.resolve();
 assert.equal(forcadas,1);gate.resolve('novo');await Promise.all(tasks);
 assert.equal((await motor.refreshToken(s,original)).token,'novo');assert.equal(forcadas,1);
 vigente=false;limparTokens(s);await assert.rejects(motor.readToken(s),/sessao/);
});
test('rastreamento não repete amostra, não enfileira offline e descarta resposta de viagem encerrada',async()=>{
 let agora=100000,envios=0;const ctx={userId:'a',viagemId:42,online:true,active:true,mounted:true};
 const gate=Promise.withResolvers();
 const sender=createPositionSender('a',()=>ctx,async()=>{envios++;if(envios===2)await gate.promise;},()=>agora);
 const p={latitude:-8,longitude:-35,precisao:5,observadoEm:new Date(agora).toISOString(),velocidade:3};
 assert.equal(await sender.send(p),true);agora+=5001;assert.equal(await sender.send(p),false);
 ctx.online=false;assert.equal(await sender.send({...p,observadoEm:new Date(agora).toISOString()}),false);
 ctx.online=true;const pending=sender.send({...p,observadoEm:new Date(agora).toISOString()});
 ctx.active=false;sender.cancel();gate.resolve();assert.equal(await pending,false);
 assert.equal(await sender.send({...p,observadoEm:new Date(agora).toISOString()}),false);assert.equal(envios,2);
 assert.equal(amostraFisicaPublicavel({ponto:{latitude:-8,longitude:-35},instante:agora-5000,precisao:5},agora),false);
 assert.equal(amostraFisicaPublicavel({ponto:{latitude:-8,longitude:-35},instante:agora,precisao:36},agora),false);
 assert.deepEqual(criarAmostraPosicao({...p,velocidade:-1},'synthetic',Date.parse(p.observadoEm)),{amostraId:'synthetic',latitude:-8,longitude:-35,precisao:5,observadoEm:p.observadoEm});
});

test('cancelamento de observação não cria cooldown fictício e não autoriza amostra repetida',async()=>{
 let agora=100000,envios=0;const ctx={userId:'a',viagemId:42,online:true,active:true,mounted:true};
 const sender=createPositionSender('a',()=>ctx,async()=>{envios++;},()=>agora);
 const p={latitude:-8,longitude:-35,precisao:5,observadoEm:new Date(agora).toISOString()};
 assert.equal(await sender.send(p),true);
 agora+=10000;ctx.online=false;sender.cancel();ctx.online=true;
 assert.equal(await sender.send(p),false);
 assert.equal(await sender.send({...p,observadoEm:new Date(agora).toISOString()}),true);
 assert.equal(envios,2);
});

test('erros textuais e JSON não expõem metadados privados nem códigos arbitrários',()=>{
 for(const privateText of ['Authorization: Bearer synthetic-secret','email: pessoa@example.invalid','telefone: 81999999999','CPF: 123.456.789-00','latitude: -8','endereço: Rua Sintética','eyJhbGciOiJIUzI1NiJ9.fixture.signature','<html>proxy</html>']){
  for(const raw of [privateText,JSON.stringify({erro:privateText,codigo:privateText})]){
   const result=interpretarErroHTTP(403,raw,'Falha');assert.equal(result.message,'Falha');assert.equal(result.code,undefined);
  }
 }
 assert.deepEqual(interpretarErroHTTP(401,JSON.stringify({erro:'Sessão expirada',codigo:'ID_TOKEN_EXPIRED'})),{status:401,message:'Sessão expirada',code:'ID_TOKEN_EXPIRED'});
});
test('transporte rejeita resposta redirecionada e não envia cookies',async()=>{
 for(const status of [301,302,303,307,308]){
  let calls=0;
  await assert.rejects(requisitarHTTP(async(_,o)=>{calls++;assert.equal(o.credentials,'omit');assert.equal(o.redirect,'error');return new Response(null,{status,headers:{Location:'https://other.invalid'}});},'https://api.invalid','/private',{method:'DELETE'},'fixture'),/Redirecionamento/);
  assert.equal(calls,1);
 }
});
test('publicação física rejeita metadados ausentes, expirados, futuros e precisão inválida',async()=>{
 const now=100000,p={latitude:-8,longitude:-35,precisao:5,observadoEm:new Date(now).toISOString()};
 const sender=createPositionSender('a',()=>({userId:'a',viagemId:1,online:true,active:true,mounted:true}),async()=>assert.fail('envio indevido'),()=>now);
 for(const point of [{latitude:-8,longitude:-35},{...p,precisao:0},{...p,precisao:36},{...p,observadoEm:new Date(now-5000).toISOString()},{...p,observadoEm:new Date(now+1001).toISOString()}]){
  assert.equal(await sender.send(point),false);assert.throws(()=>criarAmostraPosicao(point,'fixture',now),/Amostra GPS/);
 }
});
