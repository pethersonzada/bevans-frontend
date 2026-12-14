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
