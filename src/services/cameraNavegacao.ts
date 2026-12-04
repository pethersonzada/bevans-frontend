export type ModoCamera='ACOMPANHAMENTO'|'LIVRE'|'VISAO_GERAL';
export type PerfilCamera={zoom:number;pitch:number;zona:'CHEGADA'|'PROXIMA'|'URBANA'|'RODOVIA'};
export function perfilCamera(velocidadeKmh:number,distancia:number|null,anterior:PerfilCamera|null,paisagem:boolean):PerfilCamera{
    const d=distancia??Infinity;
    const zona=d<80||(anterior?.zona==='CHEGADA'&&d<100)?'CHEGADA':
        d<200||(anterior?.zona==='PROXIMA'&&d<230)?'PROXIMA':
        velocidadeKmh>=65||(anterior?.zona==='RODOVIA'&&velocidadeKmh>=55)?'RODOVIA':'URBANA';
    const alvo=zona==='CHEGADA'?[18.8,24]:zona==='PROXIMA'?[18,38]:zona==='RODOVIA'?[16,55]:[17.5,48];
    const pitch=Math.min(alvo[1],paisagem?48:55);
    return {zona,zoom:anterior?anterior.zoom+(alvo[0]-anterior.zoom)*0.24:alvo[0],
        pitch:anterior?Math.min(paisagem?48:55,anterior.pitch+(pitch-anterior.pitch)*0.24):pitch};
}
type CoordenadaCamera = [number,number];
export function coordenadaCameraValida(ponto:unknown):ponto is CoordenadaCamera {
    if(!Array.isArray(ponto)||ponto.length!==2)return false;
    const [lng,lat]=ponto;
    return Number.isFinite(lng)&&Number.isFinite(lat)&&Math.abs(lng)>0.001&&Math.abs(lat)>0.001&&Math.abs(lng)<=180&&Math.abs(lat)<=90;
}
export function limitesVisaoGeral(pontos:readonly unknown[]){
    const validos=pontos.filter(coordenadaCameraValida);
    if(!validos.length)return null;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const [lng,lat] of validos){
        minX=Math.min(minX,lng);maxX=Math.max(maxX,lng);minY=Math.min(minY,lat);maxY=Math.max(maxY,lat);
    }
    return {ne:[Math.min(180,maxX+0.00005),Math.min(90,maxY+0.00005)] as CoordenadaCamera,
        sw:[Math.max(-180,minX-0.00005),Math.max(-90,minY-0.00005)] as CoordenadaCamera};
}
export function enquadramentoVisaoGeral(gps:unknown,pendentes:readonly unknown[]){
    if(!coordenadaCameraValida(gps))return null;
    const validos=pendentes.filter(coordenadaCameraValida);
    if(!validos.some(([lng,lat])=>lng!==gps[0]||lat!==gps[1]))
        return {tipo:'CENTRO',centro:gps,zoom:16} as const;
    const limites=limitesVisaoGeral([gps,...validos]);
    return limites?{tipo:'LIMITES',...limites} as const:null;
}

/** A ação exibida sempre descreve o próximo modo, inclusive após um gesto manual. */
export function acaoAlternarCamera(modo: ModoCamera) {
    return modo === 'ACOMPANHAMENTO'
        ? { proximo: 'VISAO_GERAL', icone: 'map-outline', label: 'Visão geral do roteiro' } as const
        : { proximo: 'ACOMPANHAMENTO', icone: 'navigate', label: 'Retomar acompanhamento da van' } as const;
}
