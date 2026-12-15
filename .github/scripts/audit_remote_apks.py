#!/usr/bin/env python3
"""Audita ZIPs de artifacts existentes; nunca publica APK, token ou conteúdo bruto."""
import collections
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tempfile
import zipfile
from audit_history import PATTERNS,path_kind

REPO="pethersonzada/bevans-frontend"
IDS=(16696548849,16696525235,16696406895,16695548781,16626644992,16551602349,16549126976,
16465615569,16458707654,16431363519,16192059064,16177178919,16175071255,16171151717,
16165952241,16129150831,16112590924)
CERT="5d048d46ef4d3c205e94fbde64656192307f70f655f36bb704a8f602142006f8"
MiB=1024*1024

def run(args,timeout=120):
 return subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=timeout)
def sdk_tool(name):
 root=Path(os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or "/nonexistent")
 tools=sorted(root.glob("build-tools/*/"+name),key=lambda x:tuple(int(n) for n in re.findall(r"\d+",x.parent.name)),reverse=True)
 return str(tools[0]) if tools else shutil.which(name)

def scan(z,limit):
 found=collections.Counter();paths=collections.Counter();remaining=limit;skipped=0
 for item in z.infolist():
  name=item.filename
  p=PurePosixPath(name)
  if p.is_absolute() or ".." in p.parts or "\\" in name:raise ValueError("nome inseguro")
  kind=path_kind(name)
  if kind:paths[kind]+=1
  if item.is_dir():continue
  if item.file_size>remaining or item.file_size>128*MiB:
   skipped+=1;continue
  remaining-=item.file_size
  seen=set();tail=b""
  with z.open(item) as src:
   for chunk in iter(lambda:src.read(MiB),b""):
    block=tail+chunk
    for k,rx in PATTERNS.items():
     if k not in seen and rx.search(block):seen.add(k)
    tail=block[-512:]
  found.update(seen)
 return {"pattern_candidates":dict(found),"path_candidates":dict(paths),"entries_skipped":skipped}

def inspect(id):
 report={"artifact_id":id}
 meta=run(["gh","api",f"repos/{REPO}/actions/artifacts/{id}"])
 if meta.returncode:
  report["status"]="metadata_indisponivel";return report
 m=json.loads(meta.stdout)
 report.update(name=m.get("name"),run=m.get("workflow_run",{}).get("id"),expired=m.get("expired"),archive_bytes=m.get("size_in_bytes"))
 if m.get("expired"):report["status"]="expirado";return report
 if not 0<m.get("size_in_bytes",0)<=256*MiB:report["status"]="tamanho_recusado";return report
 with tempfile.TemporaryDirectory() as tmp:
  archive=Path(tmp)/"artifact.zip"
  with archive.open("wb") as out:
   p=subprocess.run(["gh","api",f"repos/{REPO}/actions/artifacts/{id}/zip"],stdout=out,stderr=subprocess.DEVNULL,timeout=120)
  if p.returncode or archive.stat().st_size>256*MiB:report["status"]="download_indisponivel";return report
  with zipfile.ZipFile(archive) as z:
   infos=z.infolist();apk=[i for i in infos if not i.is_dir() and i.filename.lower().endswith(".apk")]
   report["archive_entries"]=len(infos);report["apk_count"]=len(apk)
   # Arquivo externo: somente metadata e nomes; não varrer APK duas vezes.
   others=[i for i in infos if i not in apk and not i.is_dir()]
   extra=collections.Counter();path_hits=collections.Counter()
   for i in infos:
    name=PurePosixPath(i.filename)
    if name.is_absolute() or ".." in name.parts or "\\" in i.filename:raise ValueError("nome inseguro")
    k=path_kind(i.filename)
    if k:path_hits[k]+=1
   for i in others:
    if i.file_size<=MiB:
     data=z.read(i)
     for k,rx in PATTERNS.items():
      if rx.search(data):extra[k]+=1
   report["outer_pattern_candidates"]=dict(extra);report["outer_path_candidates"]=dict(path_hits)
   if len(apk)!=1 or not 0<apk[0].file_size<=256*MiB:
    report["status"]="identidade_indeterminada";return report
   path=Path(tmp)/"candidate.apk"
   with z.open(apk[0]) as src,path.open("wb") as dst:shutil.copyfileobj(src,dst,MiB)
  with path.open("rb") as fp:
   digest=hashlib.sha256()
   for block in iter(lambda:fp.read(MiB),b""):digest.update(block)
   report["apk_sha256"]=digest.hexdigest()
  signer=sdk_tool("apksigner");aapt=sdk_tool("aapt")
  if signer:
   sig=run([signer,"verify","--print-certs",str(path)])
   matches=re.findall(rb"certificate SHA-256 digest:\s*([a-fA-F0-9]{64})",sig.stdout)
   report["signature_valid"]=sig.returncode==0
   report["certificate_sha256"]=[x.decode().lower() for x in matches]
   report["certificate_expected"]=sig.returncode==0 and bool(matches) and all(x.decode().lower()==CERT for x in matches)
  if aapt:
   badging=run([aapt,"dump","badging",str(path)])
   match=re.search(rb"package: name='([A-Za-z0-9_.]+)' versionCode='([0-9]+)' versionName='([A-Za-z0-9_.+-]{1,64})'",badging.stdout)
   if match:report.update(package=match[1].decode(),versionCode=int(match[2]),versionName=match[3].decode(),package_expected=match[1]==b"com.bevans.app")
  with zipfile.ZipFile(path) as inner:report["embedded_scan"]=scan(inner,512*MiB)
  report["status"]="inspecionado"
  return report

if __name__=="__main__":
 for i in IDS:
  try:r=inspect(i)
  except (OSError,ValueError,zipfile.BadZipFile,subprocess.TimeoutExpired,KeyError,RuntimeError):r={"artifact_id":i,"status":"falha_inspecao"}
  print(json.dumps(r,sort_keys=True),flush=True)
