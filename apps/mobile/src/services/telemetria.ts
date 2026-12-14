import { enviarPosicaoVan } from './viagens';
import {createPositionSender as criarSender} from '../../../../packages/tracking/index.ts';
// Adaptador de transporte Android; a política é executada pelo núcleo compartilhado.
export function createPositionSender(ownerId:string,context:Parameters<typeof criarSender>[1],publicar=enviarPosicaoVan){
 return criarSender(ownerId,context,publicar);
}
