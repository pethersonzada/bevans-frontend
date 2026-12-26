// Contrato público. A confiança vem da assinatura destacada do manifesto, não do checksum.
export const REPO='pethersonzada/bevans-frontend';
export const PACKAGE='com.bevans.app';
export const CERT='94acc46be73096c265c93ad15a1f3fafc673cfc3e8d7647ab7cd19f0a7abcaa8';
export const RELEASE_ROOT='https://github.com/'+REPO+'/releases/';
export const MANIFEST_URL=RELEASE_ROOT+'latest/download/update-manifest.json';
export const MAX_APK_BYTES=2*1024*1024*1024-1;
export type Channel='stable'|'experimental';
export type Variant='arm64'|'universal';
export const ABIS={arm64:['arm64-v8a'],universal:['arm64-v8a','armeabi-v7a','x86','x86_64']} as const;
export type Artifact={variant:Variant;abis:string[];url:string;bytes:number;sha256:string};
export type Manifest={schema:1|2;provenance?:{runId:string;runAttempt:string};channel:Channel;packageName:string;versionName:string;versionCode:number;commitSha:string;releasedAt:string;runtimeId:string;minAndroidSdk:number;minInstalledVersionCode:number;certificateSha256:string;notes:string;artifacts:Artifact[]};
export type Installed={versionCode:number;versionName:string;packageName:string;certificateSha256:string;androidSdk:number;abis:string[]};
export type UpdateDecision={state:'current'|'downgrade'|'incompatible'|'available';artifact?:Artifact;reason?:string};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const hex=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const version=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v)&&v.length<=40;
const requireValid=(ok:unknown,message='Manifesto inválido.')=>{if(!ok)throw Error(message);};
export function releaseTag(versionName:string,versionCode:number,channel:Channel='stable'){requireValid((channel==='stable'||channel==='experimental')&&version(versionName)&&positive(versionCode)&&versionCode<=2147483647);return (channel==='experimental'?'experimental-':'')+'v'+versionName+'-'+versionCode;}
export function artifactUrl(versionName:string,versionCode:number,variant:Variant,channel:Channel='stable'){requireValid(variant==='arm64'||variant==='universal');return RELEASE_ROOT+'download/'+releaseTag(versionName,versionCode,channel)+'/bevans-'+variant+'.apk';}
// Schema 1 is readable for offline historical evidence only.
export function privateArtifactPath(channel:Channel,versionCode:number,variant:Variant){
 requireValid((channel==='stable'||channel==='experimental')&&positive(versionCode)&&versionCode<=2147483647&&(variant==='arm64'||variant==='universal'));
 return '/atualizacoes/distribuicao/'+channel+'/'+versionCode+'/'+variant+'/apk';
}
export function parsePrivateManifest(raw:unknown):Manifest{
 const m=parseManifest(raw);requireValid(m.schema===2,'Distribuição privada obrigatória.');return m;
}
export function parseManifest(raw:unknown):Manifest{
 requireValid(object(raw));const m=raw as Manifest;
 requireValid((m.schema===1||m.schema===2)&&(m.channel==='stable'||m.channel==='experimental')&&m.packageName===PACKAGE&&m.certificateSha256===CERT,'Identidade ou canal de release inválido.');
 if(m.provenance!==undefined)requireValid(object(m.provenance)&&typeof m.provenance.runId==='string'&&/^[1-9]\d*$/.test(m.provenance.runId)&&typeof m.provenance.runAttempt==='string'&&/^[1-9]\d*$/.test(m.provenance.runAttempt));
 requireValid(version(m.versionName)&&positive(m.versionCode)&&m.versionCode<=2147483647&&hex(m.commitSha,40)&&hex(m.runtimeId,64));
 requireValid(typeof m.releasedAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(m.releasedAt)&&Number.isFinite(Date.parse(m.releasedAt))&&new Date(m.releasedAt).toISOString()===m.releasedAt);
 requireValid(positive(m.minAndroidSdk)&&m.minAndroidSdk>=28&&positive(m.minInstalledVersionCode)&&m.minInstalledVersionCode<=m.versionCode);
 requireValid(typeof m.notes==='string'&&m.notes.length<=12000&&Array.isArray(m.artifacts)&&m.artifacts.length===2);
 const seen=new Set<string>();
 for(const a of m.artifacts){
  requireValid(object(a)&&(a.variant==='arm64'||a.variant==='universal')&&!seen.has(a.variant));
  seen.add(a.variant);
  requireValid(Array.isArray(a.abis)&&a.abis.length===ABIS[a.variant].length&&new Set(a.abis).size===a.abis.length&&ABIS[a.variant].every(abi=>a.abis.includes(abi)));
  requireValid(positive(a.bytes)&&a.bytes<=MAX_APK_BYTES&&hex(a.sha256,64)&&a.url===(m.schema===2?privateArtifactPath(m.channel,m.versionCode,a.variant):artifactUrl(m.versionName,m.versionCode,a.variant,m.channel)),'APK inválido no manifesto.');
 }
 return m;
}
export async function verifyManifest(raw:string,signature:string,verify:(raw:string,signature:string)=>Promise<boolean>|boolean):Promise<Manifest>{
 requireValid(typeof raw==='string'&&raw.length>0&&raw.length<=65536&&typeof signature==='string'&&signature.length>0&&signature.length<=8192);
 requireValid(await verify(raw,signature),'Assinatura do manifesto inválida.');
 return parseManifest(JSON.parse(raw));
}
export function decideUpdate(m:Manifest,installed:Installed):UpdateDecision{
 parseManifest(m);
 if(!positive(installed.versionCode)||installed.packageName!==PACKAGE||installed.certificateSha256!==CERT)return {state:'incompatible',reason:'Identidade instalada incompatível.'};
 if(m.versionCode<installed.versionCode)return {state:'downgrade'};
 if(m.versionCode===installed.versionCode)return {state:'current'};
 if(installed.androidSdk<m.minAndroidSdk||installed.versionCode<m.minInstalledVersionCode)return {state:'incompatible',reason:'Versão mínima não atendida.'};
 const pick=(variant:Variant)=>m.artifacts.find(a=>a.variant===variant&&a.abis.some(abi=>installed.abis.includes(abi)));
 const artifact=pick('arm64')??pick('universal');
 return artifact?{state:'available',artifact}:{state:'incompatible',reason:'Arquitetura não suportada.'};
}
export function verifyApk(m:Manifest,a:Artifact,actual:{bytes:number;sha256:string;packageName:string;certificateSha256:string;versionCode:number;versionName:string}){
 requireValid(m.artifacts.some(x=>x.variant===a.variant&&x.sha256===a.sha256&&x.bytes===a.bytes&&x.url===a.url));
 requireValid(actual.bytes===a.bytes&&actual.sha256===a.sha256,'Integridade do APK inválida.');
 requireValid(actual.packageName===m.packageName&&actual.certificateSha256===m.certificateSha256&&actual.versionCode===m.versionCode&&actual.versionName===m.versionName,'Identidade do APK incompatível.');
}
export type OperationSafety={foreground:boolean;officialStateKnown:boolean;activeOperation:boolean;pendingMutation:boolean;gpsActive:boolean;sessionUnchanged:boolean;explicitConsent:boolean};
export function canInstall(s:OperationSafety){return s.foreground===true&&s.officialStateKnown===true&&s.activeOperation===false&&s.pendingMutation===false&&s.gpsActive===false&&s.sessionUnchanged===true&&s.explicitConsent===true;}
export function otaCompatible(installedRuntime:string,updateRuntime:string,signatureVerified:boolean){return hex(installedRuntime,64)&&installedRuntime===updateRuntime&&signatureVerified===true;}
export function webVersionChanged(installed:string,available:unknown){return hex(installed,40)&&hex(available,40)&&installed!==available;}

export type Watermark={versionCode:number;digest:string};
export function acceptManifest(m:Manifest,channel:Channel,digest:string,previous:Watermark|null){
 parseManifest(m);
 requireValid(m.channel===channel&&hex(digest,64),'Canal ou digest divergente.');
 requireValid(!previous||m.versionCode>previous.versionCode||(m.versionCode===previous.versionCode&&digest===previous.digest),'Manifesto antigo ou substituído.');
 return {versionCode:m.versionCode,digest};
}
export function resumeResponse(offset:number,size:number,status:number,range:string|null,length:number|null){
 requireValid(Number.isSafeInteger(offset)&&offset>=0&&offset<size&&Number.isSafeInteger(size)&&size>0);
 if(status===200){requireValid(length===null||length===size,'Tamanho incompatível.');return {offset:0,append:false};}
 requireValid(status===206&&offset>0&&range==='bytes '+offset+'-'+(size-1)+'/'+size&&(length===null||length===size-offset),'Range incompatível.');
 return {offset,append:true};
}
