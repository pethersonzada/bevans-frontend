import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base=new URL(process.env.BEVANS_VM_API_ORIGIN||'');
if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('invalid origin');
const token=process.env.BEVANS_VM_SMOKE_ID_TOKEN;if(!token||/\s/.test(token))throw Error('missing smoke token');
const dir=process.argv[2],channel=process.env.CHANNEL,code=Number(process.env.RELEASE_CODE);
const prefix='/atualizacoes/distribuicao';
const headers={Authorization:'Bearer '+token};
async function request(path,expected,extra={},auth=true){
 const r=await fetch(new URL(prefix+path,base),{redirect:'error',headers:{...(auth?headers:{}),...extra},signal:AbortSignal.timeout(30000)});
 if(r.status!==expected)throw Error('smoke status '+r.status+' expected '+expected);
 return r;
}
const channels=await (await request('/canais',200)).json();
if(!Array.isArray(channels)||!channels.includes(channel))throw Error('smoke account not authorized');
if(process.argv[3]==='preflight')process.exit(0);
await request('/canais',401,{},false);
const v=await(await request('/'+channel+'/versao',200)).json();if(v.versionCode!==code||v.channel!==channel)throw Error('version mismatch');
const scope='/'+channel+'/'+code;
for(const [endpoint,file] of [['manifesto','update-manifest.json'],['assinatura','update-manifest.json.sig']]){
 const got=Buffer.from(await(await request(scope+'/'+endpoint,200)).arrayBuffer());
 if(!got.equals(await readFile(dir+'/'+file)))throw Error('manifest mismatch');
}
const m=JSON.parse(await readFile(dir+'/update-manifest.json','utf8'));
for(const a of m.artifacts){
 const p=scope+'/'+a.variant;
 const permit=await(await request(p+'/autorizacao',200)).json();if(permit.sha256!==a.sha256||permit.bytes!==a.bytes||permit.path!==a.url)throw Error('authorization mismatch');
 const end=Math.min(15,a.bytes-1),r=await request(p+'/apk',206,{Range:'bytes=0-'+end});
 const data=Buffer.from(await r.arrayBuffer());if(data.length!==end+1||r.headers.get('content-range')!=='bytes 0-'+end+'/'+a.bytes)throw Error('range mismatch');
 const fd=await import('node:fs/promises').then(fs=>fs.open(dir+'/bevans-'+a.variant+'.apk','r'));try{const expected=Buffer.alloc(end+1);await fd.read(expected,0,expected.length,0);if(!data.equals(expected))throw Error('apk mismatch');}finally{await fd.close();}
 await request(p+'/apk',401,{},false);
}
console.log('Smoke privado aprovado');
