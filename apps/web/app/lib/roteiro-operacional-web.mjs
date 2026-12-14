const falha=()=>new Error('Roteiro operacional incompleto ou inconsistente. Nenhum ponto obrigatório pode ser omitido.');
const idValido=n=>Number.isSafeInteger(n)&&n>0;
import {coordenadaValida as coordenadaRoteiroValida} from '../../../../packages/maps/index.ts';
export {coordenadaRoteiroValida};
import {validarRoteiroOperacional as validarComum,conferirSnapshotRoteiro as conferirComum} from '../../../../packages/navigation/roteiro.ts';
export function validarRoteiroOperacional(pontos){
 try{return validarComum(pontos);}catch{throw falha();}
}
export function conferirSnapshotRoteiro(pontos,operacao,viagemId,sentido){
 try{conferirComum(pontos,operacao,viagemId,sentido);return true;}
 catch{throw new Error('O roteiro não corresponde à operação atual. Atualize antes de traçar o percurso.');}
}
export function assinaturaRoteiroWeb({usuarioId,turmaId,viagemId,sentido},pontos){
 if(!idValido(usuarioId)||!idValido(turmaId)||!idValido(viagemId)||!['IDA','VOLTA'].includes(sentido)||!Array.isArray(pontos))
  throw falha();
 return JSON.stringify([usuarioId,turmaId,viagemId,sentido,pontos.map(p=>[p.chave,p.nome,p.latitude,p.longitude,p.passageiros.map(a=>a.id)])]);
}
export function conferirContextoRoteiro(selo,contexto,pontos){
 return typeof selo==='string'&&selo===assinaturaRoteiroWeb(contexto,pontos);
}
