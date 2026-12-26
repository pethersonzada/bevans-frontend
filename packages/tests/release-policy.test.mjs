import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizeRelease,authorizeHomologation,verifyEnvironment,verifyAndroidImpact,approvedArtifacts,verifyPromotionSource,verifyPromotedManifest,approvalMode,RELEASE_OWNER,RESERVATION_BACKEND_SHA} from '../../.github/scripts/release-policy.mjs';
const sha='a'.repeat(40);
const e={PURPOSE:'release',GITHUB_REPOSITORY:'pethersonzada/bevans-frontend',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_SHA:sha,EXPECTED_SHA:sha,APPROVED_SHA:sha,SAFETY_APPROVED_SHA:sha,BACKEND_APPROVED_SHA:RESERVATION_BACKEND_SHA,RELEASE_ENABLED:'true',LOCAL_ONLY:'true',CHANNEL:'stable',GITHUB_REF:'refs/heads/main',RELEASE_CODE:'12',RELEASE_NAME:'1.1.0',BASELINE_CODE:'10',EAS_REMOTE_CODE:'9'};
const approval={sha,channel:'stable',versionCode:12,versionName:'1.1.0',runId:'123',runAttempt:'1',arm64Sha256:'c'.repeat(64),universalSha256:'d'.repeat(64)};
e.APPROVED_ARTIFACTS=JSON.stringify(approval);
test('autorização exige SHA, branch, opt-in local e code monotônico incluindo tags experimentais e EAS',()=>{
 assert.equal(authorizeRelease(e,sha,['experimental-v1.1.0-11']).previous,11);
 for(const patch of [{APPROVED_SHA:'b'.repeat(40)},{GITHUB_EVENT_NAME:'pull_request'},{LOCAL_ONLY:'false'},{SAFETY_APPROVED_SHA:''},{BACKEND_APPROVED_SHA:''},{BACKEND_APPROVED_SHA:'b'.repeat(40)},{GITHUB_REF:'refs/heads/feat/atualizacoes-seguras'},{EAS_REMOTE_CODE:'11'},{RELEASE_CODE:'10'}])assert.throws(()=>authorizeRelease({...e,...patch},sha,[]));
 assert.throws(()=>authorizeRelease(e,sha,['experimental-v1.1.0-12']));
 assert.equal(authorizeRelease({...e,CHANNEL:'experimental',APPROVED_ARTIFACTS:JSON.stringify({...approval,channel:'experimental'})},sha,[]).tag,'experimental-v1.1.0-12');
 assert.throws(()=>authorizeRelease({...e,CHANNEL:'experimental',GITHUB_REF:'refs/heads/integracao/monorepo-frontend'},sha,[]));
});
test('ambiente sem revisão independente, bypass ou branch curinga é recusado',()=>{
 const env={protection_rules:[{type:'required_reviewers',prevent_self_review:true,reviewers:[{type:'User'}]}],deployment_branch_policy:{custom_branch_policies:true},can_admins_bypass:false};
 const policies=[{type:'branch',name:'main'}];
 assert.doesNotThrow(()=>verifyEnvironment(env,policies,'main'));
 assert.throws(()=>verifyEnvironment(env,[...policies,{type:'branch',name:'integracao/monorepo-frontend'}],'main'));
 assert.throws(()=>verifyEnvironment({...env,protection_rules:[]},policies,'main'));
 assert.throws(()=>verifyEnvironment({...env,can_admins_bypass:true},policies,'main'));
 assert.throws(()=>verifyEnvironment(env,[{type:'branch',name:'*'}],'main'));
 assert.throws(()=>verifyEnvironment(env,[{type:'branch',name:'main'}],'integracao/monorepo-frontend'));
});

test('authorize e publish exigem os mesmos gates de segurança e baseline',()=>{
 const yaml=readFileSync(new URL('../../.github/workflows/bevans-update-release.yml',import.meta.url),'utf8');
 for(const name of ['SAFETY_APPROVED_SHA','BACKEND_APPROVED_SHA','LOCAL_ONLY','BASELINE_CODE','EAS_REMOTE_CODE','LAST_ANDROID_SHA'])assert.equal((yaml.match(new RegExp('^\\s+'+name+':','gm'))||[]).length,2,name);
});


test('release exige impacto Android real, inclusive contratos compartilhados',()=>{
 for(const paths of [[],['README.md'],['apps/web/app/page.jsx','apps/web/package-lock.json','docs/web.md','.github/workflows/deploy-http-smoke.yml']])assert.throws(()=>verifyAndroidImpact(paths));
 for(const paths of [['apps/mobile/src/app/home.tsx'],['packages/updates/controller.ts'],['apps/mobile/package-lock.json']])assert.doesNotThrow(()=>verifyAndroidImpact(paths));
 const workflow=readFileSync(new URL('../../.github/workflows/bevans-update-release.yml',import.meta.url),'utf8');
 const reservation=readFileSync(new URL('../../.github/workflows/update-reservation-contract.yml',import.meta.url),'utf8');
 assert.match(workflow,/uses: \.\/\.github\/workflows\/update-reservation-contract\.yml/);
 assert.match(workflow,/needs: \[[^\n]*reservation-check\]/);
 assert.ok(reservation.includes(RESERVATION_BACKEND_SHA));
});


test('homologação exige autorização própria, identidade instalada e proíbe publicação',()=>{
 const h={...e,PURPOSE:'homologation',CHANNEL:'experimental',PUBLISH_REQUESTED:'false',RELEASE_ENABLED:'false',APPROVED_SHA:'',SAFETY_APPROVED_SHA:'',BACKEND_APPROVED_SHA:'',HOMOLOGATION_ENABLED:'true',HOMOLOGATION_APPROVED_SHA:sha,HOMOLOGATION_APPROVED_CODE:'12',HOMOLOGATION_APPROVED_CHANNEL:'experimental',INSTALLED_CERT_SHA256:'94acc46be73096c265c93ad15a1f3fafc673cfc3e8d7647ab7cd19f0a7abcaa8'};
 assert.equal(authorizeHomologation(h,sha,[]).code,12);
 assert.equal(authorizeHomologation({...h,CHANNEL:'stable',HOMOLOGATION_APPROVED_CHANNEL:'stable'},sha,[]).channel,'stable');
 for(const patch of [{PURPOSE:'release'},{CHANNEL:'stable'},{HOMOLOGATION_APPROVED_CHANNEL:'stable'},{PUBLISH_REQUESTED:'true'},{PUBLISH_REQUESTED:''},{HOMOLOGATION_ENABLED:'false'},{HOMOLOGATION_APPROVED_SHA:''},{HOMOLOGATION_APPROVED_CODE:'13'},{INSTALLED_CERT_SHA256:''},{INSTALLED_CERT_SHA256:'b'.repeat(64)},{LOCAL_ONLY:'false'},{GITHUB_REF:'refs/heads/ci/candidate'},{BASELINE_CODE:'12'}])assert.throws(()=>authorizeHomologation({...h,...patch},sha,[]));
 assert.throws(()=>authorizeRelease({...h,APPROVED_SHA:sha,RELEASE_ENABLED:'true',SAFETY_APPROVED_SHA:sha,BACKEND_APPROVED_SHA:RESERVATION_BACKEND_SHA},sha,[]));
 assert.throws(()=>authorizeHomologation(h,sha,['experimental-v1.1.0-12']));
});

test('workflow de homologação não alcança assinatura do manifesto ou publicação',()=>{
 const yaml=readFileSync(new URL('../../.github/workflows/bevans-update-release.yml',import.meta.url),'utf8');
 assert.match(yaml,/  build:\n    needs: \[[^\n]*\]\n    if: inputs\.purpose == 'homologation'/);
 assert.match(yaml,/  prepare:\n    needs: \[[^\n]*reservation-check\]\n    if: inputs\.purpose == 'release'/);
 assert.match(yaml,/  publish:\n    needs: \[authorize, prepare\]\n    if: inputs\.purpose == 'release' && inputs\.publish == true/);
 assert.match(yaml,/homologation-signed/);
 assert.match(yaml,/BEVANS_TRANSFER_PUBLIC_PEM: \$\{\{ vars\.BEVANS_HOMOLOGATION_TRANSFER_PUBLIC_KEY \}\}/);
 assert.match(yaml,/pattern: promotion-signed-\*/);
 assert.match(yaml,/run-id: \$\{\{ needs\.authorize\.outputs\.source_run \}\}/);
 assert.match(yaml,/path: \$\{\{ runner\.temp \}\}\/sealed\/\*\.enc/);
 assert.doesNotMatch(yaml.split('  prepare:')[0],/secrets\.BEVANS_RELEASE_MANIFEST_PRIVATE_KEY|secrets\.BEVANS_RELEASE_TRANSFER_PRIVATE_KEY|secrets\.BEVANS_UPDATE_VM_SSH_KEY/);
});


test('aprovação vincula SHA, canal, versão, proveniência e hashes distintos do par',()=>{
 assert.deepEqual(approvedArtifacts(e),approval);
 for(const patch of [{sha:'b'.repeat(40)},{channel:'experimental'},{versionCode:13},{versionName:'1.1.1'},{runId:'0'},{runAttempt:'x'},{arm64Sha256:''},{universalSha256:approval.arm64Sha256},{extra:true}])assert.throws(()=>authorizeRelease({...e,APPROVED_ARTIFACTS:JSON.stringify({...approval,...patch})},sha,[]));
 assert.throws(()=>authorizeRelease({...e,APPROVED_ARTIFACTS:''},sha,[]));
 const manifest={commitSha:sha,channel:'stable',versionCode:12,versionName:'1.1.0',provenance:{runId:'123',runAttempt:'1'},artifacts:[{variant:'arm64',sha256:approval.arm64Sha256},{variant:'universal',sha256:approval.universalSha256}]};
 assert.doesNotThrow(()=>verifyPromotedManifest(manifest,approval));
 for(const patch of [{commitSha:'b'.repeat(40)},{provenance:{runId:'124',runAttempt:'1'}},{artifacts:[{variant:'arm64',sha256:'f'.repeat(64)},manifest.artifacts[1]]},{artifacts:[manifest.artifacts[0],manifest.artifacts[0]]}])assert.throws(()=>verifyPromotedManifest({...manifest,...patch},approval));
});

test('promoção exige run oficial, tentativa exata, CI concluído e dois artifacts não expirados',()=>{
 const repo={full_name:'pethersonzada/bevans-frontend'},run={id:123,run_attempt:1,workflow_id:455121757,event:'workflow_dispatch',head_branch:'main',head_sha:sha,status:'completed',conclusion:'success',repository:repo,head_repository:repo};
 const artifacts=['arm64','universal'].map((v,i)=>({name:'promotion-signed-'+v,expired:false,id:i+1,size_in_bytes:100}));
 const jobs=['arm64','universal'].map(v=>({name:'build ('+v+')',status:'completed',conclusion:'success'}));
 assert.doesNotThrow(()=>verifyPromotionSource(run,artifacts,jobs,approval));
 for(const patch of [{id:124},{run_attempt:2},{workflow_id:1},{head_sha:'b'.repeat(40)},{head_branch:'feature'},{conclusion:'failure'},{status:'in_progress'},{event:'pull_request'},{head_repository:{full_name:'fork/repo'}}])assert.throws(()=>verifyPromotionSource({...run,...patch},artifacts,jobs,approval));
 assert.throws(()=>verifyPromotionSource(run,[...artifacts,artifacts[0]],jobs,approval));
 assert.throws(()=>verifyPromotionSource(run,[{...artifacts[0],expired:true},artifacts[1]],jobs,approval));
 assert.throws(()=>verifyPromotionSource(run,artifacts,[{...jobs[0],conclusion:'skipped'},jobs[1]],approval));
});


test('modo solo opt-in restringe dispatch e rerun ao proprietário real; modo independente continua padrão',()=>{
 const actor={GITHUB_ACTOR:RELEASE_OWNER.login,GITHUB_ACTOR_ID:String(RELEASE_OWNER.id),GITHUB_TRIGGERING_ACTOR:RELEASE_OWNER.login};
 assert.equal(approvalMode({}),'independent');
 assert.equal(approvalMode({...actor,REVIEW_MODE:'owner'}),'owner');
 for(const patch of [{GITHUB_ACTOR:'outro'},{GITHUB_ACTOR_ID:'1'},{GITHUB_TRIGGERING_ACTOR:'outro'},{GITHUB_TRIGGERING_ACTOR:''},{REVIEW_MODE:'bypass'}])assert.throws(()=>approvalMode({...actor,REVIEW_MODE:'owner',...patch}));
});
test('revisão solo mantém aprovação humana exclusiva do dono, main-only e sem bypass',()=>{
 const owner={type:'User',reviewer:{...RELEASE_OWNER}};
 const env={protection_rules:[{type:'required_reviewers',prevent_self_review:false,reviewers:[owner]}],deployment_branch_policy:{custom_branch_policies:true},can_admins_bypass:false};
 const policies=[{name:'main',type:'branch'}];
 assert.doesNotThrow(()=>verifyEnvironment(env,policies,'main','owner'));
 assert.throws(()=>verifyEnvironment(env,policies,'main'));
 for(const rule of [{prevent_self_review:true,reviewers:[owner]},{prevent_self_review:false,reviewers:[]},{prevent_self_review:false,reviewers:[owner,owner]},{prevent_self_review:false,reviewers:[{...owner,reviewer:{...RELEASE_OWNER,id:1}}]},{prevent_self_review:false,reviewers:[{...owner,type:'Team'}]}])assert.throws(()=>verifyEnvironment({...env,protection_rules:[{type:'required_reviewers',...rule}]},policies,'main','owner'));
 assert.throws(()=>verifyEnvironment({...env,can_admins_bypass:true},policies,'main','owner'));
 assert.throws(()=>verifyEnvironment(env,[...policies,{name:'*',type:'branch'}],'main','owner'));
 assert.throws(()=>verifyEnvironment(env,policies,'feature','owner'));
 const yaml=readFileSync(new URL('../../.github/workflows/bevans-update-release.yml',import.meta.url),'utf8');
 assert.equal((yaml.match(/^\s+REVIEW_MODE:/gm)||[]).length,2);
});
