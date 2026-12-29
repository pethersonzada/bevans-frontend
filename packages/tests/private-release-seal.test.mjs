import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('private release artifacts: authenticated encryption rejects tampering, substitution and wrong key',()=>{
 const root=mkdtempSync(join(tmpdir(),'bevans-seal-'));
 try{
  const key=generateKeyPairSync('rsa',{modulusLength:2048});
  const env={...process.env,BEVANS_TRANSFER_PUBLIC_PEM:key.publicKey.export({type:'spki',format:'pem'}),BEVANS_TRANSFER_PRIVATE_PEM:key.privateKey.export({type:'pkcs8',format:'pem'})};
  const source=join(root,'source'),encrypted=join(root,'encrypted'),out=join(root,'out');
  mkdirSync(source);
  const name='bevans-arm64.apk',other='bevans-universal.apk',bytes=randomBytes(131073);
  writeFileSync(join(source,name),bytes);
  const script=fileURLToPath(new URL('../../.github/scripts/release-seal.mjs',import.meta.url));
  const run=(args,custom=env)=>spawnSync(process.execPath,[script,...args],{env:custom,encoding:'utf8'});
  assert.equal(run(['seal',source,encrypted,name]).status,0);
  const sealed=readFileSync(join(encrypted,name+'.enc'));
  assert.notDeepEqual(sealed,bytes);
  assert.equal(run(['open',encrypted,out,name]).status,0);
  assert.deepEqual(readFileSync(join(out,name)),bytes);
  copyFileSync(join(encrypted,name+'.enc'),join(encrypted,other+'.enc'));
  assert.notEqual(run(['open',encrypted,out,other]).status,0);
  assert.equal(existsSync(join(out,other)),false);
  const wrong=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
  const rejected=join(root,'rejected');
  assert.notEqual(run(['open',encrypted,rejected,name],{...env,BEVANS_TRANSFER_PRIVATE_PEM:wrong}).status,0);
  assert.equal(existsSync(join(rejected,name)),false);
  sealed[sealed.length-17]^=1;writeFileSync(join(encrypted,name+'.enc'),sealed);
  assert.notEqual(run(['open',encrypted,rejected,name]).status,0);
  assert.equal(existsSync(join(rejected,name)),false);
  assert.equal(existsSync(join(rejected,name+'.tmp')),false);
  assert.notEqual(run(['seal',source,encrypted,'../escape.apk']).status,0);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('Actions prepara somente artefatos criptografados e a VM mantém a distribuição',()=>{
 for(const name of ['android-preview.yml','android-release-pair.yml']){
  const workflow=fileURLToPath(new URL('../../.github/workflows/'+name,import.meta.url));
  assert.equal(existsSync(workflow),false,name);
 }
 const workflow=readFileSync(fileURLToPath(new URL('../../.github/workflows/bevans-update-release.yml',import.meta.url)),'utf8');
 assert.match(workflow,/workflow_dispatch:/);
 assert.match(workflow,/confirmation:[\s\S]*?channel:[\s\S]*?version_name:[\s\S]*?version_code:/);
 assert.match(workflow,/test "\$CONFIRMATION" = PUBLICAR/);
 assert.doesNotMatch(workflow,/^  publish:|gh release create|\bscp\b|\bssh\b|contents: write/m);
 const artifacts=workflow.split('uses: actions/upload-artifact@').slice(1).map(block=>block.split('\n      - ')[0]);
 assert.equal(artifacts.length,3);
 for(const artifact of artifacts)assert.match(artifact,/path: .*\/\*\.enc\s*$/m);
});
