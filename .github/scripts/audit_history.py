#!/usr/bin/env python3
"""Inventário de histórico sem divulgar valores, caminhos sensíveis ou SHAs de segredos."""
import collections
import json
import re
import subprocess
import sys

PATTERNS={
 "chave_privada_pem":re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----(?:\r?\n|\\n)[A-Za-z0-9+/=]{48,}"),
 "github_token":re.compile(rb"(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,})"),
 "aws_access_key":re.compile(rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
 "stripe_live":re.compile(rb"\bsk_live_[A-Za-z0-9]{20,}\b"),
 "google_api_publica_contextual":re.compile(rb"AIza[A-Za-z0-9_-]{35}"),
}
def path_kind(path):
 p=path.lower().replace("\\","/")
 if re.search(r"\.(apk|aab|apks)$",p):return "android_binario"
 if re.search(r"\.(jks|keystore|p12|pfx|key|pem)$",p):return "material_criptografico_revisar"
 if re.search(r"(?:^|/)(?:google-services\.json|service[-_]?account[^/]*\.json|firebase[-_]?admin[^/]*\.json|\.env(?:\.[^/]+)?)$",p):return "configuracao_revisar"
 return None

def git(repo,*args):
 return subprocess.check_output(["git","-C",repo,*args])
def audit(repo):
 raw=git(repo,"rev-list","--objects","--all").splitlines()
 objects={}
 for line in raw:
  sha,_,name=line.partition(b" ")
  if len(sha) in (40,64):objects[sha]=name.decode("utf-8","replace")
 check=subprocess.run(["git","-C",repo,"cat-file","--batch-check=%(objectname) %(objecttype) %(objectsize)"],
    input=b"\n".join(objects)+b"\n",stdout=subprocess.PIPE,check=True).stdout.splitlines()
 counters=collections.Counter();paths=collections.Counter();matches=collections.Counter()
 with subprocess.Popen(["git","-C",repo,"cat-file","--batch"],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as p:
  for line in check:
   sha,typ,size=line.split()
   if typ!=b"blob":continue
   size=int(size);counters["blobs"]+=1
   kind=path_kind(objects.get(sha,""))
   if kind:paths[kind]+=1
   if size>8*1024*1024:
    counters["blobs_maiores_que_8MiB_nao_vasculhados"]+=1;continue
   p.stdin.write(sha+b"\n");p.stdin.flush()
   header=p.stdout.readline().split()
   if len(header)!=3 or header[0]!=sha or int(header[2])!=size:raise RuntimeError("cat-file divergente")
   body=p.stdout.read(size)
   if len(body)!=size or p.stdout.read(1)!=b"\n":raise RuntimeError("blob truncado")
   counters["blobs_vasculhados"]+=1
   for name,rx in PATTERNS.items():
    if rx.search(body):matches[name]+=1
  p.stdin.close()
  if p.wait()!=0:raise RuntimeError("cat-file falhou")
 tags=git(repo,"for-each-ref","--format=%(refname:short)","refs/tags").splitlines()
 print(json.dumps({"repo":repo,"objects":dict(counters),"path_candidates":dict(paths),"pattern_candidates":dict(matches),"tags_count":len(tags)},sort_keys=True))
 # Resultados são candidatos, não prova de validade ou acesso a credenciais.
 # Não se publica um ponteiro para um segredo histórico em logs públicos.
if __name__=="__main__":
 for repo in sys.argv[1:]:audit(repo)
