import test from 'node:test';
import assert from 'node:assert/strict';
import {createMaintenanceCoordinator,parseLease} from '../updates/maintenance.ts';
const id='12345678-1234-1234-1234-123456789abc';
const response=(phase='PREPARACAO')=>({id,phase,serverNow:'2026-12-14T12:00:00Z',expiresAt:'2026-12-14T12:15:00Z'});
function fixture(){
 let record=null,uid='a',live=true,idle=true,net=true,held=false,cancelled=0,canCancel=true,lease=false,loseResponse=false;
 const calls=[];
 const d={session:()=>{const own=uid;return live?{uid:own,current:()=>live&&uid===own}:null;},localIdle:async()=>idle,freeze:()=>{if(held)return null;held=true;return {acknowledge:x=>held&&x,release:()=>{held=false;}}},read:async()=>record,write:async r=>{record=r;},newId:()=>id,now:()=>0,cancelNative:async()=>{cancelled++;return canCancel;},
 request:async(s,path,method)=>{calls.push([s.uid,path,method]);if(!net)throw Error('offline');if(method==='DELETE'){lease=false;return null;}if(method==='POST'&&path.endsWith('/reserva')){lease=true;if(loseResponse){net=false;throw Error('timeout');}return response();}if(!lease)throw Error('not found');return response(path.endsWith('/confirmar')?'CONFIRMACAO':'PREPARACAO');}};
 return {d,c:createMaintenanceCoordinator(d),calls,get record(){return record},get held(){return held},get cancelled(){return cancelled},get lease(){return lease},setIdle:v=>idle=v,setUid:v=>uid=v,setNet:v=>net=v,setCanCancel:v=>canCancel=v,lose:()=>loseResponse=true};
}
test('lease validada por ID, fase, tempo servidor e latência, sem usar relógio de parede do cliente',()=>{
 assert.deepEqual(parseLease(response(),id,'PREPARACAO',1000),{id,validForMs:894000});
 assert.throws(()=>parseLease(response(),id,'CONFIRMACAO',0));
 assert.throws(()=>parseLease(response(),id,'PREPARACAO',800000));
 assert.throws(()=>parseLease({...response(),id:'wrong'},id,null,0));
});
test('reserva, confirmação e liberação só depois de terminal Android',async()=>{
 const x=fixture();const g=await x.c.acquire();assert.equal(g.id,id);assert.ok(x.held&&x.lease);
 assert.equal((await x.c.confirm(id)).id,id);
 await x.c.reconcile({sessionId:1,leaseId:id,state:'awaiting_confirmation'});assert.equal(x.cancelled,0);assert.ok(x.lease);
 await x.c.reconcile({sessionId:-1,state:'idle'});assert.equal(x.lease,false);assert.equal(x.record,null);assert.equal(x.held,false);
});
test('GPS ou navegação impede reserva; operação que aparece após reserva impede confirmação',async()=>{
 const x=fixture();x.setIdle(false);assert.equal(await x.c.acquire(),null);assert.equal(x.calls.length,0);
 x.setIdle(true);await x.c.acquire();x.setIdle(false);assert.equal(await x.c.confirm(id),null);await x.c.reconcile({sessionId:1,leaseId:id,state:'pending'});assert.equal(x.cancelled,1);assert.equal(x.lease,false);
});
test('resposta perdida, rede indisponível, registro persiste e é reconciliado ao voltar',async()=>{
 const x=fixture();x.lose();assert.equal(await x.c.acquire(),null);assert.ok(x.lease&&x.record);assert.equal(x.held,false);
 x.setNet(true);await x.c.reconcile({sessionId:-1,state:'idle'});assert.equal(x.lease,false);assert.equal(x.record,null);
});
test('troca de conta ou processo reiniciado cancela sessão; nunca usa nova conta para cancelar reserva antiga',async()=>{
 const x=fixture();await x.c.acquire();x.setUid('b');await x.c.reconcile({sessionId:1,leaseId:id,state:'pending'});assert.equal(x.cancelled,1);assert.equal(x.calls.some(([uid,,method])=>uid==='b'&&method==='DELETE'),false);
 const y=fixture();await y.c.acquire();const restarted=createMaintenanceCoordinator(y.d);await restarted.reconcile({sessionId:1,leaseId:id,state:'pending'});assert.equal(y.cancelled,1);assert.equal(y.lease,false);
});
test('cancelamento não confirmado mantém reserva; não confunde falha com terminal',async()=>{
 const x=fixture();await x.c.acquire();x.setNet(false);x.setCanCancel(false);await x.c.reconcile({sessionId:1,leaseId:id,state:'pending'});assert.equal(x.cancelled,1);assert.ok(x.lease&&x.record&&x.held);
 x.setNet(true);await x.c.reconcile({sessionId:-1,state:'idle'});assert.equal(x.lease,false);assert.equal(x.held,false);
});
test('explica bloqueio local e indisponibilidade ou conflito da reserva sem liberar instalação',async()=>{
 const local=fixture();local.setIdle(false);assert.equal(await local.c.acquire(),null);assert.match(local.c.failureReason(),/viagens e navegação/);assert.equal(local.calls.length,0);
 for(const status of [409,500]){
  const x=fixture(),original=x.d.request;x.d.request=async(s,path,method,...args)=>{if(method==='POST')throw Object.assign(new Error('erro'),{status});return original(s,path,method,...args);};
  assert.equal(await x.c.acquire(),null);assert.match(x.c.failureReason(),status===409?/viagem ou operação/:/servidor/);assert.equal(x.held,false);
 }
});
