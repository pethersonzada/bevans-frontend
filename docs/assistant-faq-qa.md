# Aceite do assistente no modo FAQ

Use ambiente de teste com geração por modelo desativada e perguntas exclusivamente fictícias. O modo FAQ não requer chave de IA.

| Cenário | Verificação esperada |
| --- | --- |
| Pergunta coberta pelo FAQ | Resposta apoiada no conteúdo publicado |
| Pergunta sobre uma política não documentada | Limitação declarada, sem regra inventada |
| Navegação entre páginas com chat aberto | Histórico preservado enquanto o layout permanece montado |
| Recarregamento completo | Ausência de recuperação automática do histórico por armazenamento persistente |
| Entrada fora dos limites documentados | Tratamento conforme o contrato da API |

Não use dados pessoais, tokens, coordenadas ou perguntas de passageiros reais. Confirme a configuração do ambiente antes de enviar requisições para evitar consumo de serviço pago.

Registre a revisão testada e os resultados. Este documento descreve o aceite esperado, não uma homologação concluída.

[Contrato do assistente](../README.md)
