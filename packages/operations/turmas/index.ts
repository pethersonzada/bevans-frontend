import type {Turma,VagasTurma} from '../../types/index.ts';
export type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
export type Write=(path:string,options:RequestInit)=>Promise<unknown>;
export function identifier(value: string | number): number {
    const parsed = Number(value);
    if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(parsed)) throw new Error('Identificador inválido.');
    return parsed;
}

export function parseTurma(value: unknown): Turma {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Resposta de turma inválida.');
    const data = value as Record<string, unknown>;
    const id = typeof data.id === 'number' || typeof data.id === 'string' ? Number(data.id) : NaN;
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('A turma retornada não possui um identificador válido.');
    const text = (key: string) => typeof data[key] === 'string' ? data[key] as string : undefined;
    const coordinate = (key: string) => {
        const value = data[key];
        if (value == null) return value as null | undefined;
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('A turma retornou coordenadas inválidas.');
        return value;
    };
    return {
        capacidade: data.capacidade == null ? null : validarAssentos(data.capacidade),
        id, nome: text('nome'), turno: text('turno') || '', codigoConvite: text('codigoConvite'), codigo: text('codigo'),
        origemNome: text('origemNome'), destinoNome: text('destinoNome'),
        origemLatitude: coordinate('origemLatitude'), origemLongitude: coordinate('origemLongitude'),
        destinoLatitude: coordinate('destinoLatitude'), destinoLongitude: coordinate('destinoLongitude'),
    };
}


export function validarAssentos(value: unknown): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > 2147483647) {
        throw new Error('Informe uma quantidade inteira e positiva de assentos.');
    }
    return value;
}

export function lerAssentos(texto: string): number {
    if (!/^[1-9]\d*$/.test(texto.trim())) throw new Error('Informe uma quantidade inteira e positiva de assentos.');
    return validarAssentos(Number(texto));
}


export function corpoDadosTurma(nome:string,turno:string,capacidade?:number){
 if(!nome.trim()||!turno.trim())throw new Error('Informe nome e turno da turma.');
 return {nome:nome.trim(),turno:turno.trim(),...(capacidade===undefined?{}:{capacidade:validarAssentos(capacidade)})};
}
export function criarServicosTurmas(request:Request,write:Write=request,unavailable:(id:string)=>Error=()=>new Error('Turma indisponível.')){
async function listarTurmasMotorista(userId: string | number,signal?:AbortSignal): Promise<Turma[]> {
    const data = await request(`/turmas/motorista/${identifier(userId)}`,signal?{signal}:undefined);
    if (data === null) return [];
    if (!Array.isArray(data)) throw new Error('O servidor retornou uma lista inválida. Tente novamente.');
    return data.map(parseTurma);
}

async function buscarTurmaMotorista(userId: string | number, turmaId: string | number,signal?:AbortSignal): Promise<Turma> {
    const id = identifier(turmaId);
    const turma = (await listarTurmasMotorista(userId,signal)).find(item => item.id === id);
    if (!turma) throw unavailable(String(id));
    return turma;
}

async function criarTurma(userId: string, nome: string, turno: string, capacidade: number): Promise<Turma> {
    return parseTurma(await request('/turmas', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...corpoDadosTurma(nome,turno,validarAssentos(capacidade)), motorista: { id: identifier(userId) } }),
    }));
}

async function atualizarTurma(id: string | number, nome: string, turno: string, capacidade?: number): Promise<void> {
    if (capacidade !== undefined) validarAssentos(capacidade);
    await write(`/turmas/${identifier(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...corpoDadosTurma(nome,turno,capacidade) }) });
}

async function excluirTurma(id: string | number): Promise<void> {
    await write(`/turmas/${identifier(id)}`, { method: 'DELETE' });
}

async function regenerarCodigoTurma(id: number): Promise<Turma> {
    const turma = parseTurma(await request(`/turmas/${identifier(id)}/regenerar-codigo`, { method: 'PUT' }));
    if (turma.id !== id || !turma.codigoConvite?.trim()) throw new Error('O servidor não confirmou o novo código desta turma.');
    return turma;
}


async function salvarPontoTurma(userId: string, turmaId: string, tipo: 'ORIGEM' | 'DESTINO',
    ponto: { nome: string; latitude: number; longitude: number }): Promise<Turma> {
    const id = identifier(turmaId);
    identifier(userId);
    if (!['ORIGEM', 'DESTINO'].includes(tipo) || !ponto.nome.trim() ||
        !Number.isFinite(ponto.latitude) || !Number.isFinite(ponto.longitude) ||
        Math.abs(ponto.latitude) > 90 || Math.abs(ponto.longitude) > 180 ||
        (ponto.latitude === 0 && ponto.longitude === 0)) throw new Error('Confirme um ponto válido no mapa.');
    const prefixo = tipo === 'ORIGEM' ? 'origem' : 'destino';
    const data = await request(`/turmas/${id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [prefixo + 'Nome']: ponto.nome, [prefixo + 'Latitude']: ponto.latitude, [prefixo + 'Longitude']: ponto.longitude }),
    });
    const turma = data == null ? await buscarTurmaMotorista(userId, id) : parseTurma(data);
    const lat = tipo === 'ORIGEM' ? turma.origemLatitude : turma.destinoLatitude;
    const lon = tipo === 'ORIGEM' ? turma.origemLongitude : turma.destinoLongitude;
    if (turma.id !== id || lat == null || lon == null ||
        Math.abs(lat - ponto.latitude) > 0.0000001 || Math.abs(lon - ponto.longitude) > 0.0000001) {
        throw new Error('O servidor não confirmou as coordenadas salvas. Reabra o mapa e tente novamente.');
    }
    return turma;
}


async function consultarVagasTurma(turmaId: string | number,signal?:AbortSignal): Promise<VagasTurma> {
    const value = await request(`/turmas/${identifier(turmaId)}/vagas`,signal?{signal}:undefined);
    if (!value || typeof value !== 'object') throw new Error('Resposta de vagas inválida.');
    const v = value as VagasTurma;
    if (!Number.isSafeInteger(v.ocupados) || v.ocupados < 0 || typeof v.configurada !== 'boolean') throw new Error('Resposta de vagas inválida.');
    if (v.configurada) {
        validarAssentos(v.capacidade);
        if (v.disponiveis !== Math.max(0, v.capacidade! - v.ocupados)) throw new Error('Resposta de vagas inconsistente.');
    } else if (v.capacidade !== null || v.disponiveis !== null) throw new Error('Resposta de vagas inválida.');
    return v;
}

 async function listarTurmasPassageiro(id:string|number,signal?:AbortSignal){
  const data=await request(`/turmas/usuario/${identifier(id)}/todas`,{signal});
  if(!Array.isArray(data))throw new Error('Não foi possível consultar suas turmas.');
  return data.map(parseTurma);
 }
 async function salvarDadosTurma(userId:string|number,base:Turma,nome:string,turno:string,capacidade:number){
  const body=corpoDadosTurma(nome,turno,validarAssentos(capacidade));
  const atual=await buscarTurmaMotorista(userId,base.id);
  if(atual.nome!==base.nome||atual.turno!==base.turno||atual.capacidade!==base.capacidade)throw new Error('A turma mudou. Atualize antes de editar.');
  const vagas=await consultarVagasTurma(base.id);
  if(capacidade<vagas.ocupados)throw new Error('A capacidade não pode ser menor que o número de passageiros aprovados.');
  await atualizarTurma(base.id,nome,turno,capacidade);
  const salva=await buscarTurmaMotorista(userId,base.id);
  if(salva.nome!==body.nome||salva.turno!==body.turno||salva.capacidade!==capacidade)throw new Error('A edição não foi confirmada. Atualize antes de tentar novamente.');
  return salva;
 }
 return {listarTurmasMotorista,buscarTurmaMotorista,criarTurma,atualizarTurma,excluirTurma,regenerarCodigoTurma,salvarPontoTurma,consultarVagasTurma,listarTurmasPassageiro,salvarDadosTurma};
}
