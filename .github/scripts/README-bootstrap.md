# Evidência Android para bootstrap BeVans

Execução **local e somente leitura**. Não instala APK, não executa `adb install`, não publica release e não altera a produção.

## 1. Inspecionar a instalação existente

No checkout do repositório, com Android SDK Build Tools (`adb`, `aapt`, `apksigner`) no PATH, aparelho conectado e depuração USB autorizada:

```sh
adb devices
python3 .github/scripts/bootstrap-device.py
```

A saída JSON informa `installed` (versionCode instalado) e `certificateSha256` (certificado validado contra `packages/updates/index.ts`). Se o certificado não coincidir, interrompa o procedimento. Não reinstale nem desinstale o aplicativo para tentar corrigir a divergência: isso pode afetar dados locais e viagens em andamento.

## 2. Levantar os limites externos

Antes de calcular versões, obtenha **evidências verificáveis** de:

- `remote`: versionCode remoto vigente no EAS, consultado com acesso autorizado ao projeto.
- `distributed`: maior versionCode já distribuído, incluindo APKs de homologação e canais privados.
- `highwater`: maior versionCode reservado ou já usado em qualquer trilha de release.

Não substitua esses valores por números presumidos nem use a versão instalada como se fosse a versão remota. O `appVersionSource` do EAS é `remote`.

## 3. Calcular pisos e verificar um APK candidato

```sh
python3 .github/scripts/bootstrap-device.py --remote REMOTE --distributed DISTRIBUTED --highwater HIGHWATER
python3 .github/scripts/bootstrap-device.py --remote REMOTE --distributed DISTRIBUTED --highwater HIGHWATER --candidate-apk /caminho/para/bootstrap.apk
```

Substitua os marcadores por números **auditados**. A primeira saída fornece `bootstrapMinimum` e `secondMinimum`. A segunda também verifica identidade, certificado, versionCode e SHA-256 do candidato, sem instalar o arquivo.

A compilação assinada exige a **mesma identidade de assinatura** da instalação existente. Não crie nem troque keystore, não faça build/publish sem as aprovações e gates do workflow de homologação. Preserve a instalação e dados do dispositivo.

## 4. Testes sem dispositivo

```sh
python3 -m unittest discover -s .github/scripts -p test_bootstrap.py -v
```

Os testes usam ferramentas simuladas. Passar nos testes não comprova a posse do keystore, o estado remoto do EAS nem a compatibilidade real do APK no aparelho.
