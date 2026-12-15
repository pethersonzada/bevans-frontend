import test from 'node:test';
import assert from 'node:assert/strict';
import {criarBarreiraOperacional} from '../api/index.ts';
test('trava operacional recusa escrita pendente, falta de lease e resultado incerto',()=>{
 const b=criarBarreiraOperacional();
 assert.equal(b.hold(false),null);
 const finish=b.begin();assert.equal(b.snapshot().pending,1);assert.equal(b.hold(true),null);
 finish(true);finish(true);assert.equal(b.snapshot().pending,0);
 const release=b.hold(true);assert.equal(typeof release,'function');assert.throws(()=>b.begin(),/bloqueadas/);assert.equal(b.hold(true),null);
 release();const uncertain=b.begin();uncertain(false);assert.equal(b.snapshot().uncertain,true);assert.equal(b.hold(true),null);
});

test('congela antes da consulta, libera encerramento seguro e reconcilia incerteza só com lease oficial',()=>{const b=criarBarreiraOperacional();b.begin()(false);const g=b.prepareMaintenance();assert.ok(g);assert.throws(()=>b.begin());const safe=b.begin(true);assert.equal(g.acknowledge(true),false);safe(true);assert.equal(g.acknowledge(false),false);assert.equal(b.snapshot().uncertain,true);assert.equal(g.acknowledge(true),true);assert.equal(b.snapshot().uncertain,false);g.release();assert.equal(b.snapshot().locked,false);});
