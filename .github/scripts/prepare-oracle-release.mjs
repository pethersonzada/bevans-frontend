// Explicit Oracle-only packaging; never signs APKs or contacts GitHub or publishes.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync,renameSync,rmSync,mkdtempSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,createPublicKey,createPrivateKey} from 'node:crypto';
import {manifestFromEvidence,signRelease} from './release-contract.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const git=(cwd,args)=>execFileSync('git',args,{cwd});
const hash=x=>createHash('sha256').update(x).digest('hex');
const variants=['arm64','universal'];
export function localIdentity(checkout,sha,channel,publicKey){
 check(/^[a-f0-9]{40}$/.test(sha)&&git(checkout,['rev-parse','HEAD']).toString().trim()===sha,'Checkout do build diverge do SHA autorizado.');
 check(!git(checkout,['status','--porcelain','--untracked-files=no']).toString().trim(),'Checkout do build tem alterações rastreadas.');
 check(['stable','experimental'].includes(channel),'Canal inválido.');
 check(publicKey.asymmetricKeyType==='rsa'&&publicKey.asymmetricKeyDetails.modulusLength>=2048,'Chave pública incompatível.');
 return {buildOrigin:'oracle-vm',channel,commitSha:sha,runtimeId:hash(git(checkout,['ls-tree','-r','HEAD','apps/mobile','packages'])),publicKeySha256:hash(publicKey.export({type:'spki',format:'der'}))};
}
export function verifyLocalIdentity(actual,expected){
 check(actual&&Object.keys(actual).length===Object.keys(expected).length&&Object.entries(expected).every(([k,v])=>actual[k]===v),'Identidade local divergente ou proveniência CI presente no APK.');
}
export function approvePair(actual,approved){
 check(approved&&Object.keys(approved).length===Object.keys(actual).length&&Object.entries(actual).every(([k,v])=>approved[k]===v),'Aprovação explícita do par exato ausente ou divergente.');
}
function inspect(source,work,identity,code,name,key){
 const evidence=[],identities=[];
 const remote=join(work,'remote.json');writeFileSync(remote,JSON.stringify({versionCode:code}));
 for(const variant of variants){
  const apk=join(work,'bevans-'+variant+'.apk');
  copyFileSync(join(source,'bevans-'+variant+'.apk'),apk);
  const meta=join(work,variant+'.json');
  const env={...process.env};delete env.GITHUB_RUN_ID;delete env.GITHUB_RUN_ATTEMPT;
  execFileSync('python3',[join(here,'apk-evidence.py'),apk,variant,identity.commitSha,remote,meta],{env});
  const e=JSON.parse(readFileSync(meta,'utf8'));
  check(e.versionName===name&&e.versionCode===code,'Versão do APK divergente.');
  const id=JSON.parse(execFileSync('python3',['-c','import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); n="assets/bevans-release.json"; assert z.namelist().count(n)==1 and z.getinfo(n).file_size<=8192; print(z.read(n).decode("utf-8"))',apk],{encoding:'utf8'}));
  verifyLocalIdentity(id,identity);
  const analyzer=process.env.APKANALYZER||join(process.env.ANDROID_HOME,'cmdline-tools/latest/bin/apkanalyzer');
  const run=args=>execFileSync(analyzer,args,{encoding:'utf8'}).trim();
  check(run(['manifest','debuggable',apk])==='false','APK de depuração.');
  check(run(['resources','value','--config','default','--name','bevans_update_public_key','--type','string','--package','com.bevans.app',apk])===key.export({type:'spki',format:'der'}).toString('base64'),'Chave pública embutida divergente.');
  const aapt=execFileSync('python3',['-c','import sys,importlib;sys.path.insert(0,sys.argv[1]);print(importlib.import_module("apk-evidence").tool("aapt"))',here],{encoding:'utf8'}).trim();
  const badging=execFileSync(aapt,['dump','badging',apk],{encoding:'utf8'});
  e.minAndroidSdk=Number(badging.match(/^sdkVersion:'(\d+)'/m)?.[1]);e.debuggable=/^application-debuggable/m.test(badging);
  evidence.push(e);identities.push(id);
 }
 check(JSON.stringify(evidence[0].libraries['arm64-v8a'])===JSON.stringify(evidence[1].libraries['arm64-v8a']),'Cobertura ARM64 divergente.');
 const approval={buildOrigin:'oracle-vm',sha:identity.commitSha,channel:identity.channel,versionCode:code,versionName:name,arm64Sha256:evidence[0].sha256,universalSha256:evidence[1].sha256};
 check(approval.arm64Sha256!==approval.universalSha256,'Hashes das variantes iguais.');
 return {evidence,identities,approval};
}
export function validatePublicationInputs(confirmation,channel,name,versionCode){
 check(confirmation==='PUBLICAR','Confirmação inválida. Digite PUBLICAR.');
 check(['stable','experimental'].includes(channel),'Canal inválido.');
 check(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(name||''),'VersionName inválido.');
 check(/^[1-9]\d*$/.test(versionCode||'')&&Number.isSafeInteger(Number(versionCode))&&Number(versionCode)<=2147483647,'VersionCode inválido.');
}
async function main(){
 const [mode,...raw]=process.argv.slice(2);
 let checkout,sha,channel,publicPath,args;
 if(mode==='prepare'){
  const [confirmation,selectedChannel,name,versionCode,buildCheckout,approvedSha,keyPath,source,out,previous,notesPath,approvedPath,privatePath,...extra]=raw;
  check(!extra.length&&raw.length===13,'Uso: prepare PUBLICAR canal version_name version_code checkout sha chave-publica source out previous notes approval chave-privada');
  validatePublicationInputs(confirmation,selectedChannel,name,versionCode);
  [checkout,sha,channel,publicPath,args]=[buildCheckout,approvedSha,selectedChannel,keyPath,[source,out,versionCode,name,previous,notesPath,approvedPath,privatePath]];
 }else{
  [checkout,sha,channel,publicPath,...args]=raw;
 }
 const key=createPublicKey(readFileSync(publicPath)),identity=localIdentity(checkout,sha,channel,key);
 if(mode==='identity'){
  const [asset]=args;
  check(args.length===1&&resolve(asset)===resolve(checkout,'apps/mobile/android/app/src/main/assets/bevans-release.json'),'Indique o asset Android gerado antes do build.');
  mkdirSync(dirname(asset),{recursive:true});writeFileSync(asset,JSON.stringify(identity)+'\n',{flag:'wx'});return;
 }
 check(['inspect','prepare'].includes(mode),'Modo inválido.');
 const [source,out,versionCode,name,previous,notesPath,approvedPath,privatePath]=args;
 const code=Number(versionCode),baseline=Number(previous);
 check(/^[1-9]\d*$/.test(versionCode)&&Number.isSafeInteger(code)&&code<=2147483647&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(name)&&/^(0|[1-9]\d*)$/.test(previous)&&Number.isSafeInteger(baseline)&&code>baseline,'Versão/baseline inválida.');
 check(!existsSync(out),'Saída já existe.');
 const work=mkdtempSync(resolve(out)+'.preparation-');
 try{
  const {evidence,identities,approval}=inspect(source,work,identity,code,name,key);
  const options={evidence,identities,approvedSha:sha,previousCode:baseline,notes:'',releasedAt:new Date().toISOString(),publicKey:key,channel};
  manifestFromEvidence(options); // validates certificate, identity, debug, min SDK, variants
  if(mode==='inspect'){
   check(args.length===5,'Argumentos de inspeção inválidos.');
   writeFileSync(out,JSON.stringify(approval,null,2)+'\n',{flag:'wx'});return;
  }
  check(args.length===8,'Argumentos de preparação inválidos.');
  approvePair(approval,JSON.parse(readFileSync(approvedPath,'utf8')));
  const privateKey=createPrivateKey(readFileSync(privatePath));
  check(createPublicKey(privateKey).export({type:'spki',format:'der'}).equals(key.export({type:'spki',format:'der'})),'Chave privada do manifesto divergente.');
  const manifest={...manifestFromEvidence({...options,notes:readFileSync(notesPath,'utf8')}),buildOrigin:'oracle-vm'};
  const result=await signRelease(manifest,privateKey);
  for(const file of ['remote.json','arm64.json','universal.json'])rmSync(join(work,file));
  for(const [file,data] of Object.entries({'update-manifest.json':result.raw,'update-manifest.json.sig':result.signature,'checksums.sha256':result.checksums,'release-notes.md':manifest.notes}))writeFileSync(join(work,file),data,{flag:'wx'});
  check(!existsSync(out),'Saída já existe.');renameSync(work,out);
 }finally{rmSync(work,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
