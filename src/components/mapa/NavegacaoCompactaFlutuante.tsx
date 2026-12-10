import { useEffect, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MapboxGL from '@rnmapbox/maps';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navegacaoCompacta, resumoVigente, mapaCompactoVigente, RECUPERANDO } from '../../services/navegacaoCompacta';
import { theme } from '../../styles/theme';
import { useThemeRevision } from '../../hooks/useThemeRevision';

export function NavegacaoCompactaFlutuante({uid}:{uid:string}) {
    useThemeRevision();
    const estado=useSyncExternalStore(navegacaoCompacta.assinar,navegacaoCompacta.consultar,navegacaoCompacta.consultar);
    const router=useRouter(),insets=useSafeAreaInsets();
    const [agora,setAgora]=useState(Date.now());
    const [recolhida,setRecolhida]=useState(false);
    const [esquerda,setEsquerda]=useState(false);
    const pip=estado?.emPip===true;
    const visivel=!!estado?.habilitado && estado.uid===uid && (!estado.emMapa||pip);
    useEffect(()=>{
        if(!visivel)return;
        setAgora(Date.now());
        const timer=setInterval(()=>setAgora(Date.now()),500);
        return ()=>clearInterval(timer);
    },[visivel]);
    if(!visivel||!estado)return null;
    const instante=Math.max(agora,Date.now());
    const r=resumoVigente(estado.resumo,instante);
    const m=mapaCompactoVigente(estado.mapa,instante);
    const linha=m?.linha??[];
    const shape={type:'FeatureCollection' as const,features:[
        ...(linha.length>=2?[{type:'Feature' as const,properties:{tipo:'rota'},geometry:{type:'LineString' as const,coordinates:linha}}]:[]),
        ...(m?[{type:'Feature' as const,properties:{tipo:'veiculo',conectado:m.conectado},geometry:{type:'Point' as const,coordinates:m.posicao}}]:[]),
    ]};
    const expandido=pip||!recolhida;
    return <View style={[pip?StyleSheet.absoluteFillObject:{position:'absolute',...(esquerda?{left:12}:{right:12}),bottom:Math.max(100,insets.bottom+88),width:240,borderRadius:14},
        {backgroundColor:theme.colors.map.surface,elevation:20,zIndex:1000,overflow:'hidden'}]}>
        {expandido&&<View pointerEvents="none" style={pip?StyleSheet.absoluteFillObject:{height:148}}>
            <MapboxGL.MapView style={{flex:1}} styleURL="mapbox://styles/mapbox/streets-v12" surfaceView={false}
                scaleBarEnabled={false} compassEnabled={false} logoEnabled attributionEnabled
                scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}>
                {m&&<MapboxGL.Camera centerCoordinate={m.posicao} zoomLevel={16.5} heading={m.rumo??0} pitch={0} animationDuration={400} animationMode="easeTo"/>}
                <MapboxGL.ShapeSource id="compactoNavegacao" shape={shape}>
                    <MapboxGL.LineLayer id="compactoRota" filter={['==',['get','tipo'],'rota']} style={{lineColor:'#2563EB',lineWidth:5,lineCap:'round',lineJoin:'round'}}/>
                    <MapboxGL.CircleLayer id="compactoVan" filter={['==',['get','tipo'],'veiculo']} style={{circleRadius:7,circleColor:['case',['get','conectado'],'#2563EB','#64748B'],circleStrokeColor:'#FFFFFF',circleStrokeWidth:2}}/>
                </MapboxGL.ShapeSource>
            </MapboxGL.MapView>
        </View>}
        {!pip&&<TouchableOpacity accessibilityRole="button" accessibilityLabel="Retornar à navegação em andamento"
            onPress={()=>router.navigate('/mapa')} style={expandido?{position:'absolute',top:0,left:0,right:0,height:148}:undefined}>
            {!expandido&&<Text style={{color:theme.colors.map.text,padding:12}}>Abrir mapa</Text>}
        </TouchableOpacity>}
        <View pointerEvents={pip?'none':'auto'} style={[pip?{position:'absolute',top:0,left:0,right:0}:null,{backgroundColor:theme.colors.map.surface,padding:6}]}>
            <Text numberOfLines={2} style={{color:theme.colors.map.text,fontWeight:'700',fontSize:pip?11:13}}>{r?.instrucao??RECUPERANDO}{r?.distanciaManobra!=null?' · '+Math.round(r.distanciaManobra)+' m':''}</Text>
            {expandido&&r&&<Text numberOfLines={1} style={{color:theme.colors.map.textLight,fontSize:pip?10:12}}>{r.paradaOficial??'Próxima parada'} · {r.paradasRestantes} restantes</Text>}
            {!estado.online&&<Text style={{color:theme.colors.map.warning,fontSize:10}}>Sem conexão</Text>}
            {!pip&&<View style={{flexDirection:'row',justifyContent:'flex-end'}}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={recolhida?'Expandir navegação':'Recolher navegação'} onPress={()=>setRecolhida(v=>!v)} style={{padding:8}}><Ionicons name={recolhida?'chevron-down':'chevron-up'} size={20} color={theme.colors.map.text}/></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Mover miniatura para o outro lado" onPress={()=>setEsquerda(v=>!v)} style={{padding:8}}><Ionicons name="swap-horizontal" size={20} color={theme.colors.map.text}/></TouchableOpacity>
            </View>}
        </View>
    </View>;
}
