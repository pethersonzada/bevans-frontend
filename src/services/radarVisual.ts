import { distanciaMetros, type LatLng } from './geometriaNavegacao';
export type RadarFix = LatLng & { expiresAt: number };
export function fixRadarMaisRecente(anterior: RadarFix | null, novo: RadarFix | null) {
    return novo && (!anterior || novo.expiresAt > anterior.expiresAt) ? novo : anterior;
}
export function interpolarRadar(inicio: LatLng | null, anterior: RadarFix | null, novo: RadarFix, decorrido: number): LatLng {
    const intervalo = novo.expiresAt - (anterior?.expiresAt ?? 0);
    if (!inicio || intervalo <= 0 || intervalo > 15000 ||
        distanciaMetros(inicio, novo) > Math.max(30, 32 * intervalo / 1000) ||
        (inicio.latitude === novo.latitude && inicio.longitude === novo.longitude)) return novo;
    const fração = Math.max(0, decorrido) / Math.min(900, intervalo * .6);
    if (fração >= 1) return novo;
    return { latitude: inicio.latitude + (novo.latitude - inicio.latitude) * fração,
        longitude: inicio.longitude + (novo.longitude - inicio.longitude) * fração };
}
