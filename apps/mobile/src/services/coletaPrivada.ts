import {apiRequest} from '../config/api';
import {criarServicosColeta} from '../../../../packages/operations/coleta/index.ts';
export type {ParadaPrivada,ColetaPrivada} from '../../../../packages/operations/coleta/index.ts';
export const {consultarColetaPrivada,salvarColetaPrivada,escolherParadaPrivada,removerEscolhaPrivada,planejarColetaPrivada}=criarServicosColeta(apiRequest);
