import {apiFetch,apiRequest,readApiError} from '../config/api';
import {criarServicosEnderecos} from '../../../../packages/operations/enderecos/index.ts';
export const {listarEnderecos,salvarEndereco,excluirEndereco}=criarServicosEnderecos(apiRequest,async(path,options)=>{const r=await apiFetch(path,options);if(!r.ok)throw await readApiError(r);});
