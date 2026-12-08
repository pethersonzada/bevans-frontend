import { useEffect, useState, useSyncExternalStore } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { navegacaoCompacta, resumoVigente, RECUPERANDO } from '../../services/navegacaoCompacta';
export function NavegacaoCompactaFlutuante({uid}:{uid:string}) {
    const estado = useSyncExternalStore(navegacaoCompacta.assinar,navegacaoCompacta.consultar,navegacaoCompacta.consultar);
    const router=useRouter(),insets=useSafeAreaInsets();
    const [agora,setAgora]=useState(Date.now());
    const [recolhida,setRecolhida]=useState(false);
    const [esquerda,setEsquerda]=useState(false);
    useEffect(() => {
        if (!estado?.habilitado || estado.emMapa || estado.uid !== uid) return;
        setAgora(Date.now());
        const timer=setInterval(()=>setAgora(Date.now()),1000);
        return ()=>clearInterval(timer);
    },[estado?.habilitado,estado?.emMapa,estado?.uid,uid]);
    if (!estado?.habilitado || estado.emMapa || estado.uid !== uid) return null;
    const r=resumoVigente(estado.resumo,Math.max(agora,Date.now()));
    return <View style={{position:'absolute',...(esquerda?{left:12}:{right:12}),bottom:Math.max(100,insets.bottom+88),maxWidth:220,padding:10,borderRadius:12,backgroundColor:'#172637',elevation:10,zIndex:100}}>
        <View style={{flexDirection:'row',justifyContent:'space-between'}}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={recolhida?'Expandir navegação':'Recolher navegação'} onPress={()=>setRecolhida(v=>!v)}><Text style={{color:'#bedcff',padding:8}}>{recolhida?'Expandir':'Recolher'}</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Mover miniatura para o outro lado" onPress={()=>setEsquerda(v=>!v)}><Text style={{color:'#bedcff',padding:8}}>Mover</Text></TouchableOpacity>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retornar à navegação em andamento" onPress={()=>router.navigate('/mapa')}>
            <Text style={{color:'#fff',fontWeight:'700'}}>Navegação em andamento</Text>
            {!recolhida && r?.croqui && <Svg width="100%" height={86} viewBox="0 0 100 100" accessibilityLabel="Croqui local do trecho, sem mapa base">
                <Polyline points={r.croqui.linha.map(p=>p.join(',')).join(' ')} stroke="#69c4ff" strokeWidth={4} fill="none" strokeLinejoin="round"/>
                <Circle cx={r.croqui.van[0]} cy={r.croqui.van[1]} r={5} fill="#fff"/>
            </Svg>}
            <Text style={{color:'#fff',marginTop:4}}>{r?.instrucao ?? RECUPERANDO}{r?.distanciaManobra!=null?' · '+Math.round(r.distanciaManobra)+' m':''}</Text>
            {!recolhida && r && <Text style={{color:'#fff',fontSize:12}}>{r.paradaOficial??'Próxima parada oficial'} · {r.paradasRestantes} restantes{r.eta!=null?' · ETA '+r.destinoEta+': '+r.eta+' min':''}</Text>}
            <Text style={{color:'#bedcff',fontSize:12,marginTop:5}}>{estado.online?'Conectado':'Sem conexão'} · Abrir mapa</Text>
        </TouchableOpacity>
    </View>;
}
