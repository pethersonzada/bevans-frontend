import { themedStyles } from '../../styles/themedStyles';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { Ionicons } from '@expo/vector-icons';
import MapboxGL from '@rnmapbox/maps';
import { useIsFocused } from 'expo-router/react-navigation';
import { memo, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '../../styles/theme';
import { interpolarRadar, type RadarFix } from '../../services/radarVisual';
import { distanciaMetros } from '../../services/geometriaNavegacao';

MapboxGL.setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || '');
type Coordinates = { latitude: number; longitude: number; heading?:number };
type Props = { centroMapa: Coordinates; minhaLocalizacao: Coordinates | null; posicaoVan: RadarFix | null; atual: boolean; onExpandir?: (expandido: boolean) => void };
const lngLat = (p:Coordinates):[number,number] => [p.longitude,p.latitude];
const MIN_ZOOM = 5;
const MAX_ZOOM = 20;
const limitarZoom = (zoom:number) => Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,zoom));

export const MapaRadarPassageiro = memo(function MapaRadarPassageiro({ centroMapa, minhaLocalizacao, posicaoVan, atual, onExpandir }: Props) {
    const mapaEscuro = useThemeRevision() === 'dark';
    const focused = useIsFocused();
    const [expandido, setExpandido] = useState(false);
    const [seguindo,setSeguindo] = useState(true);
    const seguindoRef = useRef(true);
    const camera = useRef<MapboxGL.Camera>(null);
    const [zoom,setZoom] = useState(15);
    const zoomRef = useRef(15);
    const gestoRef = useRef(false);
    const centroRef = useRef(lngLat(posicaoVan ?? centroMapa));
    const [visual, setVisual] = useState<Coordinates | null>(posicaoVan);
    const mostrado = useRef<Coordinates | null>(posicaoVan);
    const ultima = useRef<RadarFix | null>(null);
    const ultimaCamera = useRef<Coordinates | null>(null);
    const initial = useRef({ centerCoordinate:lngLat(posicaoVan ?? centroMapa), zoomLevel:15 });
    const aoVivo = atual && !!posicaoVan && posicaoVan.expiresAt > Date.now();

    function atualizarZoom(valor:number) {
        if (!Number.isFinite(valor)) return;
        const nivel = limitarZoom(valor);
        zoomRef.current = nivel;
        setZoom(nivel);
    }
    function moverCamera(ponto:Coordinates) {
        if (!focused) return;
        centroRef.current = lngLat(ponto);
        camera.current?.setCamera({centerCoordinate:centroRef.current,zoomLevel:zoomRef.current,animationDuration:650,animationMode:'easeTo'});
        ultimaCamera.current = ponto;
    }
    function alterarZoom(delta:number) {
        if (!focused || !camera.current) return;
        const nivel = limitarZoom(zoomRef.current + delta);
        if (nivel === zoomRef.current) return;
        gestoRef.current = false;
        atualizarZoom(nivel);
        // Um comando só de zoom preserva o centro, inclusive quando o mapa está livre.
        camera.current.setCamera({zoomLevel:nivel,animationDuration:220,animationMode:'easeTo'});
    }
    function abrirMapa() {
        gestoRef.current = false;
        initial.current = {centerCoordinate:centroRef.current,zoomLevel:zoomRef.current};
        setExpandido(true);
        onExpandir?.(true);
    }
    function fecharMapa() {
        gestoRef.current = false;
        if (posicaoVan) {
            seguindoRef.current = true; setSeguindo(true);
            centroRef.current = lngLat(posicaoVan);
            ultimaCamera.current = null;
        }
        initial.current = {centerCoordinate:centroRef.current,zoomLevel:zoomRef.current};
        setExpandido(false);
        onExpandir?.(false);
    }
    function centralizarVan() {
        if (!posicaoVan) return;
        seguindoRef.current = true; setSeguindo(true);
        moverCamera(posicaoVan);
    }
    function centralizarPassageiro() {
        if (!minhaLocalizacao) return;
        seguindoRef.current=false; setSeguindo(false);
        moverCamera(minhaLocalizacao);
    }
    useEffect(() => {
        if (!focused || !aoVivo || !posicaoVan) return;
        const novo = posicaoVan;
        if (seguindoRef.current && (!ultimaCamera.current || distanciaMetros(ultimaCamera.current,novo)>5)) moverCamera(novo);
        if (ultima.current && novo.expiresAt <= ultima.current.expiresAt) {
            // Ao reabrir o mapa, a animação anterior pode ter sido interrompida.
            mostrado.current = novo; setVisual(novo);
            return;
        }
        const anterior = ultima.current;
        ultima.current = novo;
        const inicio = mostrado.current;
        const inicioEm = Date.now();
        let quadro: number | undefined;
        const passo = () => {
            const agora = Date.now();
            if (agora >= novo.expiresAt) return;
            const ponto = interpolarRadar(inicio, anterior, novo, agora - inicioEm);
            mostrado.current = ponto; setVisual(ponto);
            if (ponto !== novo) quadro = requestAnimationFrame(passo);
        };
        passo();
        return () => { if (quadro!==undefined) cancelAnimationFrame(quadro); };
    }, [aoVivo, focused, posicaoVan, expandido]);
    useEffect(() => {
        if (!focused || !expandido) return;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            fecharMapa(); return true;
        });
        return () => subscription.remove();
    }, [focused, expandido, posicaoVan, onExpandir]);

    const hora = posicaoVan ? new Date(posicaoVan.observadoEm ?? posicaoVan.expiresAt - 30000).toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit', second:'2-digit' }) : null;
    const marcadorVan = aoVivo && posicaoVan ? visual ?? posicaoVan : null;
    const mapa = <View style={styles.mapaArea}>
        <MapboxGL.MapView style={styles.mapa}
            styleURL={mapaEscuro ? MapboxGL.StyleURL.Dark : MapboxGL.StyleURL.Light}
            attributionEnabled compassEnabled={false} pitchEnabled={false} rotateEnabled={false}
            scrollEnabled={focused && expandido} zoomEnabled={focused && expandido}
            onCameraChanged={e=>{
                if (!focused || !expandido || !e.gestures.isGestureActive) return;
                gestoRef.current = true;
                if (seguindoRef.current) {seguindoRef.current=false;setSeguindo(false);}
                atualizarZoom(e.properties.zoom);
                centroRef.current = [e.properties.center[0],e.properties.center[1]];
            }}
            onMapIdle={e=>{
                if (!focused || e.gestures.isGestureActive) return;
                centroRef.current = [e.properties.center[0],e.properties.center[1]];
                // Não substitui o zoom solicitado por um evento intermediário de animação.
                if (gestoRef.current) {atualizarZoom(e.properties.zoom);gestoRef.current=false;}
            }}
            onDidFinishLoadingMap={()=>{if(seguindoRef.current && posicaoVan)moverCamera(posicaoVan);}}>
            <MapboxGL.Camera ref={camera} defaultSettings={initial.current} minZoomLevel={MIN_ZOOM} maxZoomLevel={MAX_ZOOM}/>
            {minhaLocalizacao && <MapboxGL.PointAnnotation id="passageiro-local" coordinate={lngLat(minhaLocalizacao)}>
                <View style={styles.pessoa}><Ionicons name="person" size={14} color="#FFFFFF"/></View>
            </MapboxGL.PointAnnotation>}
            {marcadorVan && <MapboxGL.PointAnnotation id="van-passageiro" coordinate={lngLat(marcadorVan)}>
                <View style={[styles.markerVan,!aoVivo&&styles.atrasado]}>
                    <Ionicons name={marcadorVan.heading === undefined ? "bus" : "navigate"} size={21} color="#FFFFFF" style={{transform:[{rotate:`${marcadorVan.heading??0}deg`}]}}/>
                </View>
            </MapboxGL.PointAnnotation>}
        </MapboxGL.MapView>
        <View style={styles.zoomControles}>
            <Pressable accessibilityRole="button" accessibilityLabel="Aumentar zoom" accessibilityState={{disabled:zoom>=MAX_ZOOM}}
                disabled={zoom>=MAX_ZOOM} style={[styles.zoomBotao,zoom>=MAX_ZOOM&&styles.zoomDesabilitado]} onPress={()=>alterarZoom(1)}>
                <Ionicons name="add" size={24} color={theme.colors.text}/>
            </Pressable>
            <View style={styles.zoomDivisor}/>
            <Pressable accessibilityRole="button" accessibilityLabel="Diminuir zoom" accessibilityState={{disabled:zoom<=MIN_ZOOM}}
                disabled={zoom<=MIN_ZOOM} style={[styles.zoomBotao,zoom<=MIN_ZOOM&&styles.zoomDesabilitado]} onPress={()=>alterarZoom(-1)}>
                <Ionicons name="remove" size={24} color={theme.colors.text}/>
            </Pressable>
        </View>
        <View style={styles.controles}>
            {minhaLocalizacao&&<Pressable accessibilityRole="button" accessibilityLabel="Minha localização" style={styles.controle} onPress={centralizarPassageiro}>
                <Ionicons name="locate-outline" size={21} color={theme.colors.text}/>
            </Pressable>}
            {posicaoVan&&<Pressable accessibilityRole="button" accessibilityLabel="Centralizar e acompanhar a van" accessibilityState={{selected:seguindo}} style={[styles.controle,seguindo&&styles.controleAtivo]} onPress={centralizarVan}>
                <Ionicons name="bus-outline" size={21} color={seguindo?theme.colors.surface:theme.colors.text}/>
            </Pressable>}
        </View>
    </View>;
    const rodape = <View style={styles.rodape}>
        <View style={styles.legenda}>
            <View style={[styles.dotVan,!aoVivo&&styles.dotAtrasado]}/>
            <Text style={styles.status}>{aoVivo?'Van em tempo real':posicaoVan?'Última posição conhecida':'Aguardando localização da van'}</Text>
            {hora&&<Text style={styles.texto}> · {hora}</Text>}
        </View>
        <View style={styles.rodapeAcoes}>
            <View style={[styles.legenda,styles.flexLegenda]}>
                {minhaLocalizacao&&<><View style={styles.dotPessoa}/><Text style={styles.texto}>Você</Text></>}
                {!seguindo&&<Text style={styles.texto}>{minhaLocalizacao?' · ':''}{expandido?'Mapa livre':'Câmera pausada'}</Text>}
            </View>
            {!expandido&&<Pressable accessibilityRole="button" accessibilityLabel="Abrir mapa em tela cheia" style={styles.expandir} onPress={abrirMapa}>
                <Ionicons name="expand-outline" size={17} color={theme.colors.primary}/>
                <Text style={styles.expandirTexto}>Tela cheia</Text>
            </Pressable>}
        </View>
    </View>;
    // Mesmo caminho de reconciliação React para o MapView em ambos os tamanhos.
    return <View style={styles.mapa} pointerEvents={focused ? 'auto' : 'none'}
            importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}>
        <View style={[styles.header, !expandido && {display:'none'}]}>
            <Text style={styles.titulo}>Radar da Van</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Fechar mapa em tela cheia" style={styles.controle} onPress={fecharMapa}>
                <Ionicons name="close" size={24} color={theme.colors.text}/>
            </Pressable>
        </View>
        {mapa}{rodape}
    </View>;
});
const styles = themedStyles(() => StyleSheet.create({
    mapa:{flex:1,backgroundColor:theme.colors.map.background},
    mapaArea:{flex:1,position:'relative'},
    markerVan:{width:38,height:38,borderRadius:19,backgroundColor:'#175CD3',borderWidth:2,borderColor:'#FFFFFF',alignItems:'center',justifyContent:'center'},
    pessoa:{width:26,height:26,borderRadius:13,backgroundColor:'#18794E',borderWidth:2,borderColor:'#FFFFFF',alignItems:'center',justifyContent:'center'},
    atrasado:{backgroundColor:'#737373'},
    controles:{position:'absolute',top:10,right:10,gap:8},
    zoomControles:{position:'absolute',top:10,left:10,backgroundColor:theme.colors.surface,borderWidth:1,borderColor:theme.colors.border,borderRadius:12,overflow:'hidden'},
    zoomBotao:{width:44,height:44,alignItems:'center',justifyContent:'center'},
    zoomDivisor:{height:StyleSheet.hairlineWidth,backgroundColor:theme.colors.border},
    zoomDesabilitado:{opacity:.35},
    rodapeAcoes:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
    flexLegenda:{flex:1,minWidth:0},
    expandir:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,paddingHorizontal:10,borderRadius:10,backgroundColor:theme.colors.subtle},
    expandirTexto:{fontSize:13,fontWeight:'700',color:theme.colors.primary},
    controle:{width:44,height:44,borderRadius:12,backgroundColor:theme.colors.surface,borderWidth:1,borderColor:theme.colors.border,alignItems:'center',justifyContent:'center'},
    controleAtivo:{backgroundColor:theme.colors.primary,borderColor:theme.colors.primary},
    rodape:{paddingHorizontal:12,paddingVertical:8,gap:4,backgroundColor:theme.colors.surface,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:theme.colors.border},
    legenda:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:4},
    dotVan:{width:8,height:8,borderRadius:4,backgroundColor:'#175CD3'},
    dotAtrasado:{backgroundColor:'#737373'},
    dotPessoa:{width:8,height:8,borderRadius:4,backgroundColor:'#18794E'},
    status:{fontSize:13,fontWeight:'700',color:theme.colors.text},
    texto:{fontSize:12,color:theme.colors.textLight},
    header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',padding:12,backgroundColor:theme.colors.surface},
    titulo:{fontSize:20,fontWeight:'700',color:theme.colors.text},
}));
