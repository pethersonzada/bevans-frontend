# Encerramento de viagem pela Home do motorista

## Operação

A Home oferece **Encerrar viagem ativa** quando a turma selecionada possui uma execução ativa confirmada pelo servidor. A opção **Cancelar viagem** permanece independente: cancelamento e finalização têm efeitos distintos no histórico operacional.

1. O motorista confirma explicitamente a finalização no diálogo.
2. A ação confere a identidade da turma e da viagem, além do foco da tela e da conta atual.
3. `encerrarViagemConferida(turmaId, viagemId)` verifica o estado oficial antes de escrever e consulta novamente depois. Uma resposta de rede perdida só é recuperada quando o servidor confirma a finalização da execução esperada.
4. A Home consulta novamente o estado oficial e só informa sucesso quando a execução anterior não está mais ativa.
5. A finalização confirmada aciona a parada do GPS local pelo serviço compartilhado. Falhas locais não revertem o estado do servidor.

## Falhas e limites

- Uma troca de turma, conta ou execução impede iniciar uma finalização pendente.
- Se a confirmação oficial falhar, o aplicativo pede atualização e evita anunciar sucesso.
- O backend pode recusar a finalização com passageiros embarcados; a interface exibe a falha.
- A implementação reutiliza o contrato atual de viagens e não restaura chaves de cache ou marcadores legados da versão VanBora.

## Validação

Executar `node --test tests/encerramento-home.cjs tests/troca-viagem.cjs` em `apps/mobile`. A validação de TypeScript, o CI Android e a homologação com uma viagem real continuam necessários antes de distribuir o APK.
