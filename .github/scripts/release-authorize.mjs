import {execFileSync} from 'node:child_process';
import {authorizeRelease,verifyEnvironment} from './release-policy.mjs';
const e=process.env;
const run=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',maxBuffer:20*1024*1024});
const checkout=run('git',['rev-parse','HEAD']).trim();
// First reject unauthorized invocations without making a network request.
authorizeRelease(e,checkout,[]);
const remote=run('git',['ls-remote','--tags','https://github.com/pethersonzada/bevans-frontend.git']);
const names=remote.split('\n').map(line=>line.split('\t')[1]?.replace(/^refs\/tags\//,'').replace(/\^\{\}$/,'')).filter(Boolean);
const releases=JSON.parse(run('gh',['api','--paginate','--slurp','repos/pethersonzada/bevans-frontend/releases?per_page=100'])).flat();
for(const r of releases)names.push(r.tag_name);
const approved=authorizeRelease(e,checkout,names);
for(const name of ['android-release-build','android-release-manifest','android-release-publish']){
 const path='repos/pethersonzada/bevans-frontend/environments/'+name;
 const env=JSON.parse(run('gh',['api',path]));
 const pages=JSON.parse(run('gh',['api','--paginate','--slurp',path+'/deployment-branch-policies?per_page=100']));
 verifyEnvironment(env,pages.flatMap(p=>p.branch_policies),e.GITHUB_REF.replace('refs/heads/',''));
}
console.log(JSON.stringify(approved));
