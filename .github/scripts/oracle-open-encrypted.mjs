// Oracle staging only. Does not promote a release or modify any channel.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,lstatSync,mkdtempSync,renameSync,rmSync,readdirSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const names=['bevans-arm64.apk','bevans-universal.apk','update-manifest.json','update-manifest.json.sig','checksums.sha256','release-notes.md'];
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
export function verifyStaging(source,dest){
 const src=lstatSync(source), parent=lstatSync(dirname(dest));
 check(src.isDirectory()&&!src.isSymbolicLink()&&(src.mode&0o077)===0,'Origem deve ser privada.');
 check(parent.isDirectory()&&!parent.isSymbolicLink()&&(parent.mode&0o077)===0,'Destino deve ser privado.');
 check(!existsSync(dest),'Destino já existe.');
 check(readdirSync(source).sort().join('\n')===names.map(n=>n+'.enc').sort().join('\n'),'Conjunto criptografado divergente.');
 for(const n of names){const f=lstatSync(join(source,n+'.enc'));check(f.isFile()&&!f.isSymbolicLink()&&(f.mode&0o077)===0&&f.size>0,'Envelope inválido.');}
}
function run(script,args,env){return execFileSync(process.execPath,['--experimental-strip-types',join(here,script),...args],{env,stdio:['ignore','pipe','pipe']});}
export function prepareStaging(source,dest,env=process.env){
 source=resolve(source);dest=resolve(dest);
 verifyStaging(source,dest);
 check(env.BEVANS_TRANSFER_PRIVATE_PEM,'Chave de transporte ausente.');
 check(['experimental','stable'].includes(env.CHANNEL),'Canal inválido.');
 check(/^[a-f0-9]{40}$/.test(env.EXPECTED_SHA||'')&&/^[1-9]\d*$/.test(env.RELEASE_CODE||'')&&/^\d+\.\d+\.\d+$/.test(env.RELEASE_NAME||''),'Autorização de versão inválida.');
 const work=mkdtempSync(join(dirname(dest),'.bevans-verified-'));
 try{
  run('release-seal.mjs',['open',source,work,...names],env);
  const verifyEnv={...env};delete verifyEnv.BEVANS_TRANSFER_PRIVATE_PEM;delete verifyEnv.GH_TOKEN;
  run('verify-release-bundle.mjs',[work],verifyEnv);
  const meta=join(work,'expected-code.json');writeFileSync(meta,JSON.stringify({versionCode:Number(env.RELEASE_CODE)}),{mode:0o600,flag:'wx'});
  const evidence=[];
  for(const variant of ['arm64','universal']){
   const result=join(work,'evidence-'+variant+'.json');
   execFileSync('python3',[join(here,'apk-evidence.py'),join(work,'bevans-'+variant+'.apk'),variant,env.EXPECTED_SHA,meta,result],{env:verifyEnv,stdio:['ignore','pipe','pipe']});
   const e=JSON.parse(readFileSync(result,'utf8'));
   check(e.versionName===env.RELEASE_NAME,'VersionName do APK diverge.');
   evidence.push(e);rmSync(result);
  }
  check(JSON.stringify(evidence[0].libraries['arm64-v8a'])===JSON.stringify(evidence[1].libraries['arm64-v8a']),'Cobertura ARM64 divergente.');
  rmSync(meta);
  check(!existsSync(dest),'Destino já existe.');
  renameSync(work,dest);
 }finally{rmSync(work,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [confirmation,source,dest,...extra]=process.argv.slice(2);
 check(confirmation==='PUBLICAR'&&source&&dest&&!extra.length,'Uso: oracle-open-encrypted.mjs PUBLICAR ORIGEM DESTINO');
 prepareStaging(source,dest);
 console.log('Bundle autenticado e validado em staging privado. Nenhuma distribuição efetuada.');
}
