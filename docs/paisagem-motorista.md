# Interface do motorista em paisagem

A orientação nativa segue o sistema em todas as telas, incluindo login,
cadastro público e contas de passageiros. O mapa de navegação
mantém o layout criado na alteração anterior; não muda a sequência nem o GPS.

- Abas: barra lateral esquerda em paisagem, com os quatro itens centralizados
  verticalmente na área segura; barra inferior em retrato.
- Home: conteúdo limitado à largura útil e janelas de turma/passageiros ajustadas
  aos recortes.
- Controle da viagem: lista centralizada e indicadores que quebram linha,
  preservando a ordem e a edição por arraste.
- Rotas públicas, excursões, cadastro/edição de turmas: conteúdo rolável e painel
  lateral de ações quando houver espaço.
- Configurações de coleta: formulários e rodapé delimitados, com rolagem.
- Seleção de origem/destino: mapa flexível e informações em painel lateral.
- Perfil, confirmação de saída e descarte de planejamento: diálogos roláveis.
- Modais de ambos os perfis: admitem as duas orientações de paisagem.

Não modifica backend, regras de operação, dados ou dependências. Não é uma
reformulação visual de todas as telas: componentes de lista e formulário já
roláveis mantêm sua estrutura e se adaptam à largura disponível.

Validação Android em aparelho físico, parado:
1. Habilitar rotação automática e abrir conta de motorista.
2. Girar em Home, Rotas públicas, Excursões, Perfil e Notificações.
3. Abrir controle da viagem, reordenação, detalhes, confirmação/cancelamento.
4. Editar turma, coleta, ponto de origem e destino, rota pública e excursão.
5. Abrir teclado e modais de conta; confirmar que todos os botões são acessíveis.
6. Voltar ao mapa sem perder a viagem. Girar para os dois lados e retornar.
7. Sair da conta, girar no login/cadastro e entrar como passageiro. Validar Home, presença, endereços, abas e modais nos dois sentidos.
8. Testar telas pequenas, fontes ampliadas e recortes; validar iOS separadamente.

A versão anterior já liberou a orientação na configuração Expo. Gerar novo APK
para distribuir o frontend. Não requer atualização do servidor.

## Ajuste após teste em Android
A largura do painel de manobras é explícita em retrato e paisagem, e o conteúdo
permanece dentro de uma área rolável. Medidas de cabeçalho e rodapé de uma janela
anterior não são reutilizadas automaticamente em outra orientação. A câmera usa
as áreas livres e recortes atuais e reenquadra após o layout nativo do mapa, com
inclinação menor em paisagem. Validar as duas rotações com a van parada e verificar
que GPS, viagem e rota permanecem ativos.
