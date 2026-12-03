# Navegação em paisagem

A configuração nativa permite rotação; o Stack mantém retrato nas demais telas e
segue a orientação do sistema apenas no mapa do motorista. No Android, habilite
a rotação automática. Não há dependência nova. Requer novo APK.

O modo paisagem usa painel de manobra lateral com rolagem, mapa na área restante,
controles de zoom em linha e rodapé compacto. O deslocamento da câmera acompanha
dimensões, recortes e altura do rodapé. A troca de orientação é visual; não muda
a sequência nem solicita novo GPS ou trajeto. Detalhes da parada, falhas de
navegação e alertas permitem rolagem em telas baixas.

Validação em aparelho físico (parado):
- Abrir viagem e girar nas duas direções; voltar ao retrato sem perder a posição.
- Conferir instrução, próximo ponto, ETA, velocidade, zoom e recentralização.
- Abrir detalhes, conferir eventos e cancelar encerramento.
- Verificar recortes, barra de navegação, GPS indisponível e modo claro/escuro.
- Sair do mapa e confirmar retorno ao retrato. Testar Android antes de distribuir;
  iOS e tablets requerem validação nativa separada.

O backend e o algoritmo de roteirização não são alterados.
