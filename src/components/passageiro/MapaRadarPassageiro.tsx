import { themedStyles } from '../../styles/themedStyles';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { Ionicons } from '@expo/vector-icons';
import MapboxGL from '@rnmapbox/maps';
import { useIsFocused } from 'expo-router/react-navigation';
import { memo, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { theme } from '../../styles/theme';
import { interpolarRadar, type RadarFix } from '../../services/radarVisual';
import { distanciaMetros } from '../../services/geometriaNavegacao';

MapboxGL.setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || '');
type Coordinates = { latitude: number; longitude: number };
type Props = { centroMapa: Coordinates; minhaLocalizacao: Coordinates | null; posicaoVan: RadarFix | null; atual: boolean };
const lngLat = (p:Coordinates):[number,number] => [p.longitude,p.latitude];

export const MapaRadarPassageiro = memo(function MapaRadarPassageiro({ centroMapa, minhaLocalizacao, posicaoVan, atual }: Props) {
    const mapaEscuro = useThemeRevision() === 'dark';
    const focused = useIsFocused();
    const [expandido, setExpandido] = useState(false);
    const [seguindo,setSeguindo] = useState(true);
    const seguindoRef = useRef(true);
    const camera = useRef<MapboxGL.Camera>(null);
    const [visual, setVisual] = useState<Coordinates | null>(posicaoVan);
    const mostrado = useRef<Coordinates | null>(posicaoVan);
    const ultima = useRef<RadarFix | null>(null);
    const ultimaCamera = useRef<Coordinates | null>(null);
    const initial = useRef({ centerCoordinate:lngLat(posicaoVan ?? centroMapa), zoomLevel:15 });
    const aoVivo = atual && !!posicaoVan && posicaoVan.expiresAt > Date.now();

    function moverCamera(ponto:Coordinates, zoom?:number) {
        if (!focused) return;
        camera.current?.setCamera({centerCoordinate:lngLat(ponto),...(zoom===undefined?{}:{zoomLevel:zoom}),animationDuration:650,animationMode:'easeTo'});
        ultimaCamera.current = ponto;
    }
    function centralizarVan() {
        if (!posicaoVan) return;
        seguindoRef.current = true; setSeguindo(true);
        moverCamera(posicaoVan);
    }
    function centralizarPassageiro() {
        if (!minhaLocalizacao) return;
        seguindoRef.current=false; setSeguindo(false);
        moverCamera(minhaLocalizacao,15);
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
    if (!focused) return null;

    const hora = posicaoVan ? new Date(posicaoVan.expiresAt - 30000).toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit', second:'2-digit' }) : null;
    const marcadorVan = visual ?? posicaoVan;
    const mapa = <View style={styles.mapaArea}>
        <MapboxGL.MapView style={styles.mapa}
            styleURL={mapaEscuro ? MapboxGL.StyleURL.Dark : MapboxGL.StyleURL.Light}
            attributionEnabled compassEnabled={false} pitchEnabled={false} rotateEnabled={false}
            onCameraChanged={e=>{
                if(e.gestures.isGestureActive && seguindoRef.current){seguindoRef.current=false;setSeguindo(false);}
            }}
            onMapIdle={e=>{initial.current={centerCoordinate:[e.properties.center[0],e.properties.center[1]],zoomLevel:e.properties.zoom};}}
            onDidFinishLoadingMap={()=>{if(seguindoRef.current && posicaoVan)moverCamera(posicaoVan);}}>
            <MapboxGL.Camera ref={camera} defaultSettings={initial.current}/>
            {minhaLocalizacao && <MapboxGL.PointAnnotation id="passageiro-local" coordinate={lngLat(minhaLocalizacao)}>
                <View style={styles.pessoa}><Ionicons name="person" size={14} color="#FFFFFF"/></View>
            </MapboxGL.PointAnnotation>}
            {marcadorVan && <MapboxGL.PointAnnotation id="van-passageiro" coordinate={lngLat(marcadorVan)}>
                <View style={[styles.markerVan,!aoVivo&&styles.atrasado]}>
                    <Ionicons name="bus" size={21} color="#FFFFFF"/>
                </View>
            </MapboxGL.PointAnnotation>}
        </MapboxGL.MapView>
        <View style={styles.controles}>
            <Pressable accessibilityRole="button" accessibilityLabel={expandido?'Fechar mapa':'Expandir mapa'} style={styles.controle} onPress={()=>setExpandido(v=>!v)}>
                <Ionicons name={expandido?'contract-outline':'expand-outline'} size={21} color={theme.colors.text}/>
            </Pressable>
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
            <Text style={styles.status}>{aoVivo?'Van em tempo real':'Última posição conhecida'}</Text>
            {hora&&<Text style={styles.texto}> · {hora}</Text>}
        </View>
        <View style={styles.legenda}>
            {minhaLocalizacao&&<><View style={styles.dotPessoa}/><Text style={styles.texto}>Você</Text></>}
            {!seguindo&&<Text style={styles.texto}>{minhaLocalizacao?' · ':''}Mapa livre</Text>}
        </View>
    </View>;
    return expandido ? <Modal visible onRequestClose={()=>setExpandido(false)}>
        <SafeAreaView style={styles.mapa}>
            <View style={styles.header}>
                <Text style={styles.titulo}>Radar da Van</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Voltar ao início" style={styles.controle} onPress={()=>setExpandido(false)}>
                    <Ionicons name="close" size={24} color={theme.colors.text}/>
                </Pressable>
            </View>
            {mapa}{rodape}
        </SafeAreaView>
    </Modal> : <View style={styles.mapa}>{mapa}{rodape}</View>;
});
const styles = themedStyles(() => StyleSheet.create({
    mapa:{flex:1,backgroundColor:theme.colors.map.background},
    mapaArea:{flex:1,position:'relative'},
    markerVan:{width:38,height:38,borderRadius:19,backgroundColor:'#175CD3',borderWidth:2,borderColor:'#FFFFFF',alignItems:'center',justifyContent:'center'},
    pessoa:{width:26,height:26,borderRadius:13,backgroundColor:'#18794E',borderWidth:2,borderColor:'#FFFFFF',alignItems:'center',justifyContent:'center'},
    atrasado:{backgroundColor:'#737373'},
    controles:{position:'absolute',top:10,right:10,gap:8},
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
