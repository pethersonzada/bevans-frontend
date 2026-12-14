import type {EstadoViagem} from '../../types/index.ts';
import {estadoViagemValido,idSeguro} from '../../types/validation.ts';
type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
type Finish=(viagemId:number,escopo?:object)=>void|Promise<void>;
// One transition at a time per authenticated session and turma. Read-only queries remain independent.
export function finalizadaEsperada(estado:EstadoViagem,viagemId:number){
 return estado.status==='INATIVA'&&estado.estado==='FINALIZADA'&&estado.ultimaViagemId===viagemId;
}
export class TrocaViagemError extends Error {
    readonly etapa: 'verificar' | 'encerrar' | 'iniciar';
    readonly anteriorEncerrada: boolean;
    readonly estado: EstadoViagem | null;
    readonly original: unknown;
    constructor(etapa: 'verificar' | 'encerrar' | 'iniciar', anteriorEncerrada: boolean, estado: EstadoViagem | null, original: unknown) {
        super(anteriorEncerrada
            ? `A viagem anterior foi encerrada. ${estado?.status === 'INATIVA' ? 'Não há viagem ativa. Use Iniciar para tentar uma nova partida.' : 'Não foi possível confirmar uma nova partida. Atualize o estado antes de continuar.'}`
            : 'A substituição não foi concluída. Consulte o estado oficial antes de tentar novamente.');
        this.etapa=etapa;this.anteriorEncerrada=anteriorEncerrada;this.estado=estado;this.original=original;
    }
}

function criarNucleo(request:Request,write:Request,onFinish:Finish){
 async function consultarEstadoViagem(turmaId:number):Promise<EstadoViagem>{
  idSeguro(turmaId);const r=await request('/rota/status-atual?turmaId='+turmaId);
  if(!estadoViagemValido(r))throw Error('Não foi possível confirmar o estado da viagem.');
  return r;
 }
 async function encerrarViagemConferida(turmaId:number,viagemEsperada:number,concluirIdaPrivada=false):Promise<void>{
  idSeguro(turmaId);idSeguro(viagemEsperada);
  {
   const atual=await consultarEstadoViagem(turmaId);
   if(finalizadaEsperada(atual,viagemEsperada)){await onFinish(viagemEsperada);return;}
   if(atual.status!=='ATIVA'||atual.viagemId!==viagemEsperada)throw Error('Outra viagem foi iniciada nesta turma. Abra a execução atual antes de encerrar.');
   const path=concluirIdaPrivada&&atual.modalidade==='PRIVADA'&&atual.sentido==='IDA'
     ? '/operacoes/VIAGEM/'+viagemEsperada+'/concluir-ida'
     : '/rota/encerrar?turmaId='+turmaId+'&viagemId='+viagemEsperada;
   let falha:unknown;
   try{await write(path,{method:'POST'});}catch(e){falha=e;}
   let confirmada:EstadoViagem;
   try{confirmada=await consultarEstadoViagem(turmaId);}catch{throw Error('O encerramento não foi confirmado. Atualize o estado antes de tentar novamente.');}
   if(finalizadaEsperada(confirmada,viagemEsperada)){await onFinish(viagemEsperada);return;}
   if(falha)throw falha;
   throw Error('O servidor ainda informa uma viagem ativa. Atualize antes de tentar encerrar novamente.');
  }
 }
async function cancelarViagemConferida(turmaId: number, viagemEsperada: number): Promise<EstadoViagem> {
    idSeguro(turmaId);
    if (!Number.isSafeInteger(viagemEsperada) || viagemEsperada <= 0) throw new Error('Atualize a viagem antes de cancelar.');
    const cancelada = (estado: EstadoViagem) => estado.status === 'INATIVA' &&
        estado.estado === 'CANCELADA' && estado.ultimaViagemId === viagemEsperada;
    {
        const atual = await consultarEstadoViagem(turmaId);
        if (cancelada(atual)) { await onFinish(viagemEsperada); return atual; }
        if (atual.status !== 'ATIVA' || atual.viagemId !== viagemEsperada) throw new Error('A viagem mudou. Atualize antes de cancelar.');
        let falha: unknown;
        try {
            await write(`/viagens/${viagemEsperada}/cancelamento`, { method: 'PUT' });
        } catch (error) { falha = error; }
        let oficial: EstadoViagem;
        try { oficial = await consultarEstadoViagem(turmaId); }
        catch { throw new Error('O cancelamento não foi confirmado. Atualize antes de tentar novamente.'); }
        if (cancelada(oficial)) { await onFinish(viagemEsperada); return oficial; }
        if (falha) throw falha;
        throw new Error('O servidor não confirmou o cancelamento desta viagem. Atualize o estado.');
    }
}

async function reiniciarViagem(turmaId: number, sentido: 'IDA' | 'VOLTA', viagemEsperada: number, onAnteriorEncerrada?: () => void) {
    idSeguro(turmaId);
    if (!['IDA', 'VOLTA'].includes(sentido) || !Number.isSafeInteger(viagemEsperada) || viagemEsperada <= 0) throw new Error('Confirme a viagem e o sentido antes de substituir.');
    let etapa: 'verificar' | 'encerrar' | 'iniciar' = 'verificar';
    let encerrada = false;
    try {
        const atual = await consultarEstadoViagem(turmaId);
        if (atual.status !== 'ATIVA' || atual.viagemId !== viagemEsperada) throw new Error('A viagem mudou. Atualize antes de confirmar outra substituição.');
        if(atual.modalidade==='PUBLICA')throw Error('A substituição de rota pública exige iniciar pela própria publicação.');
        const operacao = await request(`/operacoes/VIAGEM/${viagemEsperada}`) as {contadores?:{naVan:number}}|null;
        if (!operacao?.contadores || !Number.isSafeInteger(operacao.contadores.naVan) || operacao.contadores.naVan !== 0) throw new Error('A troca exige operação disponível e nenhum passageiro embarcado. Registre os desembarques reais no controle da viagem.');
        const vigente=await consultarEstadoViagem(turmaId);
        if(vigente.status!=='ATIVA'||vigente.viagemId!==viagemEsperada||vigente.modalidade!==atual.modalidade||vigente.sentido!==atual.sentido)throw Error('A viagem mudou durante a consulta.');
        etapa = 'encerrar';
        const caminho=atual.modalidade==='PRIVADA'&&atual.sentido==='IDA'?`/operacoes/VIAGEM/${viagemEsperada}/concluir-ida`:`/rota/encerrar?turmaId=${turmaId}&viagemId=${viagemEsperada}`;
        await write(caminho,{method:'POST'});
        const fim=await consultarEstadoViagem(turmaId);
        if(!finalizadaEsperada(fim,viagemEsperada))throw Error('Encerramento anterior não confirmado.');
        encerrada = true;
        await onFinish(viagemEsperada);
        onAnteriorEncerrada?.();
        const antesPartida=await consultarEstadoViagem(turmaId);
        if(!finalizadaEsperada(antesPartida,viagemEsperada))throw Error('Outra execução surgiu antes da partida.');
        etapa = 'iniciar';
        await write('/rota/iniciar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({turmaId,sentido,modalidade:'PRIVADA'})});
        const estado = await consultarEstadoViagem(turmaId);
        if (estado.status !== 'ATIVA' || estado.viagemId === viagemEsperada || estado.sentido !== sentido || estado.modalidade==='PUBLICA') throw new Error('A nova partida não foi confirmada.');
        return estado;
    } catch (error) {
        let estado: EstadoViagem | null = null;
        try { estado = await consultarEstadoViagem(turmaId); } catch { /* Unknown outcome must stay explicit. */ }
        if (etapa === 'iniciar' && estado?.status === 'ATIVA' && estado.viagemId !== viagemEsperada && estado.sentido === sentido && estado.modalidade!=='PUBLICA') return estado;
        const confirmouFim=etapa==='encerrar'&&estado!==null&&finalizadaEsperada(estado,viagemEsperada);
        if(confirmouFim&&!encerrada){await onFinish(viagemEsperada);onAnteriorEncerrada?.();}
        throw new TrocaViagemError(etapa, encerrada || confirmouFim, estado, error);
    }
}


 async function concluirIdaConferida(turmaId:number,viagemId:number,acao:'concluir-ida'|'concluir-ida-coletiva',motivo?:string){
  idSeguro(turmaId);idSeguro(viagemId);
  const atual=await consultarEstadoViagem(turmaId);
  if(finalizadaEsperada(atual,viagemId)){await onFinish(viagemId);return;}
  if(atual.status!=='ATIVA'||atual.viagemId!==viagemId||atual.modalidade!=='PRIVADA'||atual.sentido!=='IDA')throw Error('Outra viagem ou modalidade. Confira a ida privada ativa.');
  let falha:unknown;
  try{await request('/operacoes/VIAGEM/'+viagemId+'/'+acao,{method:'POST',...(motivo!==undefined?{headers:{'Content-Type':'application/json'},body:JSON.stringify({motivo})}:{})});}catch(e){falha=e;}
  let estado:EstadoViagem;
  try{estado=await consultarEstadoViagem(turmaId);}catch{throw Error('O encerramento não foi confirmado. Atualize o estado antes de tentar novamente.');}
  if(finalizadaEsperada(estado,viagemId)){await onFinish(viagemId);return;}
  if(falha)throw falha;
  throw Error('O encerramento não foi confirmado.');
 }
 async function iniciarViagem(turmaId:number,sentido:'IDA'|'VOLTA'){
  idSeguro(turmaId);if(!['IDA','VOLTA'].includes(sentido))throw Error('Sentido inválido.');
  const atual=await consultarEstadoViagem(turmaId);
  if(atual.status!=='INATIVA')throw Error('Já existe uma viagem ativa. Atualize o estado.');
  await write('/rota/iniciar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({turmaId,sentido,modalidade:'PRIVADA'})});
  const estado=await consultarEstadoViagem(turmaId);
  if(estado.status!=='ATIVA'||estado.sentido!==sentido||estado.modalidade!=='PRIVADA')throw Error('A nova partida não foi confirmada.');
 }
 return {consultarEstadoViagem,encerrarViagemConferida,cancelarViagemConferida,reiniciarViagem,concluirIdaConferida,iniciarViagem};
}

export function criarViagens(request:Request,write:Request=request,onFinish:Finish=()=>{},obterEscopo?:()=>object|null){
 const local={};
 const escopo=obterEscopo??(()=>local);
 const locks=new WeakMap<object,Set<number>>();
 function contexto(){
  const owner=escopo();if(!owner)throw Error('Sua sessão mudou. Entre novamente.');
  const conferir=()=>{if(escopo()!==owner)throw Error('Sua sessão mudou. Entre novamente.');};
  const guard=(transport:Request):Request=>async(path,options)=>{conferir();const r=await transport(path,options);conferir();return r;};
  const finish:Finish=async(id)=>{conferir();await onFinish(id,owner);conferir();};
  return {owner,conferir,nucleo:criarNucleo(guard(request),guard(write),finish)};
 }
 async function executar<T>(turmaId:number,work:(n:ReturnType<typeof criarNucleo>)=>Promise<T>):Promise<T>{
  idSeguro(turmaId);const ctx=contexto();
  let pendentes=locks.get(ctx.owner);if(!pendentes){pendentes=new Set();locks.set(ctx.owner,pendentes);}
  if(pendentes.has(turmaId))throw Error('Já há uma transição de viagem em andamento nesta turma.');
  pendentes.add(turmaId);
  try{const r=await work(ctx.nucleo);ctx.conferir();return r;}finally{pendentes.delete(turmaId);}
 }
 return {
  consultarEstadoViagem:(turmaId:number)=>contexto().nucleo.consultarEstadoViagem(turmaId),
  encerrarViagemConferida:(turmaId:number,id:number,ida=false)=>executar(turmaId,n=>n.encerrarViagemConferida(turmaId,id,ida)),
  cancelarViagemConferida:(turmaId:number,id:number)=>executar(turmaId,n=>n.cancelarViagemConferida(turmaId,id)),
  reiniciarViagem:(turmaId:number,sentido:'IDA'|'VOLTA',id:number,onFim?:()=>void)=>executar(turmaId,n=>n.reiniciarViagem(turmaId,sentido,id,onFim)),
  concluirIdaConferida:(turmaId:number,id:number,acao:'concluir-ida'|'concluir-ida-coletiva',motivo?:string)=>executar(turmaId,n=>n.concluirIdaConferida(turmaId,id,acao,motivo)),
  iniciarViagem:(turmaId:number,sentido:'IDA'|'VOLTA')=>executar(turmaId,n=>n.iniciarViagem(turmaId,sentido)),
 };
}
