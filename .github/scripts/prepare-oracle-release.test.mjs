import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {localIdentity,verifyLocalIdentity,approvePair,validatePublicationInputs} from './prepare-oracle-release.mjs';
test('identidade local deriva do checkout limpo e não inventa CI',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bevans-oracle-test-'));
 try{
  const git=(...args)=>execFileSync('git',args,{cwd:dir,stdio:['ignore','pipe','ignore']});
  git('init');git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','--allow-empty','-m','fixture');
  const sha=git('rev-parse','HEAD').toString().trim(),{publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const id=localIdentity(dir,sha,'experimental',publicKey);
  assert.equal(id.buildOrigin,'oracle-vm');assert.equal(id.commitSha,sha);assert.equal(id.buildRunId,undefined);
  assert.throws(()=>localIdentity(dir,'0'.repeat(40),'experimental',publicKey));
  assert.throws(()=>verifyLocalIdentity({...id,buildRunId:'1'},id));
  assert.throws(()=>verifyLocalIdentity({...id,channel:'stable'},id));
  verifyLocalIdentity(id,id);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('aprovação liga exatamente o par e rejeita campos CI',()=>{
 const a={buildOrigin:'oracle-vm',sha:'a'.repeat(40),arm64Sha256:'b'.repeat(64),universalSha256:'c'.repeat(64)};
 approvePair(a,{...a});
 assert.throws(()=>approvePair(a,{...a,arm64Sha256:'d'.repeat(64)}));
 assert.throws(()=>approvePair(a,{...a,runId:'1'}));
});

test('a preparação exige confirmação e parâmetros de publicação válidos',()=>{
 validatePublicationInputs('PUBLICAR','experimental','1.0.5','6');
 validatePublicationInputs('PUBLICAR','stable','1.0.5','6');
 for(const args of [['','experimental','1.0.5','6'],['PUBLICAR','outro','1.0.5','6'],['PUBLICAR','stable','1.0.5-beta.1','6'],['PUBLICAR','stable','1.0.5','0'],['PUBLICAR','stable','1.0.5','2147483648']])assert.throws(()=>validatePublicationInputs(...args));
});
