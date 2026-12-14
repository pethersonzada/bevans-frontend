import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizeRelease,verifyEnvironment} from '../../.github/scripts/release-policy.mjs';
const sha='a'.repeat(40);
const e={GITHUB_REPOSITORY:'pethersonzada/bevans-frontend',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_SHA:sha,EXPECTED_SHA:sha,APPROVED_SHA:sha,SAFETY_APPROVED_SHA:sha,BACKEND_APPROVED_SHA:'b'.repeat(40),RELEASE_ENABLED:'true',LOCAL_ONLY:'true',CHANNEL:'stable',GITHUB_REF:'refs/heads/main',RELEASE_CODE:'12',RELEASE_NAME:'1.1.0',BASELINE_CODE:'10',EAS_REMOTE_CODE:'9'};
test('autorização exige SHA, branch, opt-in local e code monotônico incluindo tags experimentais e EAS',()=>{
 assert.equal(authorizeRelease(e,sha,['experimental-v1.1.0-11']).previous,11);
 for(const patch of [{APPROVED_SHA:'b'.repeat(40)},{GITHUB_EVENT_NAME:'pull_request'},{LOCAL_ONLY:'false'},{SAFETY_APPROVED_SHA:''},{BACKEND_APPROVED_SHA:''},{GITHUB_REF:'refs/heads/feat/atualizacoes-seguras'},{EAS_REMOTE_CODE:'11'},{RELEASE_CODE:'10'}])assert.throws(()=>authorizeRelease({...e,...patch},sha,[]));
 assert.throws(()=>authorizeRelease(e,sha,['experimental-v1.1.0-12']));
 assert.equal(authorizeRelease({...e,CHANNEL:'experimental',GITHUB_REF:'refs/heads/integracao/monorepo-frontend'},sha,[]).tag,'experimental-v1.1.0-12');
});
test('ambiente sem revisão independente, bypass ou branch curinga é recusado',()=>{
 const env={protection_rules:[{type:'required_reviewers',prevent_self_review:true,reviewers:[{type:'User'}]}],deployment_branch_policy:{custom_branch_policies:true},can_admins_bypass:false};
 const policies=[{type:'branch',name:'main'},{type:'branch',name:'integracao/monorepo-frontend'}];
 assert.doesNotThrow(()=>verifyEnvironment(env,policies,'main'));
 assert.throws(()=>verifyEnvironment({...env,protection_rules:[]},policies,'main'));
 assert.throws(()=>verifyEnvironment({...env,can_admins_bypass:true},policies,'main'));
 assert.throws(()=>verifyEnvironment(env,[{type:'branch',name:'*'}],'main'));
 assert.throws(()=>verifyEnvironment(env,[{type:'branch',name:'main'}],'integracao/monorepo-frontend'));
});

test('authorize e publish exigem os mesmos gates de segurança e baseline',()=>{
 const yaml=readFileSync(new URL('../../.github/workflows/bevans-update-release.yml',import.meta.url),'utf8');
 for(const name of ['SAFETY_APPROVED_SHA','BACKEND_APPROVED_SHA','LOCAL_ONLY','BASELINE_CODE','EAS_REMOTE_CODE'])assert.equal((yaml.match(new RegExp('^\\s+'+name+':','gm'))||[]).length,2,name);
});
