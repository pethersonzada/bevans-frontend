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
 ensure(e.PURPOSE==='homologation'&&e.HOMOLOGATION_APPROVED_CHANNEL===candidate.channel&&e.PUBLISH_REQUESTED==='false','Homologação exige canal autorizado e nenhuma publicação.');
 ensure(e.HOMOLOGATION_ENABLED==='true'&&e.HOMOLOGATION_APPROVED_SHA===candidate.sha&&e.HOMOLOGATION_APPROVED_CODE===e.RELEASE_CODE,'Build de homologação sem autorização exata de SHA/code.');
 ensure(e.INSTALLED_CERT_SHA256===CERT,'Certificado do aparelho ainda não conferido ou incompatível.');
 return candidate;
}
export function authorizeRelease(e,checkout,names){
 const candidate=authorizeCandidate(e,checkout,names);
 ensure(e.PURPOSE==='release'&&e.APPROVED_SHA===candidate.sha&&e.RELEASE_ENABLED==='true','Release local não habilitada ou SHA não aprovado.');
 ensure(e.SAFETY_APPROVED_SHA===candidate.sha&&e.BACKEND_APPROVED_SHA===RESERVATION_BACKEND_SHA,'Homologação física e backend da reserva ainda não aprovados.');
 return {...candidate,promotion:approvedArtifacts(e)};
}
// Aprovação humana do par exato, não apenas do código-fonte. Valores públicos, não secrets.
export function approvedArtifacts(e){
 let a;
 try{a=JSON.parse(e.APPROVED_ARTIFACTS||'');}catch{throw Error('Aprovação dos hashes do APK ausente ou inválida.');}
 const fields=['sha','channel','versionCode','versionName','runId','runAttempt','arm64Sha256','universalSha256'];
 ensure(a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).length===fields.length&&fields.every(k=>Object.hasOwn(a,k)),'Registro de aprovação incompleto.');
 ensure(a.sha===e.EXPECTED_SHA&&a.channel===e.CHANNEL&&a.versionCode===Number(e.RELEASE_CODE)&&a.versionName===e.RELEASE_NAME,'Aprovação não corresponde a SHA/canal/versão.');
 ensure([a.runId,a.runAttempt].every(x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)),'Run/attempt inválido.');
 ensure([a.arm64Sha256,a.universalSha256].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x))&&a.arm64Sha256!==a.universalSha256,'Hashes do par inválidos.');
 return a;
}
export function verifyPromotionSource(run,artifacts,jobs,approval){
 ensure(run&&String(run.id)===approval.runId&&String(run.run_attempt)===approval.runAttempt&&run.workflow_id===455121757&&run.event==='workflow_dispatch'&&run.head_branch==='main'&&run.head_sha===approval.sha&&run.status==='completed'&&run.conclusion==='success'&&run.repository?.full_name==='pethersonzada/bevans-frontend'&&run.head_repository?.full_name==='pethersonzada/bevans-frontend','Origem da homologação não aprovada.');
 for(const variant of ['arm64','universal']){
  const match=artifacts.filter(a=>a.name==='promotion-signed-'+variant);
  ensure(match.length===1&&match[0].expired===false&&Number.isSafeInteger(match[0].id)&&match[0].size_in_bytes>0,'Artifact de homologação ausente, duplicado ou expirado: '+variant);
  ensure(jobs.some(j=>j.name==='build ('+variant+')'&&j.status==='completed'&&j.conclusion==='success'),'Build de homologação sem sucesso: '+variant);
 }
}
export function verifyPromotedManifest(m,a){
 ensure(m.commitSha===a.sha&&m.channel===a.channel&&m.versionCode===a.versionCode&&m.versionName===a.versionName&&m.provenance?.runId===a.runId&&m.provenance?.runAttempt===a.runAttempt,'Proveniência do manifesto diverge da aprovação.');
 ensure(Array.isArray(m.artifacts)&&m.artifacts.length===2&&['arm64','universal'].every(v=>m.artifacts.filter(x=>x.variant===v&&x.sha256===a[v+'Sha256']).length===1),'Hashes do manifesto divergem do APK homologado.');
}
export const RELEASE_OWNER=Object.freeze({login:'pethersonzada',id:147556184});
// Default independente. O modo solo é opt-in explícito e só permite o proprietário real.
export function approvalMode(e){
 const mode=e.REVIEW_MODE||'independent';
 ensure(['independent','owner'].includes(mode),'Modo de revisão inválido.');
 if(mode==='owner')ensure(e.GITHUB_ACTOR===RELEASE_OWNER.login&&e.GITHUB_ACTOR_ID===String(RELEASE_OWNER.id)&&e.GITHUB_TRIGGERING_ACTOR===RELEASE_OWNER.login,'Somente o proprietário pode iniciar ou repetir uma release solo.');
 return mode;
}
export function verifyEnvironment(env,policies,branch,mode='independent'){
 ensure(env&&Array.isArray(env.protection_rules),'Ambiente inexistente.');
 const approval=env.protection_rules.find(x=>x.type==='required_reviewers');
 ensure(['independent','owner'].includes(mode),'Modo de revisão inválido.');
 ensure(Array.isArray(approval?.reviewers)&&approval.reviewers.length>0,'Ambiente sem aprovação humana obrigatória.');
 if(mode==='independent')ensure(approval.prevent_self_review===true,'Ambiente sem revisão independente obrigatória.');
 else{
  const reviewer=approval.reviewers[0];
  ensure(approval.prevent_self_review===false&&approval.reviewers.length===1&&reviewer.type==='User'&&reviewer.reviewer?.id===RELEASE_OWNER.id&&reviewer.reviewer?.login===RELEASE_OWNER.login,'Ambiente solo exige somente o proprietário como revisor.');
 }
 ensure(env.can_admins_bypass===false,'Ambiente permite bypass administrativo.');
 ensure(env.deployment_branch_policy?.custom_branch_policies===true&&Array.isArray(policies)&&policies.length>0,'Ambiente sem política explícita de branches.');
 const allowed=['main'];
 ensure(policies.every(p=>p.type==='branch'&&allowed.includes(p.name))&&policies.some(p=>p.name===branch),'Política de branch insegura ou incompatível.');
}
