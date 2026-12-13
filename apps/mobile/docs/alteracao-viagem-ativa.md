# Alterações durante a viagem ativa
O passageiro solicita presença tardia ou mudança do endereço cadastrado na Home,
no card Alterar viagem em andamento. A confirmação diária continua protegida até
a decisão do motorista. O card consulta a situação oficial periodicamente.

O mapa do motorista indica pedidos pendentes após consultar o painel operacional.
A análise ocorre em modal sobre o mapa, mantendo GPS em primeiro plano. A aprovação
exige veículo parado e amostra recente no servidor. Em caso de presença tardia na
volta, o motorista confirma explicitamente que a pessoa está realmente na van.
A revisão do roteiro é reconciliada e a geometria recalculada a partir da posição atual.
O controle da viagem indica pedidos e orienta voltar ao mapa para analisar.

Backend precisa estar atualizado com migration 029 e flag habilitada somente após
instalar a nova versão nos aparelhos envolvidos. Primeira versão: privado porta a
porta no sentido ativo. Durante a ida privada também é possível confirmar ou mudar
a volta porta a porta diretamente, sem modificar o roteiro da ida. Não há mudança
de paradas fixas, rota pública, excursão ou cancelamento de presença. Não há push; aviso é consultado a cada 10s
com tela focada. Testar no dispositivo parado antes da distribuição.
