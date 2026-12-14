import type {Pagina,RegistroOperacional,EstadoViagem,EstadoOperacional} from './index.ts';
export const objeto = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
export const inteiroNaoNegativo = (v:unknown):v is number => typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function idSeguro(value:unknown):number {
 if((typeof value!=='number'&&typeof value!=='string')||!/^\d+$/.test(String(value))||! /^[1-9]\d*$/.test(String(value))||!Number.isSafeInteger(Number(value)))throw new Error('Identificador inválido.');
 return Number(value);
}
export const estadosOperacionais:ReadonlySet<EstadoOperacional> = new Set(['AGUARDANDO','EMBARCADO','NAO_EMBARCOU','DESEMBARCADO']);
export function estadoOperacionalValido(v:unknown):v is EstadoOperacional{return typeof v==='string'&&estadosOperacionais.has(v as EstadoOperacional);}
export function registroBaseValido(v:unknown):v is Pick<RegistroOperacional,'id'|'versao'|'estado'> {
 return objeto(v)&&inteiroNaoNegativo(v.id)&&v.id>0&&inteiroNaoNegativo(v.versao)&&estadoOperacionalValido(v.estado);
}
export function itensPagina<T>(v:unknown):T[] {
 if(!objeto(v)||!Array.isArray(v.itens))throw new Error('A API retornou uma lista inválida.');
 return v.itens as T[];
}
export function paginaValida<T>(value:Pagina<T>|null):Pagina<T>{
 if(!value||!Array.isArray(value.itens)||!inteiroNaoNegativo(value.pagina)||!inteiroNaoNegativo(value.totalPaginas)||!inteiroNaoNegativo(value.total)||
    (value.tamanho!==undefined&&(!inteiroNaoNegativo(value.tamanho)||value.tamanho===0)))
  throw new Error('O servidor retornou uma página inválida.');
 return value;
}
export function estadoViagemValido(v:unknown):v is EstadoViagem {
 return objeto(v)&&(v.status==='INATIVA'||(v.status==='ATIVA'&&inteiroNaoNegativo(v.viagemId)&&v.viagemId>0));
}
