import {releaseTag,CERT} from '../../packages/updates/index.ts';
import {classifyChanges} from '../../packages/updates/classify.ts';
// Revisão da API fixada no contrato de reserva; atualizar junto da matriz e CI.
export const RESERVATION_BACKEND_SHA='ffea409cfbf86a3670793b70fb938492056a4713';
export function verifyAndroidImpact(paths){
 ensure(Array.isArray(paths)&&paths.every(p=>typeof p==='string'&&p.length>0),'Lista de alterações inválida.');
 ensure(classifyChanges(paths).android,'Sem alterações Android/compartilhadas desde a última versão distribuída.');
}
const ensure=(ok,msg)=>{if(!ok)throw Error(msg);};
function authorizeCandidate(e,checkout,names){
 const channel=e.CHANNEL,sha=e.EXPECTED_SHA,code=Number(e.RELEASE_CODE),name=e.RELEASE_NAME;
 ensure(e.GITHUB_REPOSITORY==='pethersonzada/bevans-frontend'&&e.GITHUB_EVENT_NAME==='workflow_dispatch'&&e.GITHUB_SHA===sha&&/^[a-f0-9]{40}$/.test(sha||'')&&checkout===sha,'Revisão não autorizada.');
 ensure(e.LOCAL_ONLY==='true','Build local não autorizado.');
 ensure(['stable','experimental'].includes(channel)&&e.GITHUB_REF==='refs/heads/main','Ambos os canais exigem a main protegida.');
 ensure([e.RELEASE_CODE,e.BASELINE_CODE,e.EAS_REMOTE_CODE].every(x=>/^[1-9]\d*$/.test(x||'')&&Number.isSafeInteger(Number(x))&&Number(x)<=2147483647),'Baseline/code inválido.');
 ensure(Number(e.BASELINE_CODE)>=Number(e.EAS_REMOTE_CODE),'Baseline inferior ao versionCode remoto EAS auditado.');
 const tag=releaseTag(name,code,channel);
 const versions=names.map(n=>/^(?:experimental-)?v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-([1-9]\d*)$/.exec(n)).filter(Boolean).map(m=>Number(m[1]));
 const previous=Math.max(Number(e.BASELINE_CODE),Number(e.EAS_REMOTE_CODE),...versions);
 ensure(code>previous&&!names.includes(tag),'versionCode já utilizado ou inferior ao último autorizado.');
 return {sha,channel,tag,code,previous};
}
// A homologação é uma autorização de build, nunca uma autorização de distribuição.
export function authorizeHomologation(e,checkout,names){
 const candidate=authorizeCandidate(e,checkout,names);
 ensure(e.PURPOSE==='homologation'&&e.CHANNEL==='experimental'&&e.PUBLISH_REQUESTED==='false','Homologação exclusivamente experimental e sem publicação.');
 ensure(e.HOMOLOGATION_ENABLED==='true'&&e.HOMOLOGATION_APPROVED_SHA===candidate.sha&&e.HOMOLOGATION_APPROVED_CODE===e.RELEASE_CODE,'Build de homologação sem autorização exata de SHA/code.');
 ensure(e.INSTALLED_CERT_SHA256===CERT,'Certificado do aparelho ainda não conferido ou incompatível.');
 return candidate;
}
export function authorizeRelease(e,checkout,names){
 const candidate=authorizeCandidate(e,checkout,names);
 ensure((e.PURPOSE===undefined||e.PURPOSE==='release')&&e.APPROVED_SHA===candidate.sha&&e.RELEASE_ENABLED==='true','Release local não habilitada ou SHA não aprovado.');
 ensure(e.SAFETY_APPROVED_SHA===candidate.sha&&e.BACKEND_APPROVED_SHA===RESERVATION_BACKEND_SHA,'Homologação física e backend da reserva ainda não aprovados.');
 return candidate;
}
export function verifyEnvironment(env,policies,branch){
 ensure(env&&Array.isArray(env.protection_rules),'Ambiente inexistente.');
 const approval=env.protection_rules.find(x=>x.type==='required_reviewers');
 ensure(approval?.prevent_self_review===true&&Array.isArray(approval.reviewers)&&approval.reviewers.length>0,'Ambiente sem revisão independente obrigatória.');
 ensure(env.can_admins_bypass===false,'Ambiente permite bypass administrativo.');
 ensure(env.deployment_branch_policy?.custom_branch_policies===true&&Array.isArray(policies)&&policies.length>0,'Ambiente sem política explícita de branches.');
 const allowed=['main'];
 ensure(policies.every(p=>p.type==='branch'&&allowed.includes(p.name))&&policies.some(p=>p.name===branch),'Política de branch insegura ou incompatível.');
}
