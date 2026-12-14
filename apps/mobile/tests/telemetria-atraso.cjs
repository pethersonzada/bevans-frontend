const {test}=require('node:test'),assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');

for(const failure of [false,true])test(`GPS aguarda cinco segundos após envio demorado ${failure?'recusado':'confirmado'}, sem reenviar amostras puladas`,async()=>{
 let now=10000,finish,calls=0;
 const m=load('src/services/telemetria.ts',{'./viagens':{enviarPosicaoVan:()=>{
  calls++;
  if(calls===1)return new Promise((resolve,reject)=>{finish=()=>failure?reject(Error('rede')):resolve();});
  return Promise.resolve();
 }}},{Date:class extends Date{static now(){return now;}}});
 const context={userId:'1',viagemId:10,online:true,active:true,mounted:true};
 const sender=m.createPositionSender('1',()=>context),point={latitude:-8,longitude:-35,precisao:5,observadoEm:new Date(now).toISOString()};
 const first=sender.send({...point,observadoEm:new Date(now).toISOString()});now=30000;
 assert.equal(await sender.send({...point,observadoEm:new Date(now).toISOString()}),false,'requisição em andamento bloqueia concorrência');
 finish();
 if(failure)await assert.rejects(first,/rede/);else assert.equal(await first,true);
 assert.equal(await sender.send({...point,observadoEm:new Date(now).toISOString()}),false,'resposta tardia não libera uma rajada imediata');
 now+=4999;assert.equal(await sender.send({...point,observadoEm:new Date(now).toISOString()}),false);
 assert.equal(calls,1);
 now++;assert.equal(await sender.send({...point,latitude:-8.1,observadoEm:new Date(now).toISOString()}),true);
 assert.equal(calls,2);
});

test('telemetria retoma após recuo do relógio sem fila nem rajada',async()=>{
 let now=100000,envios=0;
 const m=load('src/services/telemetria.ts',{'./viagens':{enviarPosicaoVan:async()=>{envios++;}}},{Date:class extends Date{static now(){return now;}}});
 const ctx={userId:'1',viagemId:10,online:true,active:true,mounted:true};
 const sender=m.createPositionSender('1',()=>ctx);
 assert.equal(await sender.send({latitude:-8,longitude:-35,precisao:5,observadoEm:new Date(now).toISOString()}),true);
 now-=60000;
 assert.equal(await sender.send({latitude:-8.0001,longitude:-35,precisao:5,observadoEm:new Date(now).toISOString()}),true);
 now+=1000;
 assert.equal(await sender.send({latitude:-8.0002,longitude:-35,precisao:5,observadoEm:new Date(now).toISOString()}),false);
 assert.equal(envios,2);
});
