import {coordenadaValida} from '../../../../packages/maps/index.ts';
export {coordenadaValida};
export function normalizarPontos(lista){
 return Array.isArray(lista)?lista.filter(coordenadaValida).map(p=>({
  latitude:p.latitude,longitude:p.longitude,nome:String(p.nome||p.tipo||'Ponto'),tipo:p.tipo||'PARADA'
 })):[];
}
export {posicaoRecente as gpsRecente,caminhoPosicao} from '../../../../packages/tracking/index.ts';
export function validarRotaDirecoes(response,quantidade){
 const r=response?.routes?.[0];
 return response?.code==='Ok' && Array.isArray(r?.geometry?.coordinates) && r.geometry.coordinates.length>=2 &&
 r.geometry.coordinates.every(c=>Array.isArray(c)&&c.length===2&&Number.isFinite(c[0])&&Math.abs(c[0])<=180&&Number.isFinite(c[1])&&Math.abs(c[1])<=90) &&
 Array.isArray(r.legs)&&r.legs.length===quantidade-1&&
 Array.isArray(response.waypoints)&&response.waypoints.length===quantidade;
}
