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
export function limitesVisaoGeral(pontos:readonly (readonly [number,number])[]){
    if(!pontos.length)return null;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const [x,y] of pontos){if(!Number.isFinite(x)||!Number.isFinite(y))return null;
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
    return {ne:[maxX+0.00005,maxY+0.00005] as [number,number],sw:[minX-0.00005,minY-0.00005] as [number,number]};
}

/** A ação exibida sempre descreve o próximo modo, inclusive após um gesto manual. */
export function acaoAlternarCamera(modo: ModoCamera) {
    return modo === 'ACOMPANHAMENTO'
        ? { proximo: 'VISAO_GERAL', icone: 'map-outline', label: 'Visão geral do roteiro' } as const
        : { proximo: 'ACOMPANHAMENTO', icone: 'navigate', label: 'Retomar acompanhamento da van' } as const;
}
