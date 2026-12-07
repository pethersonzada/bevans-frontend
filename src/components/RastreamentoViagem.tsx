import { theme } from '../styles/theme';
import { useThemeRevision } from '../hooks/useThemeRevision';
import { useEffect,useRef,useState } from 'react';
import { useIsFocused } from 'expo-router/react-navigation';
import { Button,Text,View } from 'react-native';
import * as Location from 'expo-location';
import { useRemoteResource } from '../hooks/useRemoteResource';
import { useCompartilhamentoGps } from '../hooks/useCompartilhamentoGps';
import { consultarGps,posicaoRecente } from '../services/rastreamento';
import { consultarPublicacaoNativa, pararPublicacaoNativa } from '../services/navigationLocation';
import { errorMessage, onResourceUnavailable, apiAccountUid } from '../config/api';
import MapaPreviaPublica from './MapaPreviaPublica';
export function RastreamentoViagem({tipo,id,motorista,onFinalizada,onIndisponivel,somenteEstado=false}:{tipo:string;id:string;motorista:boolean;onFinalizada?:()=>void;onIndisponivel?:()=>void;somenteEstado?:boolean}) {
    useThemeRevision();
    const focused=useIsFocused();const [compartilhar,setCompartilhar]=useState(false),[erro,setErro]=useState(''),[agora,setAgora]=useState(Date.now());
    const [finalizada,setFinalizada]=useState(false);
    const [indisponivel,setIndisponivel]=useState(false);
    const interacao=useRef(0);
    const terminal=useRef(false);
    const callbackTerminal=useRef(onIndisponivel);callbackTerminal.current=onIndisponivel;
    function invalidar(){
        if(terminal.current)return;
        terminal.current=true;interacao.current++;
        setIndisponivel(true);setCompartilhar(false);
        if(motorista)void pararPublicacaoNativa(tipo,id,apiAccountUid?.()).catch(()=>{});
        callbackTerminal.current?.();
    }
    useEffect(()=>{
        terminal.current=false;
        return onResourceUnavailable?.(e=>{if(tipo==='VIAGEM' && e.resource==='viagem' && e.resourceId===id)invalidar();});
    },[tipo,id,motorista]);
    useEffect(()=>{
        if(!motorista||somenteEstado)return;
        let montado=true;const versao=interacao.current;
        void consultarPublicacaoNativa(tipo,id).then(ativo=>{if(montado&&interacao.current===versao&&ativo)setCompartilhar(true);}).catch(()=>{});
        return()=>{montado=false;};
    },[motorista,somenteEstado,tipo,id]);
    const {data,error}=useRemoteResource(finalizada||indisponivel?false:`gps:${tipo}:${id}`,async signal=>{const p=await consultarGps(tipo,id,signal);if(!signal.aborted&&p.estado==='FINALIZADA'){setFinalizada(true);setCompartilhar(false);if(motorista)void pararPublicacaoNativa(tipo,id).catch(()=>{});onFinalizada?.();}return p;},10000,undefined,{
        terminal:e=>tipo==='VIAGEM'&&(e as {status?:number})?.status===404,
        onTerminal:invalidar,
    });
    useEffect(()=>{if(!focused||somenteEstado)return;const timer=setInterval(()=>setAgora(Date.now()),1000);return()=>clearInterval(timer);},[focused,somenteEstado]);
    useCompartilhamentoGps(tipo, id, focused && !somenteEstado && motorista && compartilhar && !finalizada && !indisponivel, setErro,invalidar);
    // O controle do motorista observa somente o encerramento oficial.
    // O mapa de navegação continua responsável pelo envio da localização.
    if(somenteEstado)return null;
    const p=focused&&!error?posicaoRecente(data,agora):null;
    return <View style={{gap:8}}><Text style={{ color: theme.colors.text }}>{finalizada?'Viagem encerrada':p?'Localização atualizada':'Localização indisponível ou desatualizada'}</Text>
        {data?.observadoEm&&<Text style={{ color: theme.colors.text }}>Última atualização: {new Date(data.observadoEm).toLocaleString('pt-BR')}</Text>}
        <Text style={{ color: theme.colors.text }} accessibilityLiveRegion="polite">{error||erro}</Text>
        {p&&<MapaPreviaPublica pontos={[{...p,nome:'Van',paradaId:null}]}/>}
        {motorista&&!finalizada&&!indisponivel&&<Text style={{color:theme.colors.text}}>Durante a viagem, a localização pode continuar sendo compartilhada com a tela bloqueada. Você pode parar o compartilhamento a qualquer momento.</Text>}
        {motorista&&!finalizada&&!indisponivel&&<Button title={compartilhar?'Parar compartilhamento GPS':'Compartilhar GPS nesta viagem'} onPress={()=>{interacao.current++;if(compartilhar){setCompartilhar(false);void pararPublicacaoNativa(tipo,id).catch(e=>setErro(errorMessage(e)));return;}const versao=interacao.current;void Location.requestForegroundPermissionsAsync().then(r=>{if(terminal.current||versao!==interacao.current)return;if(r.status==='granted')setCompartilhar(true);else setErro('Permissão de localização negada.');}).catch(e=>setErro(errorMessage(e)));}}/>}
    </View>;
}
