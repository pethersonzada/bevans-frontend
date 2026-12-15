import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,verify} from 'node:crypto';
import {CERT,PACKAGE,ABIS,verifyManifest} from '../updates/index.ts';
import {manifestFromEvidence,signRelease} from '../../.github/scripts/release-contract.mjs';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const sha='a'.repeat(40),runtime='b'.repeat(64),trust=createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
function fixture(){return {approvedSha:sha,previousCode:10,releasedAt:'2026-12-14T12:00:00.000Z',notes:'Fixture sem APK real',publicKey,evidence:['arm64','universal'].map(variant=>({package:PACKAGE,certificate_sha256:CERT,revision:sha,versionCode:11,versionName:'1.1.0',remoteVersionCode:11,variant,abis:[...ABIS[variant]],minAndroidSdk:28,debuggable:false,bytes:1000,sha256:'c'.repeat(64)})),identities:Array.from({length:2},()=>({channel:'stable',commitSha:sha,runtimeId:runtime,publicKeySha256:trust}))};}
test('preparação local assina manifesto e gera checksums para o par de APKs',async()=>{
 const m=manifestFromEvidence(fixture()),result=await signRelease(m,privateKey);
 assert.equal(result.tag,'v1.1.0-11');
 assert.match(result.checksums,/bevans-arm64.apk/);assert.match(result.checksums,/bevans-universal.apk/);
 assert.deepEqual(await verifyManifest(result.raw,result.signature,(raw,sig)=>verify('sha256',Buffer.from(raw),publicKey,Buffer.from(sig,'base64'))),m);
});
test('gate de release bloqueia preview, outro SHA, chave, duplicação de versionCode, debug e variantes divergentes',()=>{
 for(const mutate of [f=>f.identities[0].channel='preview',f=>f.identities[1].commitSha='d'.repeat(40),f=>f.identities[0].publicKeySha256='d'.repeat(64),f=>f.previousCode=11,f=>f.evidence[0].debuggable=true,f=>f.evidence[0].versionCode=12,f=>f.evidence[1].variant='arm64',f=>f.evidence[1].certificate_sha256='d'.repeat(64)]){const f=fixture();mutate(f);assert.throws(()=>manifestFromEvidence(f));}
});

test('canal experimental usa tag própria e não reaproveita identidade stable',async()=>{const f=fixture();f.channel='experimental';f.identities=f.identities.map(x=>({...x,channel:'experimental'}));const m=manifestFromEvidence(f);assert.equal(m.channel,'experimental');assert.equal(m.schema,2);assert.equal(m.artifacts[0].url,'/atualizacoes/distribuicao/experimental/11/arm64/apk');assert.equal((await signRelease(m,privateKey)).tag,'experimental-v1.1.0-11');f.identities[1].channel='stable';assert.throws(()=>manifestFromEvidence(f));});
