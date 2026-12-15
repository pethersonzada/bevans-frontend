import {execFileSync} from 'node:child_process';
import {authorizeRelease,authorizeHomologation,verifyEnvironment,verifyAndroidImpact,verifyPromotionSource,approvalMode} from './release-policy.mjs';
const e=process.env;
const run=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',maxBuffer:20*1024*1024});
const checkout=run('git',['rev-parse','HEAD']).trim();
const reviewMode=approvalMode(e);
// Seleção fechada; homologação não utiliza as aprovações de distribuição.
if(!['release','homologation'].includes(e.PURPOSE))throw Error('Finalidade inválida.');
const authorize=e.PURPOSE==='homologation'?authorizeHomologation:authorizeRelease;
authorize(e,checkout,[]);
// Baseline: SHA efetivamente distribuído no canal alvo, conferido no ledger e aprovado pelo operador.
// Não usar o último commit Web nem um SHA arbitrário para contornar a classificação.
const previous=e.LAST_ANDROID_SHA;
if(!/^[a-f0-9]{40}$/.test(previous||''))throw Error('SHA da última distribuição Android não auditado.');
run('git',['merge-base','--is-ancestor',previous,checkout]);
const paths=run('git',['diff','--name-only','--no-renames','-z',previous,checkout]).split('\0').filter(Boolean);
verifyAndroidImpact(paths);
const remote=run('git',['ls-remote','--tags','https://github.com/pethersonzada/bevans-frontend.git']);
const names=remote.split('\n').map(line=>line.split('\t')[1]?.replace(/^refs\/tags\//,'').replace(/\^\{\}$/,'')).filter(Boolean);
const releases=JSON.parse(run('gh',['api','--paginate','--slurp','repos/pethersonzada/bevans-frontend/releases?per_page=100'])).flat();
for(const r of releases)names.push(r.tag_name);
const approved=authorize(e,checkout,names);
if(e.PURPOSE==='release'){
 const a=approved.promotion,root='repos/pethersonzada/bevans-frontend/actions/runs/'+a.runId;
 const source=JSON.parse(run('gh',['api',root]));
 const artifacts=JSON.parse(run('gh',['api','--paginate','--slurp',root+'/artifacts?per_page=100'])).flatMap(p=>p.artifacts);
 const jobs=JSON.parse(run('gh',['api','--paginate','--slurp',root+'/attempts/'+a.runAttempt+'/jobs?per_page=100'])).flatMap(p=>p.jobs);
 verifyPromotionSource(source,artifacts,jobs,a);
}
for(const name of (e.PURPOSE==='homologation'?['android-release-build']:['android-release-build','android-release-manifest','android-release-publish'])){
 const path='repos/pethersonzada/bevans-frontend/environments/'+name;
 const env=JSON.parse(run('gh',['api',path]));
 const pages=JSON.parse(run('gh',['api','--paginate','--slurp',path+'/deployment-branch-policies?per_page=100']));
 verifyEnvironment(env,pages.flatMap(p=>p.branch_policies),e.GITHUB_REF.replace('refs/heads/',''),reviewMode);
}
console.log(JSON.stringify(approved));
