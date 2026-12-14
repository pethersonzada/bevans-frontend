import type {ConfirmacaoPresenca} from '../../types/index.ts';
import {idSeguro as recursoId} from '../../types/validation.ts';
type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
export function validarConfirmacao(raw:unknown):ConfirmacaoPresenca|null{
 const data=raw as ConfirmacaoPresenca|null;
    // Ausência é uma resposta HTTP 200 explícita, nunca um 404, corpo vazio ou contrato inválido.
    const enderecoValido = (value: unknown) => value === null ||
        (!!value && typeof value === 'object' && Number.isSafeInteger((value as {id:number}).id) && (value as {id:number}).id > 0);
    if (!data || typeof data.status !== 'string' ||
        !['', 'IDA', 'VOLTA', 'AMBOS', 'NAO_VOU'].includes(data.status) ||
        !enderecoValido(data.enderecoIda) || !enderecoValido(data.enderecoVolta) ||
        (data.status === '' && (data.enderecoIda !== null || data.enderecoVolta !== null)))
        throw new Error('O servidor não confirmou sua presença em um formato válido.');
    return data.status === '' ? null : data;
}
export function caminhoConfirmacao(usuarioId:string,turmaId:number){
 recursoId(usuarioId);recursoId(turmaId);
 return '/rota/minha-confirmacao?'+new URLSearchParams({usuarioId,turmaId:String(turmaId)});
}
/** Uma escrita pode ter sido aplicada, mas a leitura de confirmação falhou. */
export class PresencaIndeterminadaError extends Error {
    constructor() {
        super('Não foi possível conferir sua confirmação. Atualize antes de tentar novamente.');
        this.name = 'PresencaIndeterminadaError';
    }
}


export function criarPresenca(request:Request,write:Request=request,read?:(usuarioId:string,turmaId:number)=>Promise<ConfirmacaoPresenca|null>){
 async function conferirPresencaPassageiro(usuarioId:string,turmaId:number){
  const path=caminhoConfirmacao(usuarioId,turmaId);
  return read?read(usuarioId,turmaId):validarConfirmacao(await request(path));
 }
 async function salvarPresencaPassageiro(usuarioId: string, turmaId: number, status: string,
    enderecoIda?: number, enderecoVolta?: number): Promise<ConfirmacaoPresenca | null> {
    recursoId(usuarioId); recursoId(turmaId);
    if (!['IDA', 'VOLTA', 'AMBOS', 'NAO_VOU', 'LIMPAR'].includes(status)) throw new Error('Escolha uma confirmação válida.');
    const params = new URLSearchParams({ usuarioId, turmaId: String(turmaId), status });
    if (['IDA', 'AMBOS'].includes(status) && enderecoIda !== undefined) params.set('enderecoIda', String(recursoId(enderecoIda)));
    if (['VOLTA', 'AMBOS'].includes(status) && enderecoVolta !== undefined) params.set('enderecoVolta', String(recursoId(enderecoVolta)));
    let falha: unknown;
    try {
        await write(`/rota/confirmar?${params}`, { method: 'POST' });
    } catch (error) {
        if (!['network', 'timeout'].includes((error as { kind?: string }).kind || '')) throw error;
        falha = error;
    }
    let saved: ConfirmacaoPresenca | null;
    try { saved = await conferirPresencaPassageiro(usuarioId, turmaId); }
    catch { throw new PresencaIndeterminadaError(); }
    const corresponde = status === 'LIMPAR' ? saved === null : saved?.status === status
        && (!params.has('enderecoIda') || saved.enderecoIda?.id === enderecoIda)
        && (!params.has('enderecoVolta') || saved.enderecoVolta?.id === enderecoVolta);
    if (!corresponde) throw falha || new Error('A confirmação retornada pelo servidor é diferente. Atualize antes de tentar novamente.');
    return saved;
}

 return {conferirPresencaPassageiro,salvarPresencaPassageiro};
}
