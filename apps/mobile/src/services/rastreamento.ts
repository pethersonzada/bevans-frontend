import { apiRequest } from '../config/api';
import {posicaoRecente,caminhoPosicao as caminhoGps,criarAmostraPosicao} from '../../../../packages/tracking/index.ts';
import type {PosicaoDTO,PosicaoRequest} from '../../../../packages/types/index.ts';
export {posicaoRecente,caminhoGps};
export type Posicao=Pick<PosicaoDTO,'estado'|'latitude'|'longitude'|'observadoEm'>;
export async function consultarGps(tipo:string,id:string,signal?:AbortSignal) {
    const r=await apiRequest<Posicao>(caminhoGps(tipo,id),{signal});if(!r||!['ATUALIZADA','SEM_LOCALIZACAO','DESATUALIZADA','FINALIZADA'].includes(r.estado))throw new Error('Estado GPS inválido.');return r;
}
export async function publicarGps(tipo:string,id:string,ponto:PosicaoRequest,signal?:AbortSignal) {
    return apiRequest(caminhoGps(tipo,id),{method:'PUT',signal,timeoutMs:8000,affectsData:false,headers:{'Content-Type':'application/json'},body:JSON.stringify(criarAmostraPosicao({...ponto,velocidade:ponto.velocidade??undefined},ponto.amostraId))});
}
