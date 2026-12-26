import test from 'node:test';
import assert from 'node:assert/strict';
import {createUpdateController} from '../updates/controller.ts';
import {CERT,PACKAGE,ABIS,privateArtifactPath} from '../updates/index.ts';
const m={schema:2,channel:'stable',packageName:PACKAGE,certificateSha256:CERT,versionName:'1.1.0',versionCode:12,commitSha:'a'.repeat(40),releasedAt:'2026-12-14T12:00:00.000Z',runtimeId:'b'.repeat(64),minAndroidSdk:28,minInstalledVersionCode:1,notes:'Fixture',artifacts:['arm64','universal'].map(variant=>({variant,abis:[...ABIS[variant]],url:privateArtifactPath('stable',12,variant),bytes:1000,sha256:'c'.repeat(64)}))};
const native=(overrides={})=>{let calls=0,cancels=0;return {get calls(){return calls},get cancels(){return cancels},installed:async()=>({configured:true,versionCode:11,versionName:'1.0.0',packageName:PACKAGE,certificateSha256:CERT,androidSdk:35,abis:['arm64-v8a']}),consultar:async()=>{calls++;return JSON.stringify(m)},baixar:async()=>({bytes:1000,sha256:m.artifacts[0].sha256,packageName:PACKAGE,certificateSha256:CERT,versionCode:12,versionName:'1.1.0'}),cancelar(){cancels++},addListener:()=>({remove(){}}),...overrides}};
test('atualizador consulta com limite, prepara APK e nunca lança instalador',async()=>{
 const n=native(),c=createUpdateController(n,()=>123456);
 c.session('a');await c.check();await c.check();assert.equal(n.calls,1);assert.equal(c.snapshot().decision.state,'available');
 await c.download();assert.equal(c.snapshot().phase,'ready');assert.equal(c.snapshot().progress,1);
 await c.install();assert.match(c.snapshot().message,/Baixe a atualização/);await c.check();assert.equal(n.calls,1);
 c.cancel();assert.equal(c.snapshot().phase,'idle');assert.equal(c.snapshot().manifest,null);
});
test('troca de conta durante download descarta resposta tardia e cancela arquivo',async()=>{
 let complete,started;const begin=new Promise(r=>started=r);
 const n=native({baixar:()=>{started();return new Promise(r=>complete=r);}}),c=createUpdateController(n);
 c.session('a');await c.check();const work=c.download();await begin;c.session('b');complete({bytes:1000,sha256:m.artifacts[0].sha256,packageName:PACKAGE,certificateSha256:CERT,versionCode:12,versionName:'1.1.0'});await work;
 assert.equal(c.snapshot().phase,'idle');assert.equal(c.snapshot().manifest,null);assert.ok(n.cancels>=2);
});
test('armazenamento insuficiente, conexão interrompida e APK divergente limpam decisão e permitem nova verificação',async()=>{
 for(const fail of [async()=>{throw Error('Armazenamento insuficiente.')},async()=>{throw Error('network')},async()=>({bytes:1,sha256:'wrong'})]){
  const n=native({baixar:fail}),c=createUpdateController(n);await c.check();await c.download();assert.equal(c.snapshot().phase,'error');assert.equal(c.snapshot().decision,null);await c.check(true);assert.equal(c.snapshot().decision.state,'available');
 }
});

test('instalação e confirmação exigem lease, permissão e ação explícita; pendência não é sucesso',async()=>{
 let prepared=0,confirmed=0,cancelled=0,allowed=false,permission=false,sessionId=-1;
 const id='12345678-1234-1234-1234-123456789abc',proof={id,validForMs:600000};
 const n=native({installStatus:async()=>({state:sessionId<0?'idle':'pending',sessionId,leaseId:id,canConfirm:sessionId>=0,permission,history:'[]'}),prepareInstall:async(variant,lease,ttl)=>{assert.equal(variant,'arm64');assert.equal(lease,id);assert.equal(ttl,600000);sessionId=1;return ++prepared;},confirmInstall:async(lease)=>{assert.equal(lease,id);confirmed++;return true;},cancelInstall:async()=>{cancelled++;return false;}});
 const m={acquire:async()=>allowed?proof:null,confirm:async()=>allowed?proof:null,reconcile:async()=>{}};
 const c=createUpdateController(n,Date.now,m);await c.check();await c.download();
 await c.install();assert.equal(prepared,0);assert.match(c.snapshot().message,/Autorize/);
 permission=true;await c.install();assert.equal(prepared,0);assert.match(c.snapshot().message,/bloqueada/);
 allowed=true;await c.install();assert.equal(prepared,1);assert.equal(c.snapshot().installation.state,'pending');
 allowed=false;await c.confirm();assert.equal(confirmed,0);
 allowed=true;await c.confirm();assert.equal(confirmed,1);
 await c.cancelInstallation();assert.equal(cancelled,2);assert.match(c.snapshot().message,/pendente/);
});
test('Wi-Fi opcional nunca inicia download em rede tarifada e canal diferente é recusado',async()=>{
 let downloads=0,connected=false,channel='stable';
 const n=native({wifi:async()=>connected,preferencias:async()=>({channel,wifiAuto:true}),preferir:async(v)=>{channel=v;return true;},baixar:async()=>{downloads++;throw Error('interrompido');}});
 const c=createUpdateController(n);await c.preferences();await c.check();await c.auto();assert.equal(downloads,0);
 connected=true;await c.auto();assert.equal(downloads,1);await c.prefer('experimental',true);await c.check(true);assert.equal(c.snapshot().phase,'error');assert.equal(c.snapshot().decision,null);
});


test('falha de consulta permite nova tentativa após 15 minutos sem flood em foreground',async()=>{
 let clock=1000000,calls=0;const n=native({consultar:async()=>{calls++;if(calls===1)throw Error('network');return JSON.stringify(m);}}),c=createUpdateController(n,()=>clock);
 c.session('a');await c.check();assert.equal(c.snapshot().phase,'error');
 clock+=14*60*1000;await c.check();assert.equal(calls,1);
 clock+=60*1000;await c.check();assert.equal(calls,2);assert.equal(c.snapshot().decision.state,'available');
 clock+=15*60*1000;await c.check();assert.equal(calls,2);
});

test('preferência rejeitada pelo nativo não troca canal nem perde manifesto',async()=>{
 const c=createUpdateController(native({preferir:async()=>false}));
 await c.check();await c.prefer('experimental',true);
 assert.equal(c.snapshot().channel,'stable');assert.equal(c.snapshot().decision.state,'available');
 assert.match(c.snapshot().message,/Não foi possível/);
});
test('não altera canal nem descarta APK durante sessão de instalação pendente',async()=>{
 let writes=0;const c=createUpdateController(native({preferir:async()=>{writes++;return true;},descartar:async()=>{writes++;return true;},installStatus:async()=>({state:'pending',sessionId:42,permission:true,canConfirm:true,history:'[]'})}));
 await c.reconcile();await c.prefer('experimental',true);await c.discard();
 assert.equal(writes,0);assert.equal(c.snapshot().installation.sessionId,42);
});
test('resultado de descarte de conta anterior não modifica nova sessão',async()=>{
 let finish,started;const begin=new Promise(r=>started=r);
 const c=createUpdateController(native({descartar:()=>{started();return new Promise(r=>finish=r);}}));
 c.session('a');const work=c.discard();await begin;c.session('b');finish(true);await work;
 assert.equal(c.snapshot().message,'');
});
test('falha na consulta de Wi-Fi não quebra monitor automático',async()=>{
 const c=createUpdateController(native({preferencias:async()=>({channel:'stable',wifiAuto:true}),wifi:async()=>{throw Error('network');}}));
 await c.preferences();await c.check();await c.auto();assert.equal(c.snapshot().decision.state,'available');
});
test('consulta Wi-Fi de sessão anterior não inicia download na conta nova',async()=>{
 let finish,started,downloads=0;const begin=new Promise(r=>started=r);
 const c=createUpdateController(native({preferencias:async()=>({channel:'stable',wifiAuto:true}),wifi:()=>{started();return new Promise(r=>finish=r);},baixar:async()=>{downloads++;throw Error('unexpected');}}));
 c.session('a');await c.preferences();await c.check();const work=c.auto();await begin;
 c.session('b');await c.preferences();await c.check();finish(true);await work;assert.equal(downloads,0);
});

test('controlador recusa manifesto legado schema 1 e não libera APK público',async()=>{
 const legacy={...m,schema:1};
 const c=createUpdateController(native({consultar:async()=>JSON.stringify(legacy)}));
 await c.check();
 assert.equal(c.snapshot().phase,'error');
 assert.equal(c.snapshot().decision,null);
 assert.equal(c.snapshot().manifest,null);
});

test('controlador recusa caminhos externos e canais trocados antes de permitir download',async()=>{
 for(const candidate of [
  {...m,artifacts:[{...m.artifacts[0],url:'https://github.com/example/releases/download/app.apk'},m.artifacts[1]]},
  {...m,artifacts:[{...m.artifacts[0],url:'//evil.invalid/app.apk'},m.artifacts[1]]},
  {...m,channel:'experimental'},
 ]){
  let downloads=0;
  const c=createUpdateController(native({consultar:async()=>JSON.stringify(candidate),baixar:async()=>{downloads++;throw Error('download indevido');}}));
  await c.check();
  assert.equal(c.snapshot().phase,'error');
  assert.equal(c.snapshot().decision,null);
  await c.download();
  assert.equal(downloads,0);
 }
});
test('preparação comunica atividade e termina sem iniciar instalação se reserva falhar',async()=>{
 let finish; const awaiting=new Promise(r=>finish=r);let prepared=0;
 const n=native({installStatus:async()=>({state:'idle',sessionId:-1,canConfirm:false,permission:true,history:'[]'}),prepareInstall:async()=>{prepared++;return 1;}});
 const c=createUpdateController(n,Date.now,{acquire:()=>awaiting,reconcile:async()=>{},confirm:async()=>null});
 await c.check();await c.download();const install=c.install();await new Promise(r=>setImmediate(r));
 assert.equal(c.snapshot().operation,'install');assert.match(c.snapshot().message,/Verificando/);
 finish(null);await install;assert.equal(c.snapshot().operation,null);assert.match(c.snapshot().message,/segurança operacional/);assert.equal(prepared,0);
});
test('pausa não retoma sozinha e mantém progresso até o cancelamento terminar',async()=>{
 let fail,started,listener;const begin=new Promise(r=>started=r);
 const n=native({addListener:(_name,fn)=>{listener=fn;return {remove(){}}},baixar:()=>{started();return new Promise((_,reject)=>fail=reject);},wifi:async()=>true,preferencias:async()=>({channel:'stable',wifiAuto:true})});
 const c=createUpdateController(n);await c.preferences();await c.check();const work=c.download();await begin;listener({bytes:500,total:1000});c.cancel();assert.equal(c.snapshot().phase,'paused');assert.equal(c.snapshot().progress,.5);assert.equal(c.snapshot().operation,'pausing');
 fail(Error('cancelado'));await work;assert.equal(c.snapshot().operation,null);await c.check();await c.auto();assert.equal(c.snapshot().phase,'paused');assert.equal(n.calls,1);
});
