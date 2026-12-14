#!/usr/bin/env python3
"""Auditoria somente leitura de refs e recursos; nenhum comando de exclusão."""
import json,subprocess,re
from pathlib import Path
FRONT="pethersonzada/bevans-frontend"
BACK="pethersonzada/bevans-backend"
IDS=[16696548849,16696525235,16696406895,16695548781,16626644992,16551602349,16549126976,16465615569,16458707654,16431363519,16192059064,16177178919,16175071255,16171151717,16165952241,16129150831,16112590924]
RUNS=[49160164597,49159142086,49158752286,48997051862,48834107314,48830300173,48660666459,48648237681,48598112178,48108794996,48071769871,48070813159,48064391606,48052432715,47969231818,47935548668]
def run(*args):
 return subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=False)
def git(root,*args):
 p=run("git","-C",str(root),*args)
 if p.returncode:raise RuntimeError("git falhou: "+args[0])
 return p.stdout.decode(errors="replace")
def api(repo,path,key=None):
 p=run("gh","api",f"repos/{repo}/{path}","--paginate","--slurp")
 if p.returncode:return None
 pages=json.loads(p.stdout)
 return [x for page in pages for x in (page[key] if key else page)]
def ancestry(root,tip,base):
 return run("git","-C",str(root),"merge-base","--is-ancestor",tip,base).returncode==0
def refs(root):
 result={}
 for line in git(root,"for-each-ref","--format=%(refname:short) %(objectname)","refs/remotes/origin").splitlines():
  ref,sha=line.split(" ",1)
  if ref!="origin/HEAD":result[ref.removeprefix("origin/")]=sha
 return result
def tree(root,ref):
 return set(git(root,"ls-tree","-r","--name-only",ref).splitlines())
def corpus(root,active):
 # Runtime/config/workflows in active refs, excluding generated locks and historic docs.
 data={}
 for ref in active:
  for line in git(root,"ls-tree","-r",ref).splitlines():
   meta,_,p=line.partition("\t");obj=meta.split()[-1]
   if p.startswith("docs/") or p.endswith(("package-lock.json",".md")):continue
   if not (p.startswith(".github/") or p.endswith((".ts",".tsx",".js",".jsx",".mjs",".cjs",".py",".java",".kt",".yml",".yaml",".json",".xml",".sh",".properties",".gradle"))):continue
   # git show only once per identical blob.
   if obj not in data:
    raw=run("git","-C",str(root),"show",obj)
    if raw.returncode==0 and len(raw.stdout)<=2*1024*1024:data[obj]=(p,raw.stdout.decode(errors="replace"))
 return list(data.values())
def audit(root,repo,integracao):
 r=refs(root);base=r.get(integracao)
 if not base or "main" not in r:raise RuntimeError("refs incompletas")
 pulls=api(repo,"pulls?state=all&per_page=100")
 if pulls is None:raise RuntimeError("PRs indisponiveis")
 open_pr=[p for p in pulls if p["state"]=="open"]
 active={r["main"],base}
 for p in open_pr:
  for side in ("head","base"):
   ref=p[side]["ref"]
   if ref in r:active.add(r[ref])
 data=corpus(root,active)
 current_tree=tree(root,base);main_tree=tree(root,r["main"])
 rows=[]
 for name,sha in sorted(r.items()):
  linked=[p["number"] for p in open_pr if name in (p["head"]["ref"],p["base"]["ref"])]
  pinned=sorted({p for p,s in data if sha in s or (name not in ("main",integracao) and name in s)})
  ancestors=[label for label,tip in [("main",r["main"]),(integracao,base)] if ancestry(root,sha,tip)]
  merged=[]
  for p in pulls:
   m=p.get("merge_commit_sha")
   if p["head"]["sha"]==sha and p.get("merged_at") and m and ancestry(root,m,base):merged.append(p["number"])
  same_tree=run("git","-C",str(root),"diff","--quiet",base,sha).returncode==0
  exclusive=int(git(root,"rev-list","--count",base+".."+sha).strip())
  # git cherry detects patch-equivalent individual commits; a squash merge may instead be confirmed by PR metadata.
  patch=run("git","-C",str(root),"cherry",base,sha)
  unpaired=sum(x.startswith("+ ") for x in patch.stdout.decode().splitlines()) if patch.returncode==0 else None
  recovery=bool(re.search(r"(^|/)(integracao|validacao|backup|rollback|recuperacao|homolog|baseline|release)(/|$)",name,re.I))
  if name in ("main",integracao):cat="ativa"
  elif linked:cat="PR_aberto"
  elif recovery:cat="recuperacao_ou_rastreabilidade"
  elif pinned:cat="referenciada"
  elif ancestors:cat="elegivel_ancestral"
  elif same_tree:cat="equivalencia_arvore_preservar_commits"
  elif merged:cat="squash_ou_merge_confirmado_revisar_commits"
  elif unpaired==0 and exclusive>0:cat="equivalencia_patch_preservar_commits"
  else:cat="exclusivos_ou_abandono_nao_comprovado"
  row=dict(repo=repo,branch=name,sha=sha,classification=cat,ancestors=ancestors,exclusive=exclusive,unpaired=unpaired,merged_pr=merged,open_pr=linked,pins=pinned)
  rows.append(row);print(json.dumps(row,ensure_ascii=False),flush=True)
 workflows=api(repo,"actions/workflows?per_page=100","workflows")
 caches=api(repo,"actions/caches?per_page=100","actions_caches")
 merged_prs={p["number"] for p in pulls if p.get("merged_at")}
 for w in workflows or []:
  path=w["path"];print(json.dumps(dict(repo=repo,workflow_id=w["id"],path=path,state=w["state"],classification="vigente" if path in current_tree else "preservar_main" if path in main_tree else "historico_preservar_runs")))
 for c in caches or []:
  m=re.fullmatch(r"refs/pull/(\d+)/merge",c["ref"])
  print(json.dumps(dict(repo=repo,cache_id=c["id"],ref=c["ref"],classification="elegivel_expiracao_merged" if m and int(m[1]) in merged_prs else "preservar_ou_confirmar")))
 if repo==FRONT:
  # IDs are scanned against active code/config only. A historical audit script is not a runtime consumer.
  data=[(p,s) for p,s in data if not ("audit" in p or "auditoria" in p)]
  for ident in IDS+RUNS:
   print(json.dumps(dict(repo=repo,artifact_or_run=ident,active_references=sorted({p for p,s in data if str(ident) in s}))))
  for p,s in data:
   if p.startswith(".github/workflows/") and ("download-artifact" in s or "gh run download" in s):
    print(json.dumps(dict(repo=repo,download_workflow=p,cross_run=bool(re.search(r"run-id:|gh run download|actions/artifacts/",s)))))
  active_runs=api(repo,"actions/runs?status=in_progress&per_page=100","workflow_runs")
  queued=api(repo,"actions/runs?status=queued&per_page=100","workflow_runs")
  print(json.dumps(dict(repo=repo,active_runs=[{"id":x["id"],"name":x["name"]} for x in (active_runs or [])+(queued or [])],api_complete=active_runs is not None and queued is not None)))
 print(json.dumps(dict(repo=repo,branch_count=len(rows),workflow_count=None if workflows is None else len(workflows),cache_count=None if caches is None else len(caches),open_pr_count=len(open_pr))))
audit(Path("."),FRONT,"integracao/monorepo-frontend")
audit(Path("backend-validation"),BACK,"integracao/fase8-backend")
