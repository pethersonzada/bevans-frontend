#!/usr/bin/env python3
"""Última triagem semântica; ausência literal é candidato, não prova de inutilidade."""
import json,re,subprocess
from pathlib import Path
def files(root):
 return subprocess.check_output(["git","-C",str(root),"ls-files","-z"]).decode().rstrip("\0").split("\0")
def texts(root,paths):
 out={}
 for name in paths:
  p=root/name
  if p.suffix.lower() in {".ts",".tsx",".js",".jsx",".mjs",".cjs",".java",".kt",".json",".md",".yaml",".yml",".xml",".py",".sh",".gradle",".properties",".css",".html"} and p.name not in {"package-lock.json"} and p.is_file() and p.stat().st_size<2*1024*1024:
   out[name]=p.read_text(errors="replace")
 return out
def audit(root):
 paths=files(root);src=texts(root,paths)
 assets=[p for p in paths if re.search(r"/(?:assets|public/images)/",p) and Path(p).suffix.lower() in {".png",".jpg",".jpeg",".webp",".svg",".ttf"}]
 for p in assets:
  name=Path(p).name
  refs=sorted(k for k,s in src.items() if name in s)
  print(json.dumps(dict(repo=str(root),asset=p,references=refs),ensure_ascii=False))
 dynamic=sorted(k for k,s in src.items() if re.search(r"require\.context|import\.meta\.glob|Asset\.fromModule|readdirSync.*assets|assets/.*\$\{|public/images/.*\$\{|/images/.*\$\{",s))
 print(json.dumps(dict(repo=str(root),dynamic_assets=dynamic)))
 for p in paths:
  if not (p.startswith("apps/mobile/src/components/") or p.startswith("apps/mobile/src/hooks/") or p.startswith("apps/mobile/src/services/") or p.startswith("apps/web/app/components/") or p.startswith("apps/web/app/lib/") or p.startswith("packages/")) or not p.endswith((".ts",".tsx",".jsx",".mjs",".js")) or "/tests/" in p:continue
  stem=Path(p).stem
  if stem in {"index","types","validation"}:continue
  refs=[k for k,s in src.items() if k!=p and re.search(r"(?<![A-Za-z0-9_])"+re.escape(stem)+r"(?![A-Za-z0-9_])",s)]
  if not refs:print(json.dumps(dict(repo=str(root),unreferenced_module_candidate=p)))
 for p,s in src.items():
  if p.endswith("Controller.java"):
   methods=re.findall(r'@(Get|Put|Post|Delete|Patch)Mapping(?:\(([^)]*)\))?',s)
   print(json.dumps(dict(repo=str(root),controller=p,mapping_count=len(methods))))
 # Legacy compatibility endpoints may have installed consumers. No deletion based on counts alone.
audit(Path("."));audit(Path("backend-validation"))
