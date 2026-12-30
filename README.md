# BeVans frontend — Android e Web

Repositório oficial do frontend BeVans. A main contém o monorepo consolidado pelo PR #151, merge `2feec77449987cb9dfa539f86d12ed75f34a54b1`. O site e painel Web usam o projeto Vercel existente em https://bevans-webapp.vercel.app. READY não substitui smoke público ou homologação autenticada.

## Estrutura e execução

- [apps/mobile](apps/mobile/README.md): React Native / Expo, Android, motoristas e passageiros.
- [apps/web](apps/web/README.md): Next.js, site e painel Web.
- [packages](packages/README.md): contratos compartilhados entre plataformas.
- [Backend](https://github.com/pethersonzada/bevans-backend): API Spring Boot; [agente](https://github.com/pethersonzada/bevans-agente): projeto FAQ/RAG independente.

Node.js 22, npm e lockfiles independentes. Não instalar dependências de um app no outro nem hoist sem prova de compatibilidade. O package.json raiz apenas orquestra.

```bash
git clone https://github.com/pethersonzada/bevans-frontend.git
cd bevans-frontend
npm run ci:mobile
npm run ci:web
npm run check:mobile
npm run check:web
npm run test:shared
npm run build:web
```

Para desenvolvimento Web: `npm --prefix apps/web run dev`. Para Android, usar development build quando módulos nativos forem necessários; ver README mobile. Não versionar .env nem credenciais.

## Integração contínua e distribuição

PRs para main passam pelo gate `BeVans frontend - gate obrigatorio`. O Vercel utiliza apps/web como root e preserva o projeto/domínio existentes; não criar outro projeto. O smoke HTTP é manual, sem autenticação, e confere SHA, cabeçalhos, robots e convite; não equivale a jornada real. Android tem release manual explícita, separada de commits Web, assinatura com identidade original e distribuição privada autenticada. Consultar [runbook](docs/runbook-atualizacoes.md) e [arquitetura](docs/distribuicao-privada-atualizacoes.md). Nenhum merge ou CI autoriza publicação/ativação por si só. Não utilizar GitHub Releases como entrega de APK.

## Histórico preservado

O repositório Web legado foi retirado após o cutover; não cloná-lo nem depender dele. O histórico importado continua na ancestralidade do monorepo. O operador registrou backup externo na VM; a verificação desse backup é separada. Registros de fase e baselines abaixo são históricos, não instruções para repetir a consolidação.

## Baselines imutáveis

- Android: `f2c9d002bfa05d1e08924a89c67c11fc8f1152da`
- WebApp: `7e3f97e8ccd4baef817a6fd186a0e3838ccb0149`
- API: `69ecc7d7acf7f79beaa1e398d31a5d3325171c58` (baseline histórica)

A migração por árvore Git preserva os dois históricos como ancestrais do merge e os snapshots integrais em apps/mobile e apps/web. Os workflows históricos permanecem também dentro dos snapshots como referência. Os workflows ativos estão na raiz.


## Evidências e variantes

O merge inicial `50a23f16edd55252eaec507d6ec6b9e5eb4b48b9` contém as árvores originais byte a byte. A execução inicial é https://github.com/pethersonzada/bevans-frontend/actions/runs/49158752286. O APK anterior foi produzido com versionCode 1 e certificado SHA-256 `5d048d46ef4d3c205e94fbde64656192307f70f655f36bb704a8f602142006f8`. A validação da assinatura não equivale a instalar sobre um APK existente. A variante ARM64 reutiliza o verificador da branch melhorias/apk-arm64; o workflow permite universal e ARM64 e verifica pacote, ABIs e certificado. Não há upload para loja. As evidências Playwright usam dados fictícios em 1440x900 e 390x844. O smoke HTTP do deployment permanece manual; staging continua exigindo configuração e confirmação de dados descartáveis. Não copiar valores de segredos entre repositórios.



## Publicação Android padronizada: distribuição privada

**Destino exclusivo:** atualizador privado hospedado na Oracle. **Não publicar APK no GitHub Releases.** O procedimento de produção da versão 1.0.5 permanece baseado na compilação, assinatura e publicação na VM, conforme [runbook de atualizações](docs/runbook-atualizacoes.md) e [arquitetura da distribuição](docs/distribuicao-privada-atualizacoes.md). Os workflows de Actions são verificações e caminhos de homologação/autorização; sua existência não substitui o procedimento operacional na Oracle.

**Preparação:** aprovar o commit exato da `main`, versão e `versionCode` crescentes, certificados e variantes ARM64/universal; verificar compatibilidade com backend, Firebase, Mapbox, manifesto e chave do atualizador. Nunca copiar secrets para o repositório ou substituir o certificado usado por instalações anteriores.

**Actions:** os workflows restantes validam código, contratos e preparação sem publicação. A compilação, assinatura e distribuição do APK ocorrem exclusivamente na VM Oracle, conforme o runbook. Não executar o workflow de release Android removido.

**Produção privada:** conferir estado da VM e serviços, compilar a partir do SHA aprovado, assinar com a chave existente, validar `apksigner`, `aapt`, checksum e atualização sobre a versão anterior, publicar pelo atualizador privado, testar download/manifesto e instalação em dispositivo. Preservar a versão anterior até validação completa. Registrar SHA, versão, certificado, checksum, URL privada e resultado do smoke test, sem expor credenciais.

**Recuperação:** interromper distribuição se a validação falhar, manter a versão anterior disponível e seguir o runbook; não assumir rollback automático. Mudanças de CI e documentação por PR, sem commits de bots, force-push ou reescrita de histórico.


### Cofre e parâmetros de publicação

Preservar a identidade Android atualmente instalada (validar SHA-256 do certificado), a chave de assinatura dos manifestos, chaves de transferência, configurações Firebase/Mapbox e credenciais da API. As chaves da VM e as dos ambientes Actions podem ter funções e identidades distintas. Não copiar indiscriminadamente entre elas. O backup privado inclui os arquivos de origem, senhas, aliases, certificados e metadados de origem; testar a restauração em ambiente isolado. Nenhuma chave de produção deve aparecer no Git.

A preparação por Actions exige `confirmation=PUBLICAR`, `channel`, `version_name`, `version_code`, `approved_sha`, `purpose` e `publish`. O SHA deve coincidir com a main selecionada. Para homologação usar `purpose=homologation` e `publish=false`. Publicar no atualizador da Oracle é uma operação separada, segundo o runbook. Não confundir build criptografado, publicação privada e ativação de canal. O gate de PR central chama os workflows reutilizáveis; não excluir esses arquivos enquanto houver dependências.

## Credenciais e continuidade de publicação

Consulte [o procedimento de credenciais e recuperação](docs/credenciais-e-publicacao.md) e [AGENTS.md](AGENTS.md) antes de publicar ou migrar nomes de Secrets/Variables. Referências legadas permanecem compatíveis durante a transição. Nenhuma troca de chave ou remoção de credenciais faz parte da padronização de nomes.
