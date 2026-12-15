import {readFileSync,statSync} from 'node:fs';
import {createHash,createPublicKey,verify} from 'node:crypto';
import {join} from 'node:path';
import {verifyManifest,releaseTag} from '../../packages/updates/index.ts';
const dir=process.argv[2],env=process.env;
const requireValid=(ok,msg)=>{if(!ok)throw Error(msg);};
const key=createPublicKey({key:Buffer.from(env.BEVANS_UPDATE_PUBLIC_KEY_DER_BASE64||'','base64'),format:'der',type:'spki'});
const raw=readFileSync(join(dir,'update-manifest.json'),'utf8'),sig=readFileSync(join(dir,'update-manifest.json.sig'),'utf8');
const m=await verifyManifest(raw,sig,(body,signature)=>verify('sha256',Buffer.from(body),key,Buffer.from(signature,'base64')));
requireValid(m.schema===2,'Manifesto privado obrigatório.');
requireValid(m.commitSha===env.EXPECTED_SHA&&m.channel===env.CHANNEL&&m.versionCode===Number(env.RELEASE_CODE)&&m.versionName===env.RELEASE_NAME,'Manifesto divergente do pedido autorizado.');
requireValid(m.provenance?.runId===env.GITHUB_RUN_ID&&m.provenance?.runAttempt===env.GITHUB_RUN_ATTEMPT,'Proveniência de workflow divergente.');
for(const a of m.artifacts){
 const path=join(dir,'bevans-'+a.variant+'.apk');
 requireValid(statSync(path).size===a.bytes,'Tamanho incorreto.');
 const hash=createHash('sha256').update(readFileSync(path)).digest('hex');
 requireValid(hash===a.sha256,'Checksum incorreto.');
}
requireValid(readFileSync(join(dir,'release-notes.md'),'utf8')===m.notes,'Notas divergentes.');
requireValid(readFileSync(join(dir,'checksums.sha256'),'utf8')===m.artifacts.map(a=>a.sha256+'  bevans-'+a.variant+'.apk').join('\n')+'\n','Checksums divergentes.');
console.log(releaseTag(m.versionName,m.versionCode,m.channel));
