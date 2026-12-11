import { apiFetch, apiRequest, readApiError } from '../config/api';
import { recursoId } from './catalogo';
import type { EnderecoConfirmadoTurma, PassageiroTurma, SolicitacaoTurma } from '../types/turma';
export { listarTurmasMotorista as fetchTurmasMotorista } from './turmas';

async function fetchList<T>(path: string): Promise<T[]> {
    const data = await apiRequest<T[]>(path);
    if (!Array.isArray(data)) throw new Error('O servidor retornou uma lista inválida. Tente novamente.');
    return data;
}

export async function fetchPassageirosTurma(turmaId: number) {
    const lista = await fetchList<PassageiroTurma>(`/turmas/${recursoId(turmaId)}/passageiros`);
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

/** O resumo só usa passageiros e estados oficiais da consulta atual. */
export function resumoPresencas(lista: PassageiroTurma[]) {
    const resultado = { total: lista.length, ida: 0, volta: 0, ausentes: 0, pendentes: 0 };
    for (const p of lista) {
        switch (p.status) {
            case 'AMBOS': resultado.ida++; resultado.volta++; break;
            case 'IDA': resultado.ida++; break;
            case 'VOLTA': resultado.volta++; break;
            case 'NAO_VOU': resultado.ausentes++; break;
            default: resultado.pendentes++;
        }
    }
    return resultado;
}

function assinaturaEndereco(e:EnderecoConfirmadoTurma|null|undefined) {
    return e==null?null:JSON.stringify([e.id,e.rua??null,e.numero??null,e.bairro??null,e.latitude??null,e.longitude??null]);
}
/** Inclui a identidade e os endereços oficiais: mudança de ponto também invalida a confirmação de partida. */
export function assinaturaPresencas(lista: PassageiroTurma[]) {
    return JSON.stringify(lista.map(p => [p.id, p.status ?? null, assinaturaEndereco(p.enderecoIda),assinaturaEndereco(p.enderecoVolta)] as const).sort((a,b) => a[0] - b[0]));
}

export type MudancaPresenca = {id:number;nome:string;tipo:'entrou'|'saiu'|'alterou';antes:string|null;depois:string|null;idaAlterada:boolean;voltaAlterada:boolean};
export function compararPresencas(anteriores:readonly PassageiroTurma[],atuais:readonly PassageiroTurma[]):MudancaPresenca[] {
    const antes=new Map(anteriores.map(p=>[p.id,p]));
    const depois=new Map(atuais.map(p=>[p.id,p]));
    const mudancas:MudancaPresenca[]=[];
    for(const p of atuais){
        const a=antes.get(p.id);
        if(!a){mudancas.push({id:p.id,nome:p.nome,tipo:'entrou',antes:null,depois:p.status??null,idaAlterada:false,voltaAlterada:false});continue;}
        const idaAlterada=assinaturaEndereco(a.enderecoIda)!==assinaturaEndereco(p.enderecoIda);
        const voltaAlterada=assinaturaEndereco(a.enderecoVolta)!==assinaturaEndereco(p.enderecoVolta);
        if((a.status??null)!==(p.status??null)||idaAlterada||voltaAlterada)
            mudancas.push({id:p.id,nome:p.nome,tipo:'alterou',antes:a.status??null,depois:p.status??null,idaAlterada,voltaAlterada});
    }
    for(const p of anteriores)if(!depois.has(p.id))
        mudancas.push({id:p.id,nome:p.nome,tipo:'saiu',antes:p.status??null,depois:null,idaAlterada:false,voltaAlterada:false});
    return mudancas;
}
export function acumularMudancasPresenca(pendentes:readonly MudancaPresenca[],novas:readonly MudancaPresenca[]) {
    const mapa=new Map(pendentes.map(p=>[p.id,p]));
    for(const p of novas)mapa.set(p.id,p);
    return [...mapa.values()];
}
// A data operacional do backend é America/Recife, não o fuso configurado no telefone.
export function diaOperacionalPresenca(em:number) {
    return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Recife',year:'numeric',month:'2-digit',day:'2-digit'}).format(em);
}
export function fetchSolicitacoesTurma(turmaId: number) {
    return fetchList<SolicitacaoTurma>(`/turmas/${recursoId(turmaId)}/pendentes`);
}

export async function removerPassageiroTurma(turmaId: number, passageiroId: number): Promise<void> {
    const response = await apiFetch(`/turmas/${recursoId(turmaId)}/alunos/${recursoId(passageiroId)}`, { method: 'DELETE' });
    if (!response.ok) throw await readApiError(response);
}
