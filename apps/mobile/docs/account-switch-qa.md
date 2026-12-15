# Aceite de troca de contas no aplicativo

## Preparação
Instale um development build conectado à homologação isolada. Crie dois passageiros fictícios com vínculos em turmas distintas e utilize um dispositivo de teste.

## Casos de aceite
| Caso | Resultado esperado |
| --- | --- |
| Entrar com a conta A e consultar suas turmas | Somente vínculos autorizados de A |
| Sair e entrar com a conta B | Nenhum conteúdo privado de A permanece visível |
| Reabrir o aplicativo autenticado como B | Restauração da sessão de B |
| Consultar a central de notificações após a troca | Histórico restrito à conta B |
| Encerrar a sessão | Recursos privados não permanecem acessíveis |

Caso haja erro de rede, repita o cenário somente após restabelecer a conectividade. O backend deve aplicar a autorização independentemente do estado da interface.

Registre SHA, versão do build, sistema operacional e resultado de cada caso. Não inclua credenciais, identificadores reais ou conteúdo de notificações privadas.

Status: roteiro proposto, não executado.

[Arquitetura e autenticação](../README.md)
