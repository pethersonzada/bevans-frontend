# Evolução da navegação operacional

Base `93981c6`. O contrato de geocodificação, monitoramento de Directions e proibição de retenção de resultados de navegação seguem a [auditoria anterior](auditoria-frontend.md).

## Editor e consumo

- Na Home do motorista, escolha o sentido e use **Editar ordem** antes de iniciar. Na operação pública flexível, a edição fica ao lado da revisão do trecho. Na navegação e no controle ativo, abra **Editar ordem das paradas**.
- A lista virtualizada reutiliza Reanimated para transições e usa a alça com PanResponder. A rolagem acompanha o arraste nas bordas. As setas acessíveis movem uma posição. Pontos bloqueados permanecem visíveis, com posição e estado. Salvar envia chaves e versão uma vez. Restaurar a sugestão antes de salvar é uma ação local.
- Ao detectar movimento recente na navegação, a interface bloqueia o editor. O backend também verifica a telemetria atual antes de aceitar escrita. Conflitos pedem atualização e mantêm a edição visível. Ao abrir o editor, o backend fornece a proposta oficial já calculada quando válida. A interface identifica sugestão viária ou aproximada. **Manter ordem proposta** salva exatamente a sequência exibida. O arraste opera apenas na lista local, sem Matrix ou Directions. Após salvar nova ordem, o mapa consulta o snapshot pela revisão operacional e só aceita dados que correspondam ao painel.

## Linha azul, GPS e câmera

A reconciliação anterior invalidava a geometria mesmo após concluir o primeiro ponto de um sufixo inalterado. Isso obrigava a pedir Directions de novo, passando pelo mesmo limite de espera em caso de falha. O código explica o risco de demora, e o tempo de três minutos veio do relato em campo.

Quando os pontos pendentes são um sufixo compatível, o app mantém a geometria, avança o corte visual e reaproveita as pernas. Em reordenação incompatível, exibe o trajeto anterior atenuado com indicação de atualização, suspende as instruções correspondentes e aguarda uma resposta válida. A proteção por revisão e por solicitação obsoleta continua válida. A métrica `transicao-parada` registra até a publicação da transição no JavaScript, sem medir a renderização nativa.

A suavização física atua em oscilações de até 5 m, com peso dependente da velocidade. Desvio confirmado e contramão usam a amostra física validada. O encaixe exato conserva os limites anteriores e não alimenta telemetria ou chegada. A câmera mantém zoom entre fixes, respeita o gesto manual e conserva a última direção conhecida durante perda de rumo. A recentralização continua disponível.

## Radar e internet

O mapa da Home do passageiro tem altura responsiva, expansão voluntária, horário da observação e estado desatualizado. Mantém a câmera sem reposicionar a cada amostra. A animação conecta apenas observações plausíveis, ignora timestamps duplicados ou antigos e para na última posição. O SSE e a reconexão do rastreamento dedicado permanecem no serviço existente.

Em uma sessão aberta, a geometria válida, GPS e navegação local seguem em memória durante falha temporária da rede. A reconexão revalida execução e ordem. A recuperação após reabrir ainda exige autenticação e snapshot do backend. O cache de visitas guarda chaves e uma assinatura compacta com validade de 12 horas, validada contra o painel oficial e removida ao encerrar pelo mapa. As visitas existentes com assinatura antiga são migradas ao abrir a viagem. Coordenadas residenciais e snapshot completo não são persistidos no novo cache. Confirmação e recálculo novos exigem rede. Não há fila de mutações offline.

O [OfflineManager do RNMapbox](https://rnmapbox.github.io/docs/components/offlineManager) pode preparar mapas por área e zoom. Isso exige medir volume, bateria, licença e cobrança antes de expor download. O [Navigation SDK](https://docs.mapbox.com/android/navigation/guides/advanced/offline/) tem recursos cartográficos e roteáveis separados e exigiria integração Kotlin e novo ciclo de validação. O [faturamento oficial](https://docs.mapbox.com/android/navigation/guides/pricing/) prevê cobrança por viagens e usuários ativos. Uma engine aberta embarcada como OsmAnd dependeria de dados OSM região a região, licença, atualização de grafos, espaço em disco e validação de rota para vans. Nenhuma alternativa foi ativada. Não houve dependência nova nem retenção de respostas de Directions, Matrix ou Map Matching.

## Homologação Android

1. Disponibilizar o backend com migração 027 antes do APK de teste. Verificar IDA e VOLTA com ordem proposta, manual e preferida. Alterar presenças e conferir candidatos novos e ausentes.
2. Em uma viagem de teste, tentar editar em movimento, confirmar desembarque de um aparelho e salvar ordem antiga em outro. Validar 409, próxima parada, destino e painel do passageiro.
3. Em Bezerros, testar paralela, próximos dois desembarques, retornos e perda de internet. A linha restante deve continuar após desembarque compatível. Registrar `transicao-parada`, tempo de quadro visual e resposta de Directions com diagnóstico opt-in.
4. Testar zoom manual, retomada da câmera, radar compacto, tela cheia e fix expirado. Fechar o aplicativo sem rede para conferir a limitação de retomada. Todos os tempos físicos e a fluidez do arraste dependem de teste no aparelho.
