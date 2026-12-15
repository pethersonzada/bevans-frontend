import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {CERT,PACKAGE,ABIS,artifactUrl,privateArtifactPath,parsePrivateManifest,parseManifest,verifyManifest,decideUpdate,verifyApk,canInstall,otaCompatible,webVersionChanged,acceptManifest,resumeResponse} from '../updates/index.ts';
import {classifyChanges} from '../updates/classify.ts';
const sha='a'.repeat(40),runtime='b'.repeat(64),digest='c'.repeat(64);
const m={schema:1,channel:'stable',packageName:PACKAGE,certificateSha256:CERT,versionName:'1.1.0',versionCode:12,commitSha:sha,releasedAt:'2026-12-14T12:00:00.000Z',runtimeId:runtime,minAndroidSdk:28,minInstalledVersionCode:1,notes:'Fixture',artifacts:['arm64','universal'].map(variant=>({variant,abis:[...ABIS[variant]],url:artifactUrl('1.1.0',12,variant),bytes:1000,sha256:digest}))};
const installed={versionName:'1.0.0',versionCode:11,packageName:PACKAGE,certificateSha256:CERT,androidSdk:35,abis:['arm64-v8a','armeabi-v7a']};
test('manifesto assinado: adulteração, assinatura falsa, canal experimental e origem divergente',async()=>{
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const raw=JSON.stringify(m),sig=sign('sha256',Buffer.from(raw),privateKey).toString('base64');
 const check=(body,s)=>verify('sha256',Buffer.from(body),publicKey,Buffer.from(s,'base64'));
 assert.deepEqual(await verifyManifest(raw,sig,check),m);
 await assert.rejects(()=>verifyManifest(raw.replace('Fixture','Adulterado'),sig,check),/Assinatura/);
 await assert.rejects(()=>verifyManifest(raw,'AAAA',check),/Assinatura/);
 assert.throws(()=>parseManifest({...m,channel:'preview'}));
 assert.throws(()=>parseManifest({...m,artifacts:[{...m.artifacts[0],url:'https://evil.invalid/a.apk'},m.artifacts[1]]}));
});
test('versionCode e ABIs: igual, downgrade, ARM64 preferencial, universal e incompatível',()=>{
 assert.equal(decideUpdate(m,installed).artifact.variant,'arm64');
 assert.equal(decideUpdate(m,{...installed,abis:['x86_64']}).artifact.variant,'universal');
 assert.equal(decideUpdate(m,{...installed,abis:['mips']}).state,'incompatible');
 assert.equal(decideUpdate(m,{...installed,versionCode:12}).state,'current');
 assert.equal(decideUpdate(m,{...installed,versionCode:13}).state,'downgrade');
 assert.equal(decideUpdate(m,{...installed,androidSdk:27}).state,'incompatible');
 assert.equal(decideUpdate(m,{...installed,certificateSha256:'x'}).state,'incompatible');
});
test('APK rejeita tamanho, checksum, pacote, certificado e versão divergentes',()=>{
 const a=m.artifacts[0],actual={bytes:a.bytes,sha256:a.sha256,packageName:PACKAGE,certificateSha256:CERT,versionName:m.versionName,versionCode:m.versionCode};
 assert.doesNotThrow(()=>verifyApk(m,a,actual));
 for(const invalid of [{bytes:999},{sha256:'bad'},{packageName:'other.app'},{certificateSha256:'0'.repeat(64)},{versionCode:11},{versionName:'1.0.0'}])assert.throws(()=>verifyApk(m,a,{...actual,...invalid}));
});
test('instalação falha fechada para operação, GPS, escrita, conta, estado desconhecido e ausência de consentimento',()=>{
 const ok={foreground:true,officialStateKnown:true,activeOperation:false,pendingMutation:false,gpsActive:false,sessionUnchanged:true,explicitConsent:true};
 assert.equal(canInstall(ok),true);
 for(const k of Object.keys(ok))assert.equal(canInstall({...ok,[k]:!ok[k]}),false);
 assert.equal(canInstall({}),false);
 assert.equal(otaCompatible(runtime,runtime,true),true);
 assert.equal(otaCompatible(runtime,digest,true),false);
 assert.equal(otaCompatible(runtime,runtime,false),false);
 assert.equal(webVersionChanged(sha,'d'.repeat(40)),true);
 assert.equal(webVersionChanged(sha,sha),false);
});
test('classificação conservadora: web, candidato JS, dependências nativas e compartilhados',()=>{
 assert.deepEqual(classifyChanges(['apps/web/app/page.jsx']),{web:true,android:false,nativeBuild:false,otaCandidate:false});
 assert.equal(classifyChanges(['apps/mobile/src/components/Foo.tsx']).otaCandidate,true);
 for(const p of ['apps/mobile/package-lock.json','apps/mobile/app.config.js','apps/mobile/modules/x/build.gradle','packages/operations/viagens/index.ts','.github/workflows/frontend.yml'])assert.equal(classifyChanges([p]).nativeBuild,true);
 assert.equal(classifyChanges(['packages/types/index.ts']).web,true);
});

test('replay e retomada: versão antiga ou mesmo code adulterado recusados; Range exato obrigatório',()=>{
 const watermark=acceptManifest(m,'stable',digest,null);
 assert.deepEqual(acceptManifest(m,'stable',digest,watermark),watermark);
 assert.throws(()=>acceptManifest(m,'stable','d'.repeat(64),watermark));
 assert.throws(()=>acceptManifest(m,'experimental',digest,null));
 assert.throws(()=>acceptManifest({...m,versionCode:11},'stable',digest,watermark));
 assert.deepEqual(resumeResponse(100,1000,206,'bytes 100-999/1000',900),{offset:100,append:true});
 assert.deepEqual(resumeResponse(100,1000,200,null,1000),{offset:0,append:false});
 assert.throws(()=>resumeResponse(100,1000,206,'bytes 0-999/1000',1000));
});

test('manifesto privado fixa objeto e recusa fallback público',()=>{
 const p={...m,schema:2,artifacts:m.artifacts.map(a=>({...a,url:privateArtifactPath(m.channel,m.versionCode,a.variant)}))};
 assert.deepEqual(parsePrivateManifest(p),p);assert.throws(()=>parsePrivateManifest(m));
 for(const url of ['https://evil.invalid/apk','//evil.invalid/apk','/atualizacoes/distribuicao/experimental/12/arm64/apk','/atualizacoes/distribuicao/stable/13/arm64/apk','/atualizacoes/distribuicao/stable/12/../apk'])assert.throws(()=>parsePrivateManifest({...p,artifacts:[{...p.artifacts[0],url},p.artifacts[1]]}));
});


test('CI exclusivamente Web e documentação não exigem APK; caminhos desconhecidos continuam conservadores',()=>{
 const web=['apps/web/app/page.jsx','.github/workflows/deploy-http-smoke.yml','.github/workflows/web-quality.yml','.github/workflows/web-browser.yml','.github/workflows/assistente-publico.yml','.github/workflows/staging-readonly.yml','.github/workflows/jornadas-reais-staging.yml','docs/validacao-pos-cutover.md','apps/mobile/README.md'];
 assert.deepEqual(classifyChanges(web),{web:true,android:false,nativeBuild:false,otaCandidate:false});
 assert.equal(classifyChanges([...web,'packages/updates/controller.ts']).android,true);
 assert.equal(classifyChanges([...web,'.github/workflows/novo-workflow.yml']).android,true);
});
