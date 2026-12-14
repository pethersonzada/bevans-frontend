import {createHash,createPublicKey,sign,verify} from 'node:crypto';
import {CERT,PACKAGE,ABIS,privateArtifactPath,parseManifest,verifyManifest,releaseTag} from '../../packages/updates/index.ts';
const ensure=(ok,msg)=>{if(!ok)throw Error(msg);};
export function manifestFromEvidence({evidence,identities,approvedSha,previousCode,notes,releasedAt,publicKey,channel='stable',provenance}){
 ensure(/^[a-f0-9]{40}$/.test(approvedSha||'')&&Number.isSafeInteger(previousCode)&&previousCode>=0,'Baseline de release inválida.');
 ensure(channel==='stable'||channel==='experimental','Canal inválido.');
 ensure(evidence.length===2&&identities.length===2,'Exija as duas variantes.');
 const key=publicKey.type==='public'?publicKey:createPublicKey(publicKey);
 ensure(key.asymmetricKeyType==='rsa'&&key.asymmetricKeyDetails.modulusLength>=2048,'Chave incompatível.');
 const trust=createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex');
 if(provenance)ensure(/^[1-9]\d*$/.test(provenance.runId||'')&&/^[1-9]\d*$/.test(provenance.runAttempt||''),'Proveniência inválida.');
 const first=evidence[0],runtime=identities[0]?.runtimeId;
 for(const [i,e] of evidence.entries()){
  const id=identities[i];
  if(provenance)ensure(id?.buildRunId===provenance.runId&&id?.buildRunAttempt===provenance.runAttempt&&e.run_id===provenance.runId&&e.run_attempt===provenance.runAttempt,'APK de outro workflow/attempt.');
  ensure(id?.channel===channel&&id.commitSha===approvedSha&&id.runtimeId===runtime&&id.publicKeySha256===trust,'APK experimental, SHA ou chave divergente.');
  ensure(e.package===PACKAGE&&e.certificate_sha256===CERT&&e.revision===approvedSha&&e.versionCode===first.versionCode&&e.versionName===first.versionName&&e.remoteVersionCode===e.versionCode&&e.versionCode>previousCode,'Identidade ou versionCode incompatível.');
  ensure(e.variant in ABIS&&Array.isArray(e.abis)&&e.abis.length===ABIS[e.variant].length&&ABIS[e.variant].every(a=>e.abis.includes(a)),'ABIs incompatíveis.');
  ensure(Number.isInteger(e.minAndroidSdk)&&e.minAndroidSdk>=28&&e.minAndroidSdk===first.minAndroidSdk&&!e.debuggable,'Compatibilidade ou build de depuração inválido.');
 }
 ensure(new Set(evidence.map(e=>e.variant)).size===2,'Variantes duplicadas.');
 return parseManifest({schema:2,...(provenance?{provenance}:{}),channel,packageName:PACKAGE,certificateSha256:CERT,versionName:first.versionName,versionCode:first.versionCode,commitSha:approvedSha,releasedAt,runtimeId:runtime,minAndroidSdk:first.minAndroidSdk,minInstalledVersionCode:1,notes,artifacts:evidence.map(e=>({variant:e.variant,abis:e.abis,url:privateArtifactPath(channel,e.versionCode,e.variant),bytes:e.bytes,sha256:e.sha256}))});
}
export async function signRelease(manifest,privateKey){
 const raw=JSON.stringify(parseManifest(manifest),null,2)+'\n',publicKey=createPublicKey(privateKey);
 const signature=sign('sha256',Buffer.from(raw),privateKey).toString('base64')+'\n';
 await verifyManifest(raw,signature,(body,sig)=>verify('sha256',Buffer.from(body),publicKey,Buffer.from(sig,'base64')));
 return {raw,signature,tag:releaseTag(manifest.versionName,manifest.versionCode,manifest.channel),checksums:manifest.artifacts.map(a=>a.sha256+'  bevans-'+a.variant+'.apk').join('\n')+'\n'};
}
