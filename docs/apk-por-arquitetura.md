# APK de homologação por arquitetura

O workflow Android Preview APK aceita a opção `arquitetura`:

- universal (padrão): mantém ARM32, ARM64, x86 e x86_64.
- arm64: gera APK somente para dispositivos ARM64.

Ambos utilizam o perfil preview e a assinatura existente, sem mudar pacote, API, credenciais ou código de navegação. A arquitetura é configurada nas propriedades Gradle do runner, antes do build local do EAS. O ZIP do APK é inspecionado para garantir as ABIs reais antes de publicar o artefato.

O artefato ARM64 tem nome bevans-preview-arm64; o universal mantém bevans-preview. O SHA-256 individual e a revisão continuam presentes.

Antes de instalar, confirme a ABI do dispositivo com `adb shell getprop ro.product.cpu.abilist`. A variante ARM64 não substitui o universal para dispositivos que não suportam arm64-v8a.

O tamanho de aproximadamente 70 MiB é uma estimativa da inspeção do APK universal anterior, não um resultado de compilação. Registrar tamanho real, assinatura, hash, instalação e homologação física após gerar o candidato.
