import { useEffect, useState, useSyncExternalStore } from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { navegacaoCompacta, resumoVigente, RECUPERANDO } from '../../services/navegacaoCompacta';
export function NavegacaoCompactaFlutuante({uid}:{uid:string}) {
    const estado = useSyncExternalStore(navegacaoCompacta.assinar,navegacaoCompacta.consultar,navegacaoCompacta.consultar);
    const router = useRouter();
    const [agora,setAgora] = useState(Date.now());
    useEffect(() => {
        if (!estado?.habilitado || estado.emMapa || estado.uid !== uid) return;
        setAgora(Date.now());
        const timer=setInterval(()=>setAgora(Date.now()),1000);
        return ()=>clearInterval(timer);
    },[estado?.habilitado,estado?.emMapa,estado?.uid,uid]);
    if (!estado?.habilitado || estado.emMapa || estado.uid !== uid) return null;
    const r = resumoVigente(estado.resumo,Math.max(agora,Date.now()));
    return <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retornar à navegação em andamento"
        onPress={()=>router.dismissTo('/mapa')}
        style={{position:'absolute',right:12,bottom:100,maxWidth:240,padding:14,borderRadius:12,backgroundColor:'#172637',elevation:10,zIndex:100}}>
        <Text style={{color:'#fff',fontWeight:'700'}}>Navegação em andamento</Text>
        <Text style={{color:'#fff',marginTop:4}}>{r?.instrucao ?? RECUPERANDO}{r?.distanciaManobra!=null?' · '+Math.round(r.distanciaManobra)+' m':''}</Text>
        {r && <Text style={{color:'#fff',fontSize:12}}>Próxima parada oficial · {r.paradasRestantes} restantes{r.eta!=null?' · ETA '+r.destinoEta+': '+r.eta+' min':''} · {r.online?'Conectado':'Sem conexão'}</Text>}
        <Text style={{color:'#bedcff',fontSize:12,marginTop:5}}>Toque para abrir o mapa</Text>
    </TouchableOpacity>;
}
