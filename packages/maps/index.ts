export type LatLng = {
    latitude: number;
    longitude: number;
};

export type Projecao = {
    ponto: LatLng;
    distancia: number;
    bearing: number;
    indice: number;
    t: number;
};

export type Coordenada = [number, number];
export type MedidasRota = { coordenadas: Coordenada[]; acumuladas: number[] };
export type ProgressoVisual = { medidas: MedidasRota; metros: number; indice: number; t: number };
export type QuadroNavegacao = { posicao: LatLng; heading: number | null; progresso: ProgressoVisual | null };

export function medirRota(coordenadas: Coordenada[]): MedidasRota {
    const acumuladas = [0];
    for (let i = 1; i < coordenadas.length; i++) {
        acumuladas.push(acumuladas[i - 1] + distanciaMetros(
            { longitude: coordenadas[i - 1][0], latitude: coordenadas[i - 1][1] },
            { longitude: coordenadas[i][0], latitude: coordenadas[i][1] }
        ));
    }
    return { coordenadas, acumuladas };
}

export function metrosProjetados(medidas: MedidasRota, projecao: Projecao): number {
    const i = projecao.indice;
    return medidas.acumuladas[i] + (medidas.acumuladas[i + 1] - medidas.acumuladas[i]) * projecao.t;
}

export function quadroNaRota(medidas: MedidasRota, metros: number, heading: number | null): QuadroNavegacao {
    const { coordenadas, acumuladas } = medidas;
    const fim = coordenadas.length - 1;
    function amostra(distancia: number) {
        const m = Math.max(0, Math.min(acumuladas[fim], distancia));
        let a = 0, b = fim;
        while (a + 1 < b) {
            const meio = (a + b) >> 1;
            if (acumuladas[meio] <= m) a = meio;
            else b = meio;
        }
        const comprimento = acumuladas[a + 1] - acumuladas[a];
        const t = comprimento > 0 ? (m - acumuladas[a]) / comprimento : 0;
        const inicio = coordenadas[a], final = coordenadas[a + 1];
        return {
            posicao: {
                longitude: inicio[0] + (final[0] - inicio[0]) * t,
                latitude: inicio[1] + (final[1] - inicio[1]) * t,
            },
            progresso: { medidas, metros: m, indice: a, t },
        };
    }
    return { ...amostra(metros), heading };
}

export function linhaNavegacao(coordenadas: Coordenada[], tipo: string) {
    return {
        type: 'FeatureCollection' as const,
        features: coordenadas.length >= 2 ? [{
            type: 'Feature' as const, properties: { tipo },
            geometry: { type: 'LineString' as const, coordinates: coordenadas },
        }] : [],
    };
}

export function coordenadasRestantesDoTrecho(coordenadas: Coordenada[], progresso: ProgressoVisual | null, limite: number | null): Coordenada[] {
    if (coordenadas.length < 2 || limite === null || limite <= 0 || limite >= coordenadas.length) return [];
    if (!progresso || progresso.medidas.coordenadas !== coordenadas) return coordenadas.slice(0, limite + 1);
    if (progresso.metros >= progresso.medidas.acumuladas[limite]) return [];
    const { indice, t } = progresso;
    if (indice >= limite) return [];
    const a = coordenadas[indice], b = coordenadas[indice + 1];
    const corte: Coordenada = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return [corte, ...coordenadas.slice(indice + 1, limite + 1)];
}

export function interpolarHeading(origem: number, alvo: number, t: number): number {
    const delta = ((alvo - origem + 180) % 360 + 360) % 360 - 180;
    return (origem + delta * t + 360) % 360;
}

export function distanciaMetros(a: LatLng, b: LatLng): number {
    const R = 6371000;
    const rad = Math.PI / 180;

    const dLat = (b.latitude - a.latitude) * rad;
    const dLng = (b.longitude - a.longitude) * rad;

    const lat1 = a.latitude * rad;
    const lat2 = b.latitude * rad;

    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1) *
        Math.cos(lat2) *
        Math.sin(dLng / 2) ** 2;

    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function projetarNoSegmento(
    p: LatLng,
    a: LatLng,
    b: LatLng
): {
    ponto: LatLng;
    distancia: number;
    t: number;
    bearing: number;
} {
    const metrosPorGrauLat = 111320;
    const metrosPorGrauLng =
        111320 * Math.cos((a.latitude * Math.PI) / 180);

    const toXY = (pt: LatLng) => ({
        x: (pt.longitude - a.longitude) * metrosPorGrauLng,
        y: (pt.latitude - a.latitude) * metrosPorGrauLat,
    });

    const P = toXY(p);
    const B = toXY(b);

    const ABx = B.x;
    const ABy = B.y;

    const comprimentoQuad = ABx * ABx + ABy * ABy;

    let t =
        comprimentoQuad === 0
            ? 0
            : (P.x * ABx + P.y * ABy) / comprimentoQuad;

    t = Math.max(0, Math.min(1, t));

    const projX = ABx * t;
    const projY = ABy * t;

    const latitude = a.latitude + projY / metrosPorGrauLat;
    const longitude = a.longitude + projX / metrosPorGrauLng;

    const ponto = {
        latitude,
        longitude,
    };

    const distancia = distanciaMetros(p, ponto);

    const bearing =
        (Math.atan2(ABx, ABy) * 180 / Math.PI + 360) % 360;

    return {
        ponto,
        distancia,
        t,
        bearing,
    };
}

export function posicaoCompativelComTrecho(medidas: MedidasRota, inicio: number, fim: number,
    posicao: LatLng, precisao: number): boolean {
    const raio = Math.max(25, precisao * 2);
    const ponto = (indice: number): LatLng => ({
        longitude: medidas.coordenadas[indice][0], latitude: medidas.coordenadas[indice][1],
    });
    if (inicio < 0 || fim < inicio || fim >= medidas.coordenadas.length) return false;
    if (inicio === fim) return distanciaMetros(posicao, ponto(inicio)) <= raio;
    for (let i = inicio; i < fim; i++) {
        if (projetarNoSegmento(posicao, ponto(i), ponto(i + 1)).distancia <= raio) return true;
    }
    return false;
}

/** Normaliza apenas quadros visuais já projetados pelo motor. Não procura outra via. */
export function quadroVisualCoerente(quadro: QuadroNavegacao, medidas: MedidasRota | null, tolerancia=2): QuadroNavegacao {
    const progresso = quadro.progresso;
    if (!progresso) return quadro;
    if (!medidas || progresso.medidas !== medidas || !Number.isFinite(progresso.metros) || medidas.coordenadas.length < 2)
        return { ...quadro, progresso: null };
    const naRota = quadroNaRota(medidas, progresso.metros, quadro.heading);
    // Uma transição lateral maior continua livre: não teletransporta a van para a rota.
    return distanciaMetros(quadro.posicao, naRota.posicao) <= tolerancia ? naRota : { ...quadro, progresso: null };
}

/** Intervalo efetivamente confirmado sobre uma mesma geometria, preservando curvas. */
export function coordenadasPercorridas(medidas: MedidasRota, de: number, ate: number): Coordenada[] {
    if (medidas.coordenadas.length < 2 || !Number.isFinite(de) || !Number.isFinite(ate) ||
        de < 0 || ate <= de || ate > medidas.acumuladas[medidas.acumuladas.length - 1]) return [];
    const a = quadroNaRota(medidas, de, null), b = quadroNaRota(medidas, ate, null);
    if (!a.progresso || !b.progresso) return [];
    const inicio: Coordenada = [a.posicao.longitude, a.posicao.latitude];
    const fim: Coordenada = [b.posicao.longitude, b.posicao.latitude];
    const pontos = [inicio, ...medidas.coordenadas.slice(a.progresso.indice + 1, b.progresso.indice + 1), fim];
    return pontos.filter((p, i) => i === 0 || p[0] !== pontos[i - 1][0] || p[1] !== pontos[i - 1][1]);
}

/** Coordenadas físicas de operação: rejeita o sentinela 0,0. */
export function coordenadaValida(p: unknown): p is LatLng {
    if (!p || typeof p !== 'object') return false;
    const { latitude, longitude } = p as Partial<LatLng>;
    return typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
        typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
        !(latitude === 0 && longitude === 0);
}
