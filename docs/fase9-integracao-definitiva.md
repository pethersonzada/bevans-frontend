# Preparação da Fase 9 — não executar sem autorização
1. Resolver achados Maven no backend com versões suportadas, relatório de dependências e CI integral; não suprimir vulnerabilidades. Revisar #103/#139/#140 separadamente e preservar ancestralidade.
2. Validar reserva operacional no SHA 4f67d56ee83b8a23b188fc2bc74327d4bda57775, PostgreSQL descartável e contratos frontend. Planejar backup, janela e rollback compatível da migration docs/migrations/039-reserva-atualizacao.sql; aplicar somente após autorização. APP_UPDATE_MAINTENANCE_ENABLED=false até teste e aprovação. Conferir isolamento, concorrência, TTL e falha de rede.
3. Integrar #160 apenas após todos os checks do HEAD reconciliado; #162, #163 e demais incrementos exigem revisão e autorização próprias. Reconciliar união de gates EAS e documentação. Só então revisar #151 para main, em decisão separada.
4. Vercel: planejar migração do root para apps/web, preservar configuração e domínio próprios BeVans, conferir build, rotas, autenticação e rollback ao deployment anterior. Não alterar projeto ou ambiente nesta fase.
5. APK: decidir distribuição pública ou privada (GitHub Releases públicas não são privadas), conferir identidade, assinatura existente, manifesto, hashes, ABI, versões emitidas e baseline EAS sem alterá-la. Manter gates de release e publish desabilitados; usar runbook-atualizacoes.md. Compilar APK completo somente com autorização; validar upgrade físico, Firebase, PiP, GPS, interrupção, consentimento e recuperação. Fixture não substitui aparelho.
6. Desativar bevans-webapp somente depois da migração validada, tráfego/domínio confirmados, plano de rollback e aprovação explícita. Não apagar histórico nem credenciais.
Custo adicional contratado: R$ 0. Nenhuma dessas ações de produção integra o escopo deste documento.

## Estado da execução de fechamento
Os merges #162, #163 e #164 estão no experimental, SHA ff40fb3e38aa220c6da9f2ac2d901514e2d3263d. #160 integrado por merge 0f7a070a159b521c27f235d7d436f19d0b40d439 após 12/12 checks no candidato e com revalidação pós-merge iniciada. Não confundir fixture com homologação física. #165 adiciona consumidores de notificações, catálogo e inscrições vinculadas, ainda sujeitos aos checks. A Fase 9 permanece bloqueada até evidências cumulativas, análise de diferenças restantes e autorização explícita para produção.

### BEV-AUD-012
HEAD experimental 0f7a070a159b521c27f235d7d436f19d0b40d439 aprovado em 18/18 checks, inclusive Kotlin e PackageInstaller (49351322013). Homologação física, publicação e configuração remota permanecem gates da Fase 9, não defeitos de implementação. #165 exige CI próprio e pós-merge; segurança Maven #103 independente; gateway de excursões depende de backend autorizado.

### Gate após #165
Merge experimental 24f40321ccde75dc32a0936a4bc54e80de7bb2b1: 17/17 checks aprovados, inclusive 49364498201 (Kotlin e PackageInstaller). Backend #141 e consumidor de gateway separados: integrar após testes, reconciliar numeração 039 provisória do #141 com #140, manter feature flag desligada até homologação. Não confundir guia manual de excursão com navegação operacional completa. Maven #103: OSV baseline 142 achados, candidato 5 antes do pin commons-compress, restam riscos Spring a resolver. Não liberar produção com análise incompleta.
