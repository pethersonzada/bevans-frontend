import {identifier,type Request,type Write} from '../turmas/index.ts';
export type Endereco={id:number;apelido:string;rua:string;numero:string;bairro:string;complemento?:string;latitude:number|null;longitude:number|null};
type Dados=Partial<Omit<Endereco,'id'>>;
function coordenadas(lat:unknown,lon:unknown):boolean{
 return typeof lat==='number'&&typeof lon==='number'&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&!(lat===0&&lon===0);
}
export function parseEndereco(raw:unknown):Endereco{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Resposta de endereço inválida.');
 const x=raw as Record<string,unknown>,text=(k:string)=>typeof x[k]==='string'?x[k] as string:'';
 const id=identifier(x.id as number);
 if((x.latitude!=null||x.longitude!=null)&&!coordenadas(x.latitude,x.longitude))throw Error('O servidor retornou coordenadas inválidas.');
 return {id,apelido:text('apelido'),rua:text('rua'),numero:text('numero'),bairro:text('bairro'),complemento:text('complemento'),latitude:(x.latitude??null) as number|null,longitude:(x.longitude??null) as number|null};
}
export function corpoEndereco(dados:Dados,criacao:boolean){
 const body:Dados={};
 for(const k of ['apelido','rua','numero','bairro','complemento'] as const){
  if(dados[k]!==undefined){if(typeof dados[k]!=='string')throw Error('Campo de endereço inválido.');body[k]=dados[k]!.trim();}
 }
 if((criacao||body.apelido!==undefined)&&!body.apelido)throw Error('Informe o apelido do endereço.');
 if(criacao&&(!body.rua||!body.numero))throw Error('Informe rua e número do endereço.');
 if(criacao||dados.latitude!==undefined||dados.longitude!==undefined){
  if(!coordenadas(dados.latitude,dados.longitude))throw Error('Confirme um ponto válido no mapa.');
  body.latitude=dados.latitude;body.longitude=dados.longitude;
 }
 if(!Object.keys(body).length)throw Error('Nenhuma alteração informada.');
 return body;
}
export function criarServicosEnderecos(request:Request,write:Write=request){
 async function listarEnderecos(id:string|number,signal?:AbortSignal){
  const raw=await request(`/enderecos/usuario/${identifier(id)}`,signal?{signal}:undefined);
  if(!Array.isArray(raw))throw Error('Resposta inválida do servidor.');
  return raw.map(parseEndereco);
 }
 async function salvarEndereco(userId:string|number,id:string|number|null,dados:Dados){
  identifier(userId);const body=corpoEndereco(dados,id===null);
  const r=parseEndereco(await request(id===null?`/enderecos/usuario/${identifier(userId)}`:`/enderecos/${identifier(id)}`,{method:id===null?'POST':'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
  if(id!==null&&r.id!==identifier(id))throw Error('O servidor não confirmou o endereço salvo.');
  if(body.latitude!==undefined&&(!coordenadas(r.latitude,r.longitude)||Math.abs(r.latitude!-body.latitude!)>1e-7||Math.abs(r.longitude!-body.longitude!)>1e-7))throw Error('O servidor não confirmou o ponto salvo.');
  return r;
 }
 async function excluirEndereco(id:string|number){await write(`/enderecos/${identifier(id)}`,{method:'DELETE'});}
 return {listarEnderecos,salvarEndereco,excluirEndereco};
}
