import {apiFetch,readApiError} from '../config/api';
import {fetchMinhaConfirmacao} from './passageiroHome';
import {criarPresenca,PresencaIndeterminadaError} from '../../../../packages/operations/presenca/index.ts';
export {PresencaIndeterminadaError};
const write=async(path:string,options?:RequestInit)=>{const r=await apiFetch(path,options);if(!r.ok)throw await readApiError(r);};
export const {conferirPresencaPassageiro,salvarPresencaPassageiro}=criarPresenca(write,write,fetchMinhaConfirmacao);
