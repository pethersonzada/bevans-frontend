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

MapboxGL.setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || '');
type Coordinates = { latitude: number; longitude: number };
type Props = { centroMapa: Coordinates; minhaLocalizacao: Coordinates | null; posicaoVan: RadarFix | null; atual: boolean };

export const MapaRadarPassageiro = memo(function MapaRadarPassageiro({ centroMapa, minhaLocalizacao, posicaoVan, atual }: Props) {
    const mapaEscuro = useThemeRevision() === 'dark';
    const focused = useIsFocused();
    const [expandido, setExpandido] = useState(false);
    const [visual, setVisual] = useState<Coordinates | null>(posicaoVan);
    const mostrado = useRef<Coordinates | null>(posicaoVan);
    const ultima = useRef<RadarFix | null>(null);
    const initial = useRef({ centerCoordinate:[centroMapa.longitude,centroMapa.latitude], zoomLevel:15 });
    useEffect(() => {
        if (!focused || !atual || !posicaoVan) return;
        const novo = posicaoVan;
        if (ultima.current && novo.expiresAt <= ultima.current.expiresAt) return;
        const anterior = ultima.current;
        ultima.current = novo;
        const inicio = mostrado.current;
        const inicioEm = Date.now();
        let quadro: number;
        const passo = () => {
            const agora = Date.now();
            if (agora >= novo.expiresAt) return;
            const ponto = interpolarRadar(inicio, anterior, novo, agora - inicioEm);
            mostrado.current = ponto; setVisual(ponto);
            if (ponto !== novo) quadro = requestAnimationFrame(passo);
        };
        passo();
        return () => cancelAnimationFrame(quadro);
    }, [atual, focused, posicaoVan]);
    if (!focused) return null;
    const mapa = <MapboxGL.MapView style={styles.mapa}
        styleURL={mapaEscuro ? MapboxGL.StyleURL.Dark : MapboxGL.StyleURL.Light}
        attributionEnabled compassEnabled={false} onMapIdle={e => {
            initial.current = { centerCoordinate:e.properties.center, zoomLevel:e.properties.zoom };
        }}>
        <MapboxGL.Camera defaultSettings={initial.current} />
        {minhaLocalizacao && <MapboxGL.PointAnnotation id="passageiro-local" coordinate={[minhaLocalizacao.longitude, minhaLocalizacao.latitude]}>
            <View style={styles.marker}><Ionicons name="person" size={14} color={theme.colors.map.actionText}/></View>
        </MapboxGL.PointAnnotation>}
        {visual && <MapboxGL.PointAnnotation id="van-passageiro" coordinate={[visual.longitude, visual.latitude]}>
            <View style={[styles.marker, !atual && styles.atrasado]}><Ionicons name="bus-outline" size={19} color={theme.colors.map.actionText}/></View>
        </MapboxGL.PointAnnotation>}
    </MapboxGL.MapView>;
    const hora = posicaoVan ? new Date(posicaoVan.expiresAt - 30000).toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit', second:'2-digit' }) : null;
    const rodape = <View style={styles.rodape}>
        <Text style={styles.texto}>{atual ? 'Van em viagem' : 'Localização desatualizada'}{hora ? ` · Atualização ${hora}` : ''}</Text>
        <Pressable accessibilityRole="button" onPress={() => setExpandido(v => !v)}>
            <Text style={styles.botao}>{expandido ? 'Fechar mapa' : 'Expandir mapa'}</Text>
        </Pressable>
    </View>;
    return expandido ? <Modal visible onRequestClose={() => setExpandido(false)}>
        <SafeAreaView style={styles.mapa}>{mapa}{rodape}</SafeAreaView>
    </Modal> : <View style={styles.mapa}>{mapa}{rodape}</View>;
});
const styles = themedStyles(() => StyleSheet.create({
    mapa:{flex:1, backgroundColor:theme.colors.map.background},
    marker:{backgroundColor:theme.colors.map.action,width:30,height:30,borderRadius:15,alignItems:'center',justifyContent:'center'},
    atrasado:{opacity:.55}, rodape:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',padding:8,gap:6},
    texto:{fontSize:12,color:theme.colors.map.text},botao:{fontWeight:'600',color:theme.colors.primary},
}));
