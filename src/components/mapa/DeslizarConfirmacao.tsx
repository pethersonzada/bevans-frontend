import { useRef, useState, useEffect } from 'react';
import { ActivityIndicator, AppState, Animated, PanResponder, Text, View, Vibration } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../styles/theme';
import { useThemeRevision } from '../../hooks/useThemeRevision';
import { useAppAlert } from '../../contexts/AppAlertContext';
import { criarTravaConfirmacao, deslizeCompleto } from '../../services/deslizeConfirmacao';
const INDICADOR=48;
type Props={label:string;accessibilityLabel:string;disabled?:boolean;processando?:boolean;onConfirm:()=>void|Promise<void>};
export function DeslizarConfirmacao(props:Props){
    useThemeRevision();
    const Alert=useAppAlert();
    const atual=useRef(props);atual.current=props;
    const trilho=useRef(0),cancelado=useRef(false),iniciado=useRef(false),dialogo=useRef<object|null>(null);
    const trava=useRef(criarTravaConfirmacao()).current;
    const x=useRef(new Animated.Value(0)).current;
    const [largura,setLargura]=useState(0),[ocupado,setOcupado]=useState(false);
    const montado=useRef(true);
    useEffect(()=>{
        montado.current=true;
        const sub=AppState.addEventListener('change',estado=>{if(estado!=='active'){dialogo.current=null;cancelado.current=true;iniciado.current=false;x.setValue(0);}});
        return()=>{montado.current=false;dialogo.current=null;sub.remove();x.stopAnimation();};
    },[x]);
    const voltar=()=>Animated.spring(x,{toValue:0,useNativeDriver:false,speed:18,bounciness:0}).start();
    async function confirmar(){
        if(!montado.current||atual.current.disabled||atual.current.processando||!trava.iniciar())return;
        setOcupado(true);
        x.setValue(trilho.current);
        // Feedback de início de processamento; sucesso continua vindo do servidor.
        try{Vibration.vibrate(25);}catch{}
        try{await atual.current.onConfirm();}catch(error){if(montado.current)Alert.alert('Não foi possível confirmar',error instanceof Error?error.message:'Confira o estado oficial antes de tentar novamente.');}finally{
            trava.finalizar();
            if(montado.current){setOcupado(false);voltar();}
        }
    }
    const pan=useRef(PanResponder.create({
        onStartShouldSetPanResponder:()=>montado.current&&!dialogo.current&&!atual.current.disabled&&!atual.current.processando&&!trava.ocupada()&&trilho.current>=72,
        onMoveShouldSetPanResponder:()=>false,
        onPanResponderGrant:()=>{cancelado.current=!!dialogo.current||trava.ocupada()||!montado.current;iniciado.current=!cancelado.current;if(iniciado.current){x.stopAnimation();x.setValue(0);}},
        onPanResponderMove:(_,g)=>{
            if(g.numberActiveTouches!==1||atual.current.disabled||atual.current.processando)cancelado.current=true;
            if(!cancelado.current)x.setValue(Math.min(trilho.current,Math.max(0,g.dx)));
        },
        onPanResponderRelease:(_,g)=>{
            const ok=iniciado.current&&deslizeCompleto(g.dx,g.dy,trilho.current,cancelado.current);
            iniciado.current=false;
            if(ok)void confirmar();else if(!trava.ocupada())voltar();
        },
        onPanResponderTerminationRequest:()=>true,
        onPanResponderTerminate:()=>{cancelado.current=true;iniciado.current=false;voltar();},
    })).current;
    const bloqueado=!!props.disabled||!!props.processando||ocupado;
    function alternativa(){
        if(!montado.current||atual.current.disabled||atual.current.processando||trava.ocupada()||dialogo.current)return;
        const pedido={};
        dialogo.current=pedido;
        const encerrar=()=>{if(dialogo.current!==pedido)return false;dialogo.current=null;return true;};
        Alert.alert(atual.current.accessibilityLabel,'Confirme somente se a operação realmente ocorreu.',[
            {text:'Cancelar',style:'cancel',onPress:()=>{encerrar();}},
            {text:'Confirmar operação',onPress:()=>{if(encerrar())return confirmar();}},
        ],{cancelable:true,onDismiss:()=>{encerrar();}});
    }
    return <View onLayout={e=>{const w=Math.max(0,e.nativeEvent.layout.width-INDICADOR-8);trilho.current=w;setLargura(w);}}
        style={{flex:1,minHeight:56,borderRadius:14,overflow:'hidden',backgroundColor:theme.colors.map.input,opacity:bloqueado&&!ocupado?0.6:1,justifyContent:'center'}}>
        <Animated.View pointerEvents="none" style={{position:'absolute',left:0,top:0,bottom:0,width:Animated.add(x,INDICADOR+8),backgroundColor:theme.colors.map.route,opacity:0.22}}/>
        <Text numberOfLines={2} style={{paddingLeft:60,paddingRight:8,color:theme.colors.map.text,fontWeight:'700',fontSize:13,textAlign:'center'}}>
            {ocupado||props.processando?'Confirmando…':props.label}
        </Text>
        <Animated.View {...pan.panHandlers} accessible accessibilityRole="button" accessibilityLabel={props.accessibilityLabel}
            accessibilityHint="Deslize até o fim ou use a ação de acessibilidade para abrir uma confirmação"
            accessibilityState={{disabled:bloqueado,busy:ocupado||!!props.processando}}
            accessibilityActions={[{name:'activate',label:'Abrir confirmação'}]}
            onAccessibilityAction={e=>{if(e.nativeEvent.actionName==='activate')alternativa();}}
            style={{position:'absolute',left:4,top:4,bottom:4,width:INDICADOR,borderRadius:11,alignItems:'center',justifyContent:'center',
                backgroundColor:theme.colors.map.action,transform:[{translateX:x}]}}>
            {ocupado||props.processando?<ActivityIndicator color={theme.colors.map.actionText}/>:<Ionicons name="arrow-forward" size={24} color={theme.colors.map.actionText}/>}
        </Animated.View>
        {largura<72&&!bloqueado&&<Text onPress={alternativa} accessibilityRole="button" style={{color:theme.colors.map.text,fontSize:12,textAlign:'center',padding:6}}>Abrir confirmação</Text>}
    </View>;
}
