import type { CategoriaRota, DiaRota, ModoRota, ParadaPublica, PontoPublico, RotaPublica, RotaPublicaDados } from './types.ts';

function id(value: number | string): number {
    if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw new Error('Identificador de rota inválido.');
    return Number(value);
}
export function pontoValido(latitude: unknown, longitude: unknown): boolean {
    return typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) && Number.isFinite(longitude)
        && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && !(latitude === 0 && longitude === 0);
}
function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Resposta de rota inválida.');
    return value as Record<string, unknown>;
}
function parada(value: unknown): ParadaPublica {
    const p=object(value);
    if (typeof p.nome !== 'string' || !p.nome.trim() || !pontoValido(p.latitude,p.longitude)) throw new Error('Parada inválida.');
    return { id:p.id == null ? null : id(p.id as number), nome:p.nome,latitude:p.latitude as number,longitude:p.longitude as number,
        horario:typeof p.horario === 'string' ? p.horario : null };
}
export function parseRotaPublica(value: unknown): RotaPublica {
    const r=object(value);
    if (!['FIXA','FLEXIVEL'].includes(String(r.modo)) || !['ESCOLAR','UNIVERSITARIA','OUTROS'].includes(String(r.categoria))
        || typeof r.nome !== 'string' || typeof r.cidade !== 'string' || !pontoValido(r.origemLatitude,r.origemLongitude)
        || !pontoValido(r.destinoLatitude,r.destinoLongitude) || !Array.isArray(r.paradas) || !Array.isArray(r.dias)
        || typeof r.publicada !== 'boolean' || typeof r.ativa !== 'boolean') throw new Error('Resposta de rota inválida.');
    const v=object(r.vagas);
    if(!Number.isSafeInteger(v.ocupados) || (v.ocupados as number)<0 || typeof v.configurada!=='boolean'
        || (v.configurada ? !Number.isInteger(v.capacidade) || (v.capacidade as number)<=0 || v.disponiveis!==Math.max(0,(v.capacidade as number)-(v.ocupados as number))
            : v.capacidade!==null || v.disponiveis!==null))throw new Error('Resposta de vagas inválida.');
    const diasValidos=['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'];
    if(!r.dias.length || r.dias.some(d=>!diasValidos.includes(String(d))) || typeof r.origemNome!=='string' || typeof r.destinoNome!=='string')throw new Error('Resposta de rota inválida.');
    const pontos=r.paradas.map(parada);if(pontos.some(p=>p.id==null))throw new Error('Parada salva sem identificador.');
    const optional=(key:string)=>typeof r[key]==='string'?r[key] as string:null;
    return { id:id(r.id as number),turmaId:id(r.turmaId as number),nome:r.nome,cidade:r.cidade,categoria:r.categoria as CategoriaRota,modo:r.modo as ModoRota,
        origemNome:r.origemNome,origemLatitude:r.origemLatitude as number,origemLongitude:r.origemLongitude as number,
        destinoNome:r.destinoNome,destinoLatitude:r.destinoLatitude as number,destinoLongitude:r.destinoLongitude as number,
        dias:r.dias as DiaRota[],horarioIda:optional('horarioIda'),horarioVolta:optional('horarioVolta'),descricao:optional('descricao'),regiao:optional('regiao'),campus:optional('campus'),
        publicada:r.publicada,ativa:r.ativa,permitePontoExcepcional:r.permitePontoExcepcional===true,paradas:pontos,vagas:{capacidade:v.capacidade as number|null,ocupados:v.ocupados as number,disponiveis:v.disponiveis as number|null,configurada:v.configurada} };
}

export type Request=(path:string,options?:RequestInit)=>Promise<unknown>;
export function corpoRotaPublica(d:RotaPublicaDados):RotaPublicaDados{
 if(!['FIXA','FLEXIVEL'].includes(d.modo)||!['ESCOLAR','UNIVERSITARIA','OUTROS'].includes(d.categoria)||!Array.isArray(d.dias)||!d.dias.length||d.dias.some(x=>!['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'].includes(x)))throw Error('Modo, categoria ou dias inválidos.');
 for(const s of [d.nome,d.cidade,d.origemNome,d.destinoNome])if(typeof s!=='string'||!s.trim())throw Error('Informe os dados e confirme origem e destino.');
 for(const h of [d.horarioIda,d.horarioVolta])if(h!=null&&!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(h))throw Error('Horário inválido.');
 if(!pontoValido(d.origemLatitude,d.origemLongitude)||!pontoValido(d.destinoLatitude,d.destinoLongitude))throw Error('Confirme origem e destino no mapa.');
 return {turmaId:id(d.turmaId),nome:d.nome.trim(),cidade:d.cidade.trim(),categoria:d.categoria,modo:d.modo,origemNome:d.origemNome.trim(),origemLatitude:d.origemLatitude,origemLongitude:d.origemLongitude,destinoNome:d.destinoNome.trim(),destinoLatitude:d.destinoLatitude,destinoLongitude:d.destinoLongitude,dias:[...new Set(d.dias)],horarioIda:d.horarioIda??null,horarioVolta:d.horarioVolta??null,descricao:d.descricao??null,regiao:d.regiao??null,campus:d.campus??null};
}
export function criarServicosRotas(request:Request){
async function listarMinhasRotas(): Promise<RotaPublica[]> {
    const r=await request('/rotas-publicas/minhas');
    if (!Array.isArray(r)) throw new Error('Não foi possível ler suas rotas.');
    return r.map(parseRotaPublica);
}
async function buscarRotaPublica(rotaId: number | string): Promise<RotaPublica> {
    const esperado=id(rotaId);const r=parseRotaPublica(await request(`/rotas-publicas/${esperado}`));
    if(r.id!==esperado) throw new Error('O servidor retornou outra rota.');return r;
}
async function salvarRotaPublica(rotaId: number | null, dados: RotaPublicaDados): Promise<RotaPublica> {
    id(dados.turmaId);
    const body=corpoRotaPublica(dados);
    if (!pontoValido(dados.origemLatitude,dados.origemLongitude) || !pontoValido(dados.destinoLatitude,dados.destinoLongitude)) throw new Error('Confirme origem e destino no mapa.');
    const r=parseRotaPublica(await request(rotaId == null ? '/rotas-publicas' : `/rotas-publicas/${id(rotaId)}`,
        {method:rotaId == null?'POST':'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
    if(r.turmaId!==dados.turmaId || (rotaId!=null && r.id!==rotaId) || r.modo!==dados.modo || r.categoria!==dados.categoria
        || r.nome!==dados.nome.trim() || r.cidade!==dados.cidade.trim()
        || Math.abs(r.origemLatitude-dados.origemLatitude)>1e-7 || Math.abs(r.origemLongitude-dados.origemLongitude)>1e-7
        || Math.abs(r.destinoLatitude-dados.destinoLatitude)>1e-7 || Math.abs(r.destinoLongitude-dados.destinoLongitude)>1e-7)
        throw new Error('O servidor não confirmou os dados e os pontos desta rota.');return r;
}
async function salvarParadasPublicas(rotaId:number, pontos:ParadaPublica[]):Promise<RotaPublica> {
    const ids=new Set<number>();
    if(pontos.length>50)throw Error('Limite de 50 paradas.');
    const payload=pontos.map(p=>{const v=parada(p);if(v.id!==null){if(ids.has(v.id))throw Error('Parada duplicada.');ids.add(v.id);}return {...v,nome:v.nome.trim()};});
    const r=parseRotaPublica(await request(`/rotas-publicas/${id(rotaId)}/paradas`,{
        method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}));
    if(r.id!==rotaId || r.paradas.length!==pontos.length || pontos.some((p,i)=>{
        const salvo=r.paradas[i];return (p.id!=null && p.id!==salvo.id) || p.nome.trim()!==salvo.nome
            || Math.abs(p.latitude-salvo.latitude)>1e-7 || Math.abs(p.longitude-salvo.longitude)>1e-7;
    }))throw new Error('O servidor não confirmou a ordem e as coordenadas das paradas. Recarregue a rota.');return r;
}
async function publicarRota(rotaId:number, publicada:boolean):Promise<RotaPublica> {
    const r=parseRotaPublica(await request(`/rotas-publicas/${id(rotaId)}/publicacao`,{
        method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({valor:publicada})}));
    if(r.id!==rotaId || r.publicada!==publicada)throw new Error('A publicação não foi confirmada.');return r;
}
async function planejarRotaPublica(rotaId:number,sentido:'IDA'|'VOLTA',otimizar:boolean):Promise<PontoPublico[]> {
    if(sentido!=='IDA'&&sentido!=='VOLTA')throw Error('Sentido inválido.');
    const r=await request(`/rotas-publicas/${id(rotaId)}/planejamento?sentido=${sentido}&otimizar=${otimizar}`,{method:'POST'});
    if(!Array.isArray(r))throw new Error('Prévia indisponível.');return r.map(value=>{
        const p=object(value);const v=parada({...p,id:p.paradaId});return {paradaId:v.id,nome:v.nome,latitude:v.latitude,longitude:v.longitude};
    });
}

 async function alterarEstadoRota(rotaId:number,acao:'disponibilidade'|'pontos-excepcionais',valor:boolean){
  if(!['disponibilidade','pontos-excepcionais'].includes(acao)||typeof valor!=='boolean')throw Error('Alteração inválida.');
  const r=parseRotaPublica(await request(`/rotas-publicas/${id(rotaId)}/${acao}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({valor})}));
  if(r.id!==rotaId||(acao==='disponibilidade'?r.ativa:r.permitePontoExcepcional)!==valor)throw Error('O servidor não confirmou a alteração.');
  return r;
 }
 return {listarMinhasRotas,buscarRotaPublica,salvarRotaPublica,salvarParadasPublicas,publicarRota,planejarRotaPublica,alterarEstadoRota};
}
