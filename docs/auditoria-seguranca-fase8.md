# Auditoria histórica e de APKs — Fase 8

Workflow somente leitura, acionado por PR experimental. Não usa secrets privados, não instala APK, não altera visibilidade, não publica artifacts e não exclui recursos. Consulta tags, forks, workflows e caches, enumera blobs do histórico acessível e faz triagem de padrões de credenciais, sem imprimir valores ou ponteiros de objetos suspeitos. Blobs acima de 8 MiB, cópias em forks não alcançados e formatos não cobertos exigem inspeção adicional; ocorrência não equivale a credencial válida.

A inspeção dos IDs de APK existentes usa ZIP em diretório temporário, valida nomes, tamanho, SHA-256, assinatura apksigner, package/versionCode e busca padrões de credenciais em entradas (inclusive bundle), sem reproduzir valores ou enviar arquivo. Acesso indisponível/expiração é explicitado; assinatura pública não equivale a chave privada exposta. Nenhum APK é reinstalado ou publicado. Só considerar auditoria completa após revisar logs e achados.
