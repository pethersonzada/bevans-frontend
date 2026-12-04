import { distanciaMetros, type LatLng } from './geometriaNavegacao';
import type { EtaRadar } from './radarEventos';
export type RadarFix = LatLng & { expiresAt: number; observadoEm?: number; velocidade?: number; precisao?: number; heading?: number; eta?: EtaRadar|null };
type VisualFix = LatLng & {heading?:number};
const bearing=(a:LatLng,b:LatLng)=>{
    const rad=Math.PI/180, lat1=a.latitude*rad,lat2=b.latitude*rad,dl=(b.longitude-a.longitude)*rad;
    return (Math.atan2(Math.sin(dl)*Math.cos(lat2),Math.cos(lat1)*Math.sin(lat2)-Math.sin(lat1)*Math.cos(lat2)*Math.cos(dl))/rad+360)%360;
};
export function atualizarFixRadar(anterior:RadarFix|null,novo:RadarFix|null):RadarFix|null {
    if(!novo || novo.expiresAt<=Date.now()) return null;
    if(!anterior) return novo;
    const delta=(novo.observadoEm??novo.expiresAt)-(anterior.observadoEm??anterior.expiresAt);
    if(delta<0) return anterior.expiresAt>Date.now()?anterior:null;
    if(delta===0) return {...novo,heading:novo.heading??anterior.heading};
    const distance=distanciaMetros(anterior,novo);
    const heading=novo.heading??(distance>Math.max(3,novo.precisao??0,anterior.precisao??0)&&
        delta<=15000&&distance<=Math.max(30,(novo.velocidade??32)*delta/1000+Math.max(10,novo.precisao??0))
        ?bearing(anterior,novo):anterior.heading);
    return {...novo,heading};
}
export function fixRadarMaisRecente(anterior: RadarFix | null, novo: RadarFix | null) {
    return novo && (!anterior || novo.expiresAt > anterior.expiresAt) ? novo : anterior;
}
export function interpolarRadar(inicio: VisualFix | null, anterior: RadarFix | null, novo: RadarFix, decorrido: number): VisualFix {
    const intervalo = (novo.observadoEm??novo.expiresAt) - (anterior?.observadoEm??anterior?.expiresAt??0);
    if (!inicio || intervalo <= 0 || intervalo > 15000 ||
        distanciaMetros(inicio, novo) > Math.max(30, (novo.velocidade??32) * intervalo / 1000 + (novo.precisao??0)) ||
        (inicio.latitude === novo.latitude && inicio.longitude === novo.longitude)) return novo;
    const fração = Math.max(0, decorrido) / Math.min(900, intervalo * .6);
    if (fração >= 1) return novo;
    const heading = inicio.heading === undefined || novo.heading === undefined ? novo.heading :
        (inicio.heading + (((novo.heading-inicio.heading+540)%360)-180)*fração+360)%360;
    return { heading, latitude: inicio.latitude + (novo.latitude - inicio.latitude) * fração,
        longitude: inicio.longitude + (novo.longitude - inicio.longitude) * fração };
}
