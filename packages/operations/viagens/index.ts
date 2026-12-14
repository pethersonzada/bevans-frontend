import type {EstadoViagem} from '../../types/index.ts';
import {estadoViagemValido,idSeguro} from '../../types/validation.ts';
type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
type Finish=(viagemId:number)=>void|Promise<void>;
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

export function criarViagens(request:Request,write:Request=request,onFinish:Finish=()=>{}){
 const pendentes=new Set<number>();
 async function consultarEstadoViagem(turmaId:number):Promise<EstadoViagem>{
  idSeguro(turmaId);const r=await request('/rota/status-atual?turmaId='+turmaId);
  if(!estadoViagemValido(r))throw Error('Não foi possível confirmar o estado da viagem.');
  return r;
 }
 async function encerrarViagemConferida(turmaId:number,viagemEsperada:number,concluirIdaPrivada=false):Promise<void>{
  idSeguro(turmaId);idSeguro(viagemEsperada);
  if(pendentes.has(turmaId))throw Error('Já há um encerramento em andamento.');
  pendentes.add(turmaId);
  try{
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
  }finally{pendentes.delete(turmaId);}
 }
const cancelamentosPendentes = new Set<number>();
async function cancelarViagemConferida(turmaId: number, viagemEsperada: number): Promise<EstadoViagem> {
    idSeguro(turmaId);
    if (!Number.isSafeInteger(viagemEsperada) || viagemEsperada <= 0) throw new Error('Atualize a viagem antes de cancelar.');
    if (cancelamentosPendentes.has(turmaId)) throw new Error('Já há um cancelamento em andamento.');
    cancelamentosPendentes.add(turmaId);
    const cancelada = (estado: EstadoViagem) => estado.status === 'INATIVA' &&
        estado.estado === 'CANCELADA' && estado.ultimaViagemId === viagemEsperada;
    try {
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
    } finally { cancelamentosPendentes.delete(turmaId); }
}

const trocasPendentes = new Set<number>();
async function reiniciarViagem(turmaId: number, sentido: 'IDA' | 'VOLTA', viagemEsperada: number, onAnteriorEncerrada?: () => void) {
    idSeguro(turmaId);
    if (!['IDA', 'VOLTA'].includes(sentido) || !Number.isSafeInteger(viagemEsperada) || viagemEsperada <= 0) throw new Error('Confirme a viagem e o sentido antes de substituir.');
    if (trocasPendentes.has(turmaId)) throw new Error('Já há uma troca de viagem em andamento.');
    trocasPendentes.add(turmaId);
    let etapa: 'verificar' | 'encerrar' | 'iniciar' = 'verificar';
    let encerrada = false;
    try {
        const atual = await consultarEstadoViagem(turmaId);
        if (atual.status !== 'ATIVA' || atual.viagemId !== viagemEsperada) throw new Error('A viagem mudou. Atualize antes de confirmar outra substituição.');
        if(atual.modalidade==='PUBLICA')throw Error('A substituição de rota pública exige iniciar pela própria publicação.');
        const operacao = await request(`/operacoes/VIAGEM/${viagemEsperada}`) as {contadores?:{naVan:number}}|null;
        if (!operacao?.contadores || !Number.isSafeInteger(operacao.contadores.naVan) || operacao.contadores.naVan !== 0) throw new Error('A troca exige operação disponível e nenhum passageiro embarcado. Registre os desembarques reais no controle da viagem.');
        etapa = 'encerrar';
        const caminho=atual.modalidade==='PRIVADA'&&atual.sentido==='IDA'?`/operacoes/VIAGEM/${viagemEsperada}/concluir-ida`:`/rota/encerrar?turmaId=${turmaId}&viagemId=${viagemEsperada}`;
        await write(caminho,{method:'POST'});
        const fim=await consultarEstadoViagem(turmaId);
        if(!finalizadaEsperada(fim,viagemEsperada))throw Error('Encerramento anterior não confirmado.');
        await onFinish(viagemEsperada);
        encerrada = true;
        onAnteriorEncerrada?.();
        etapa = 'iniciar';
        await write('/rota/iniciar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({turmaId,sentido,modalidade:'PRIVADA'})});
        const estado = await consultarEstadoViagem(turmaId);
        if (estado.status !== 'ATIVA' || estado.viagemId === viagemEsperada || estado.sentido !== sentido || estado.modalidade==='PUBLICA') throw new Error('A nova partida não foi confirmada.');
        return estado;
    } catch (error) {
        let estado: EstadoViagem | null = null;
        try { estado = await consultarEstadoViagem(turmaId); } catch { /* Unknown outcome must stay explicit. */ }
        if (etapa === 'iniciar' && estado?.status === 'ATIVA' && estado.viagemId !== viagemEsperada && estado.sentido === sentido && estado.modalidade!=='PUBLICA') return estado;
        throw new TrocaViagemError(etapa, encerrada || (etapa === 'encerrar' && estado!==null&&finalizadaEsperada(estado,viagemEsperada)), estado, error);
    } finally { trocasPendentes.delete(turmaId); }
}


 return {consultarEstadoViagem,encerrarViagemConferida,cancelarViagemConferida,reiniciarViagem};
}
