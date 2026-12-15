// Offline packaging only. Never contacts GitHub/EAS or publishes a release.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync,statSync,renameSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {createPrivateKey,createPublicKey} from 'node:crypto';
import {manifestFromEvidence,signRelease} from './release-contract.mjs';
import {approvedArtifacts,verifyPromotedManifest} from './release-policy.mjs';
const [source,out,approvedSha,previousCode,remoteCode,notesPath,keyPath,channel='stable']=process.argv.slice(2);
if(!source||!out||!notesPath||!keyPath||!/^([1-9]\d*|0)$/.test(previousCode||'')||!/^[1-9]\d*$/.test(remoteCode||'')||!/^[a-f0-9]{40}$/.test(approvedSha||''))throw Error('Uso: source out approvedSha previousCode remoteCode notesPath privateKeyPath');
if(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()!==approvedSha)throw Error('Checkout diverge do SHA autorizado.');
if(execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim())throw Error('Checkout possui alterações rastreadas.');
if(existsSync(out))throw Error('Diretório de saída já existe; não sobrescrever release.');
if(!statSync(source).isDirectory())throw Error('Diretório de APKs inválido.');
const key=createPrivateKey(readFileSync(keyPath)),publicKey=createPublicKey(key);
const evidence=[],identities=[];
const promotion=approvedArtifacts(process.env);
const temp=resolve(out+'.preparation');
if(existsSync(temp))throw Error('Preparação anterior existe; conferir antes de repetir.');
mkdirSync(temp,{recursive:false});
try{
 const remote=join(temp,'remote.json');writeFileSync(remote,JSON.stringify({versionCode:Number(remoteCode)}));
 for(const variant of ['arm64','universal']){
  const apk=join(temp,'bevans-'+variant+'.apk');
  copyFileSync(resolve(source,'bevans-'+variant+'.apk'),apk);
  const meta=join(temp,variant+'.json');
  execFileSync('python3',['.github/scripts/apk-evidence.py',apk,variant,approvedSha,remote,meta],{stdio:'pipe',env:{...process.env,GITHUB_RUN_ID:promotion.runId,GITHUB_RUN_ATTEMPT:promotion.runAttempt}});
  const evidenceItem=JSON.parse(readFileSync(meta,'utf8'));
  const built=JSON.parse(readFileSync(resolve(source,'evidence-'+variant+'.json'),'utf8'));
  for(const field of ['revision','variant','sha256','bytes','package','certificate_sha256','versionCode','versionName','run_id','run_attempt'])if(built[field]!==evidenceItem[field])throw Error('Evidência de build divergente: '+field);
  if(!/^[1-9]\d*$/.test(built.run_id||'')||!/^[1-9]\d*$/.test(built.run_attempt||''))throw Error('Proveniência de build ausente.');
  const identity=JSON.parse(execFileSync('python3',['-c','import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.namelist().count("assets/bevans-release.json")==1; d=z.read("assets/bevans-release.json"); assert len(d)<=8192; print(d.decode("utf-8"))',apk],{encoding:'utf8'}));
  if(identity.buildRunId!==built.run_id||identity.buildRunAttempt!==built.run_attempt)throw Error('Identidade do APK não corresponde ao workflow.');
  const aapt=execFileSync('python3',['-c','import sys;sys.path.insert(0,".github/scripts");import importlib; m=importlib.import_module("apk-evidence"); print(m.tool("aapt"))'],{encoding:'utf8'}).trim();
  const badging=execFileSync(aapt,['dump','badging',apk],{encoding:'utf8'});
  evidenceItem.minAndroidSdk=Number(badging.match(/^sdkVersion:'(\d+)'/m)?.[1]);
  evidenceItem.debuggable=/^application-debuggable/m.test(badging);
  evidence.push(evidenceItem);identities.push(identity);
 }
 if(!evidence[0].libraries?.['arm64-v8a']||!evidence[1].libraries?.['arm64-v8a']||JSON.stringify(evidence[0].libraries['arm64-v8a'])!==JSON.stringify(evidence[1].libraries['arm64-v8a']))throw Error('Cobertura ARM64 divergente entre APKs.');
 const manifest=manifestFromEvidence({evidence,identities,approvedSha,previousCode:Number(previousCode),notes:readFileSync(notesPath,'utf8'),releasedAt:new Date().toISOString(),publicKey,channel,provenance:{runId:promotion.runId,runAttempt:promotion.runAttempt}});
 verifyPromotedManifest(manifest,promotion);
 const result=await signRelease(manifest,key);
 for(const name of ['remote.json','arm64.json','universal.json'])rmSync(join(temp,name));
 writeFileSync(join(temp,'update-manifest.json'),result.raw,{flag:'wx'});
 writeFileSync(join(temp,'update-manifest.json.sig'),result.signature,{flag:'wx'});
 writeFileSync(join(temp,'checksums.sha256'),result.checksums,{flag:'wx'});
 writeFileSync(join(temp,'release-notes.md'),manifest.notes,{flag:'wx'});
 renameSync(temp,out);
 console.log('Pacote preparado localmente para '+result.tag+'; nenhuma publicação realizada.');
}finally{
 // Only intermediate inspection files; retain output for manual review.
 rmSync(temp,{recursive:true,force:true});
}
