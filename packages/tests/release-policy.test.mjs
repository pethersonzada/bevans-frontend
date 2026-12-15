import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizeRelease,authorizeHomologation,verifyEnvironment,verifyAndroidImpact,RESERVATION_BACKEND_SHA} from '../../.github/scripts/release-policy.mjs';
const sha='a'.repeat(40);
const e={GITHUB_REPOSITORY:'pethersonzada/bevans-frontend',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_SHA:sha,EXPECTED_SHA:sha,APPROVED_SHA:sha,SAFETY_APPROVED_SHA:sha,BACKEND_APPROVED_SHA:RESERVATION_BACKEND_SHA,RELEASE_ENABLED:'true',LOCAL_ONLY:'true',CHANNEL:'stable',GITHUB_REF:'refs/heads/main',RELEASE_CODE:'12',RELEASE_NAME:'1.1.0',BASELINE_CODE:'10',EAS_REMOTE_CODE:'9'};
test('autorização exige SHA, branch, opt-in local e code monotônico incluindo tags experimentais e EAS',()=>{
 assert.equal(authorizeRelease(e,sha,['experimental-v1.1.0-11']).previous,11);
 for(const patch of [{APPROVED_SHA:'b'.repeat(40)},{GITHUB_EVENT_NAME:'pull_request'},{LOCAL_ONLY:'false'},{SAFETY_APPROVED_SHA:''},{BACKEND_APPROVED_SHA:''},{BACKEND_APPROVED_SHA:'b'.repeat(40)},{GITHUB_REF:'refs/heads/feat/atualizacoes-seguras'},{EAS_REMOTE_CODE:'11'},{RELEASE_CODE:'10'}])assert.throws(()=>authorizeRelease({...e,...patch},sha,[]));
 assert.throws(()=>authorizeRelease(e,sha,['experimental-v1.1.0-12']));
 assert.equal(authorizeRelease({...e,CHANNEL:'experimental'},sha,[]).tag,'experimental-v1.1.0-12');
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
 const h={...e,PURPOSE:'homologation',CHANNEL:'experimental',PUBLISH_REQUESTED:'false',RELEASE_ENABLED:'false',APPROVED_SHA:'',SAFETY_APPROVED_SHA:'',BACKEND_APPROVED_SHA:'',HOMOLOGATION_ENABLED:'true',HOMOLOGATION_APPROVED_SHA:sha,HOMOLOGATION_APPROVED_CODE:'12',INSTALLED_CERT_SHA256:'5d048d46ef4d3c205e94fbde64656192307f70f655f36bb704a8f602142006f8'};
 assert.equal(authorizeHomologation(h,sha,[]).code,12);
 for(const patch of [{PURPOSE:'release'},{CHANNEL:'stable'},{PUBLISH_REQUESTED:'true'},{PUBLISH_REQUESTED:''},{HOMOLOGATION_ENABLED:'false'},{HOMOLOGATION_APPROVED_SHA:''},{HOMOLOGATION_APPROVED_CODE:'13'},{INSTALLED_CERT_SHA256:''},{INSTALLED_CERT_SHA256:'b'.repeat(64)},{LOCAL_ONLY:'false'},{GITHUB_REF:'refs/heads/ci/candidate'},{BASELINE_CODE:'12'}])assert.throws(()=>authorizeHomologation({...h,...patch},sha,[]));
 assert.throws(()=>authorizeRelease({...h,APPROVED_SHA:sha,RELEASE_ENABLED:'true',SAFETY_APPROVED_SHA:sha,BACKEND_APPROVED_SHA:RESERVATION_BACKEND_SHA},sha,[]));
 assert.throws(()=>authorizeHomologation(h,sha,['experimental-v1.1.0-12']));
});

test('workflow de homologação não alcança assinatura do manifesto ou publicação',()=>{
 const yaml=readFileSync(new URL('../../.github/workflows/bevans-update-release.yml',import.meta.url),'utf8');
 assert.match(yaml,/  prepare:\n    needs: \[authorize, build\]\n    if: inputs\.purpose == 'release'/);
 assert.match(yaml,/  publish:\n    needs: \[authorize, prepare\]\n    if: inputs\.purpose == 'release' && inputs\.publish == true/);
 assert.match(yaml,/homologation-signed/);
 assert.match(yaml,/inputs\.purpose == 'homologation' && vars\.BEVANS_HOMOLOGATION_TRANSFER_PUBLIC_KEY/);
 assert.match(yaml,/path: \$\{\{ runner\.temp \}\}\/sealed\/\*\.enc/);
 assert.doesNotMatch(yaml.split('  prepare:')[0],/secrets\.BEVANS_RELEASE_MANIFEST_PRIVATE_KEY|secrets\.BEVANS_RELEASE_TRANSFER_PRIVATE_KEY|secrets\.BEVANS_UPDATE_VM_SSH_KEY/);
});
