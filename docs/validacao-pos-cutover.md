# Verificação operacional pós-cutover — 15/12/2026

O monorepo é oficial. Smoke público [49556468684](https://github.com/pethersonzada/bevans-frontend/actions/runs/49556468684): SHA 2feec77449987cb9dfa539f86d12ed75f34a54b1, HTTP 200 nas rotas Web, /health e preflight, 401 anônimo em canais. Não prova implantação da distribuição, grants, versão instalada ou autenticação de conta. Backend main ffea409cfbf86a3670793b70fb938492056a4713. Nenhuma mudança real de VM ou credenciais neste trabalho.

## PowerShell — inventário sem valores secretos

```powershell
gh auth status -h github.com
gh repo view pethersonzada/bevans-frontend --json defaultBranchRef,description,url
gh pr checks 176 -R pethersonzada/bevans-frontend
gh pr checks 177 -R pethersonzada/bevans-frontend
gh pr checks 178 -R pethersonzada/bevans-frontend
gh pr checks 151 -R pethersonzada/bevans-backend
gh secret list -R pethersonzada/bevans-frontend
# Listar exclusivamente nomes de variáveis e metadados de ambientes
gh api --paginate repos/pethersonzada/bevans-frontend/actions/variables --jq '.variables[].name'
gh api repos/pethersonzada/bevans-frontend/environments --jq '.environments[] | {name,protection_rules:[.protection_rules[].type]}'
foreach ($environment in @('android-release-build','android-release-manifest','android-release-publish')) {
  gh secret list -R pethersonzada/bevans-frontend --env $environment
  gh api "repos/pethersonzada/bevans-frontend/environments/$environment/deployment-branch-policies" --jq '.branch_policies[] | {name,type}'
}
```

Se necessário, retirar apenas o escopo delete_repo do OAuth gerenciado pelo CLI: `gh auth refresh -h github.com --remove-scopes delete_repo` e conferir `gh auth status -h github.com`. Não usar logout. Se GH_TOKEN/GITHUB_TOKEN substitui a autenticação, gerir o PAT no console correspondente sem imprimir o valor.

Descrição do repo (alteração administrativa separada e não feita pelo conector): `gh repo edit pethersonzada/bevans-frontend --description "Monorepo BeVans: Android React Native/Expo, WebApp Next.js e contratos compartilhados para transporte escolar e universitário."`

## Termius — diagnóstico, sem alterar VM

```bash
date -Is
free -h
df -h /var/lib
sudo ss -lntp
ps -eo user,pid,comm | awk '$3=="java"'
sudo systemctl is-active nginx postgresql bevans-backend.service bevans-update-retention.timer
sudo stat -c '%a %U:%G %n' /var/lib/bevans /var/lib/bevans/updates /var/lib/bevans/updates/read.lock /etc/bevans/update-publish.json 2>/dev/null || true
sudo python3 - <<'PY'
from pathlib import Path
import json, re
root=Path('/var/lib/bevans/updates')
cfg=Path('/etc/bevans/update-publish.json')
if cfg.is_file():
    c=json.loads(cfg.read_text())
    print('Config:', {k:c.get(k) for k in ('enabled','retentionEnabled','quotaBytes','reserveBytes','baselineVersionCode')})
else: print('Config ausente')
g=root/'grants.txt'
for channel in ('stable','experimental'):
    count=sum(1 for line in g.read_text().splitlines() if re.fullmatch(channel+r' [^\s]+',line)) if g.is_file() else None
    print(channel,'grants:',count)
    for name in ('current','previous'):
        p=root/channel/name
        raw=p.read_text().strip() if p.is_file() and not p.is_symlink() else ''
        valid=bool(re.fullmatch(r'[1-9][0-9]{0,9}',raw))
        print(channel,name,raw if valid else 'ausente/invalido')
        if name=='current' and valid:
            for f in ('update-manifest.json','update-manifest.json.sig','bevans-arm64.apk','bevans-universal.apk','checksums.sha256'):
                x=root/channel/raw/f
                print(' ',f,x.stat().st_size if x.is_file() and not x.is_symlink() else 'ausente/invalido')
p=root/'highwater'
raw=p.read_text().strip() if p.is_file() and not p.is_symlink() else ''
print('highwater:',raw if re.fullmatch(r'[0-9]{1,10}',raw) else 'ausente/invalido')
for proc in Path('/proc').iterdir():
    if not proc.name.isdigit(): continue
    try:
        if (proc/'comm').read_text().strip()!='java': continue
        data=dict(v.split(b'=',1) for v in (proc/'environ').read_bytes().split(b'\0') if b'=' in v)
        for key in (b'APP_UPDATES_DISTRIBUTION_ENABLED',b'APP_UPDATE_MAINTENANCE_ENABLED'):
            value=data.get(key,b'absent')
            print('java',proc.name,key.decode(),value.decode() if value in (b'true',b'false',b'absent') else 'valor nao booleano')
    except (OSError, ValueError): pass
PY
sudo test ! -f /var/lib/bevans/updates/manifest-public.pem || sudo openssl pkey -pubin -in /var/lib/bevans/updates/manifest-public.pem -outform DER | sha256sum
```

Os indicadores de ambiente não substituem a confirmação da configuração efetiva do Spring (argumentos/perfis podem sobrepor). Não publicar UIDs ou conteúdo de config/env. Não executar setup, alterar grants, reiniciar serviço ou habilitar flags. Para verificar migration 039, escolher banco correto após inventário e consultar apenas to_regclass('public.reservas_atualizacao') e to_regclass('public.escritas_atualizacao'); ajustar schema se necessário. Não aplicar SQL.

## Dispositivo exclusivo de teste

```powershell
adb devices
adb shell dumpsys package com.bevans.app | Select-String 'versionCode=|versionName='
adb shell getprop ro.product.cpu.abilist
adb shell getprop ro.build.version.sdk
$apkPath = (adb shell pm path com.bevans.app | Select-String '^package:.*base\.apk' | Select-Object -First 1).Line -replace '^package:',''
if (-not $apkPath) { throw 'APK base não localizado' }
adb pull $apkPath .\bevans-installed-base.apk
apksigner verify --print-certs .\bevans-installed-base.apk
Get-FileHash .\bevans-installed-base.apk -Algorithm SHA256
```

SDK build-tools com apksigner no PATH; preservar APK local privado, não enviar ao GitHub. Certificado esperado histórico 5d048d46ef4d3c205e94fbde64656192307f70f655f36bb704a8f602142006f8. Confirmar no dispositivo real de teste; não presumir versionCode 1. Conferir EAS dashboard, builds e maior code remoto sem alterar versão; VM highwater global e ledger de todas as versões. Se módulo schema 2 e chave pública pinada não estiverem no APK instalado, bootstrap manual privado uma única vez com code maior e assinatura original. Não desinstalar. Homologar a sequência do [runbook](runbook-atualizacoes.md) em aparelho teste, com contas descartáveis, sem produção e sem viagem de motorista real.

Depois de aprovação separada, instalar sobre a versão existente com `adb install -r caminho-do-apk.apk` no aparelho de laboratório (não em motorista); testar sessão, preferências, viagem ativa bloqueada, PiP/GPS, Wi-Fi, retomada, falta de espaço, corrupção, troca de conta, revogação, recusa e morte do processo. Registrar SHAs, code, certificado, versão Android, resultados, sem PII. Não liberar canal estável até confirmação independente e rollback.
