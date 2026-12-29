import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync,existsSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {prepareStaging,verifyStaging} from '../../.github/scripts/oracle-open-encrypted.mjs';
const names=['bevans-arm64.apk','bevans-universal.apk','update-manifest.json','update-manifest.json.sig','checksums.sha256','release-notes.md'];
test('Oracle rejeita envelope manipulado e nunca deixa bundle parcialmente aberto',()=>{
 const root=mkdtempSync(join(tmpdir(),'bevans-open-'));
 try{
  const source=join(root,'source'),encrypted=join(root,'encrypted'),dest=join(root,'verified');
  mkdirSync(source,{mode:0o700});
  for(const n of names)writeFileSync(join(source,n),'fixture não publicável',{mode:0o600});
  const pair=generateKeyPairSync('rsa',{modulusLength:2048});
  const env={...process.env,BEVANS_TRANSFER_PUBLIC_PEM:pair.publicKey.export({type:'spki',format:'pem'}),BEVANS_TRANSFER_PRIVATE_PEM:pair.privateKey.export({type:'pkcs8',format:'pem'}),CHANNEL:'experimental',EXPECTED_SHA:'a'.repeat(40),RELEASE_CODE:'6',RELEASE_NAME:'1.0.5'};
  const script=fileURLToPath(new URL('../../.github/scripts/release-seal.mjs',import.meta.url));
  execFileSync(process.execPath,[script,'seal',source,encrypted,...names],{env});
  verifyStaging(encrypted,dest);
  const target=join(encrypted,'release-notes.md.enc'),bytes=readFileSync(target);bytes[bytes.length-1]^=1;writeFileSync(target,bytes);
  assert.throws(()=>prepareStaging(encrypted,dest,env));
  assert.equal(existsSync(dest),false);
  assert.equal(readdirSync(root).some(n=>n.startsWith('.bevans-verified-')),false);
  rmSync(target);symlinkSync(join(encrypted,'checksums.sha256.enc'),target);
  assert.throws(()=>verifyStaging(encrypted,dest));
 }finally{rmSync(root,{recursive:true,force:true});}
});
