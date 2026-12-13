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
export const RAIO_VISAO_GERAL_METROS=3000;
export const ZOOM_MIN_VISAO_GERAL=13.5;
export const ZOOM_CENTRO_VISAO_GERAL=15.5;
export const ZOOM_RETORNO_GPS=17.5;
function distanciaCameraMetros(a:CoordenadaCamera,b:CoordenadaCamera){
    const rad=Math.PI/180;
    const dLat=(b[1]-a[1])*rad,dLng=(b[0]-a[0])*rad;
    const h=Math.sin(dLat/2)**2+Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin(dLng/2)**2;
    return 6371000*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
type JanelaCamera={largura:number;altura:number};
// Estima o zoom de encaixe em Mercator (tile Mapbox de 512 pixels).
// Se o conjunto não cabe no piso de zoom, prioriza o GPS em vez de cortar sua posição.
function cabeNoZoomMinimo(limites:NonNullable<ReturnType<typeof limitesVisaoGeral>>,janela:JanelaCamera){
    const mercator=(lat:number)=>{
        const rad=Math.max(-85.051129,Math.min(85.051129,lat))*Math.PI/180;
        return Math.log(Math.tan(Math.PI/4+rad/2))/(2*Math.PI);
    };
    const escala=512*2**ZOOM_MIN_VISAO_GERAL;
    const largura=(limites.ne[0]-limites.sw[0])/360*escala;
    const altura=Math.abs(mercator(limites.ne[1])-mercator(limites.sw[1]))*escala;
    return largura<=janela.largura&&altura<=janela.altura;
}
export function enquadramentoVisaoGeral(gps:unknown,pendentes:readonly unknown[],janela?:JanelaCamera){
    if(!coordenadaCameraValida(gps))return null;
    const proximas=pendentes.filter(coordenadaCameraValida)
        .filter(p=>distanciaCameraMetros(gps,p)<=RAIO_VISAO_GERAL_METROS&&(p[0]!==gps[0]||p[1]!==gps[1]))
        .slice(0,3);
    const selecionadas:CoordenadaCamera[]=[gps];
    for(const parada of proximas){
        const limites=limitesVisaoGeral([...selecionadas,parada]);
        if(limites&&(!janela||cabeNoZoomMinimo(limites,janela)))selecionadas.push(parada);
    }
    if(selecionadas.length===1)return {tipo:'CENTRO',centro:gps,zoom:ZOOM_CENTRO_VISAO_GERAL} as const;
    const limites=limitesVisaoGeral(selecionadas);
    return limites?{tipo:'LIMITES',...limites} as const:null;
}

/** Enquadra as paradas em torno do GPS, sem deixar o SDK escolher outro centro.
 * A janela é a região livre em dp, descontado o padding adicional.
 */
export function zoomVisaoGeralAncorada(gps:CoordenadaCamera,pendentes:readonly unknown[],janela:JanelaCamera){
    if(!coordenadaCameraValida(gps)||janela.largura<=0||janela.altura<=0)return ZOOM_CENTRO_VISAO_GERAL;
    const mercator=(lat:number)=>Math.log(Math.tan(Math.PI/4+Math.max(-85.051129,Math.min(85.051129,lat))*Math.PI/360))/(2*Math.PI);
    let zoom=ZOOM_CENTRO_VISAO_GERAL;
    for(const p of pendentes.filter(coordenadaCameraValida).filter(p=>distanciaCameraMetros(gps,p)<=RAIO_VISAO_GERAL_METROS).slice(0,3)){
        const dx=Math.abs(p[0]-gps[0])/360+0.00005/360;
        const dy=Math.abs(mercator(p[1])-mercator(gps[1]))+0.00005/360;
        const encaixe=Math.log2(Math.min(janela.largura/(1024*dx),janela.altura/(1024*dy)));
        if(encaixe>=ZOOM_MIN_VISAO_GERAL)zoom=Math.min(zoom,encaixe);
    }
    return Math.max(ZOOM_MIN_VISAO_GERAL,zoom);
}

/** A ação exibida sempre descreve o próximo modo, inclusive após um gesto manual. */
export function acaoAlternarCamera(modo: ModoCamera) {
    return modo === 'ACOMPANHAMENTO'
        ? { proximo: 'VISAO_GERAL', icone: 'map-outline', label: 'Visão geral do roteiro' } as const
        : { proximo: 'ACOMPANHAMENTO', icone: 'navigate', label: 'Retomar acompanhamento da van' } as const;
}
