import type {PassageiroTurma,SolicitacaoTurma,Turma} from '../../types/index.ts';
import {identifier,type Request,type Write} from '../turmas/index.ts';
export function criarServicosPassageiros(request:Request,write:Write=request){
async function fetchList<T>(path: string,signal?:AbortSignal): Promise<T[]> {
    const data = await request(path,signal?{signal}:undefined);
    if (!Array.isArray(data)) throw new Error('O servidor retornou uma lista inválida. Tente novamente.');
    return data as T[];
}

async function fetchPassageirosTurma(turmaId: number,signal?:AbortSignal) {
    const lista = await fetchList<PassageiroTurma>(`/turmas/${identifier(turmaId)}/passageiros`,signal);
    const ids = new Set<number>();
    for (const p of lista) {
        if (!p || !Number.isSafeInteger(p.id) || p.id <= 0 || ids.has(p.id) ||
            typeof p.nome !== 'string' || (p.status != null && typeof p.status !== 'string') ||
            [p.enderecoIda,p.enderecoVolta].some(e=>e!=null&&(!Number.isSafeInteger(e.id)||e.id<=0)))
            throw new Error('O servidor retornou uma lista de passageiros inválida.');
        ids.add(p.id);
    }
    return lista;
}


 async function fetchSolicitacoesTurma(turmaId:number,signal?:AbortSignal){
  const r=await request(`/turmas/${identifier(turmaId)}/pendentes`,signal?{signal}:undefined);
  if(!Array.isArray(r))throw new Error('O servidor retornou uma lista inválida de vínculos.');
  const ids=new Set<number>();for(const p of r){const id=identifier(p?.id);if(ids.has(id))throw new Error('Vínculo duplicado.');ids.add(id);}
  return r as SolicitacaoTurma[];
 }
 async function listarVinculosPendentes(turmas:Turma[],signal?:AbortSignal){
  return (await Promise.all(turmas.map(async turma=>(await fetchSolicitacoesTurma(turma.id,signal)).map(p=>({...p,turma}))))).flat();
 }
 async function solicitarEntrada(id:string|number,codigo:string){
  const invite=codigo.trim().toUpperCase();if(!invite||invite.length>128||/\s/.test(invite))throw new Error('Informe um código de turma válido.');
  await write(`/turmas/entrar/${identifier(id)}?codigo=${encodeURIComponent(invite)}`,{method:'POST'});
 }
 async function analisarVinculo(id:number,status:'APROVADO'|'REJEITADO'){
  if(status!=='APROVADO'&&status!=='REJEITADO')throw new Error('Decisão inválida.');
  await write(`/turmas/analisar/${identifier(id)}?status=${status}`,{method:'PUT'});
 }
 async function removerPassageiroTurma(turmaId:number,passageiroId:number){
  await write(`/turmas/${identifier(turmaId)}/alunos/${identifier(passageiroId)}`,{method:'DELETE'});
 }
 return {fetchPassageirosTurma,fetchSolicitacoesTurma,listarVinculosPendentes,solicitarEntrada,analisarVinculo,removerPassageiroTurma};
}
