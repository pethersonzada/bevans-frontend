import { theme } from '../styles/theme';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { useEffect,useState } from 'react';
import { useIsFocused } from 'expo-router/react-navigation';
import { Button,Text,View } from 'react-native';
import * as Location from 'expo-location';
import { useRemoteResource } from '../hooks/useRemoteResource';
import { useCompartilhamentoGps } from '../hooks/useCompartilhamentoGps';
import { consultarGps,posicaoRecente } from '../services/rastreamento';
import { errorMessage } from '../config/api';
import MapaPreviaPublica from './MapaPreviaPublica';
export function RastreamentoViagem({tipo,id,motorista,onFinalizada,somenteEstado=false}:{tipo:string;id:string;motorista:boolean;onFinalizada?:()=>void;somenteEstado?:boolean}) {
    useThemeRevision();
    const focused=useIsFocused();const [compartilhar,setCompartilhar]=useState(false),[erro,setErro]=useState(''),[agora,setAgora]=useState(Date.now());
    const [finalizada,setFinalizada]=useState(false);
    const {data,error}=useRemoteResource(finalizada?false:`gps:${tipo}:${id}`,async signal=>{const p=await consultarGps(tipo,id,signal);if(!signal.aborted&&p.estado==='FINALIZADA'){setFinalizada(true);setCompartilhar(false);onFinalizada?.();}return p;},10000);
    useEffect(()=>{if(!focused||somenteEstado)return;const timer=setInterval(()=>setAgora(Date.now()),1000);return()=>clearInterval(timer);},[focused,somenteEstado]);
    useCompartilhamentoGps(tipo, id, focused && !somenteEstado && motorista && compartilhar && !finalizada, setErro);
    // O controle do motorista observa somente o encerramento oficial.
    // O mapa de navegação continua responsável pelo envio da localização.
    if(somenteEstado)return null;
    const p=focused&&!error?posicaoRecente(data,agora):null;
    return <View style={{gap:8}}><Text style={{ color: theme.colors.text }}>{finalizada?'Viagem encerrada':p?'Localização atualizada':'Localização indisponível ou desatualizada'}</Text>
        {data?.observadoEm&&<Text style={{ color: theme.colors.text }}>Última atualização: {new Date(data.observadoEm).toLocaleString('pt-BR')}</Text>}
        <Text style={{ color: theme.colors.text }} accessibilityLiveRegion="polite">{error||erro}</Text>
        {p&&<MapaPreviaPublica pontos={[{...p,nome:'Van',paradaId:null}]}/>}
        {motorista&&!finalizada&&<Button title={compartilhar?'Parar compartilhamento GPS':'Compartilhar GPS nesta viagem'} onPress={()=>{if(compartilhar){setCompartilhar(false);return;}void Location.requestForegroundPermissionsAsync().then(r=>{if(r.status==='granted')setCompartilhar(true);else setErro('Permissão de localização negada.');}).catch(e=>setErro(errorMessage(e)));}}/>}
    </View>;
}
