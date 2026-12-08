import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { BackHandler, Text, TouchableOpacity, View } from 'react-native';
import { useSessaoNavegacao } from '../contexts/SessaoNavegacaoContext';
import { type ParametrosNavegacao } from '../services/sessaoNavegacao';
import { AsyncState } from '../components/AsyncState';
const vazio=()=>null;
const semAssinatura=()=>()=>{};
/** A rota apresenta a sessão; desmontá-la nunca desmonta o motor autenticado. */
export default function Mapa(){
    const controle=useSessaoNavegacao(),router=useRouter(),owner=useRef<object>({});
    const {sentido,turmaId,rotaId,viagemId,modalidade}=useLocalSearchParams<ParametrosNavegacao>();
    const ler=useCallback(()=>controle?.lerVista(owner.current)??null,[controle]);
    const vista=useSyncExternalStore(controle?.assinarVista??semAssinatura,ler,vazio);
    const [aceito,setAceito]=useState<boolean|null>(null);
    useFocusEffect(useCallback(()=>{
        if(!controle)return;
        const aceitou=controle.anexar(owner.current,{sentido,turmaId,rotaId,viagemId,modalidade});
        setAceito(aceitou);
        if(!aceitou)return;
        const back=BackHandler.addEventListener('hardwareBackPress',()=>{
            router.replace('/(tabs)/home');return true;
        });
        return()=>{back.remove();controle.desanexar(owner.current);};
    },[controle,sentido,turmaId,rotaId,viagemId,modalidade,router]));
    if(vista)return <>{vista}</>;
    if(aceito!==false&&controle?.consultar())return <AsyncState loading appearance="map" title="Carregando navegação..." />;
    return <View style={{flex:1,justifyContent:'center',padding:20,gap:16}}>
        <Text>Conferindo a sessão de navegação.</Text>
        <TouchableOpacity accessibilityRole="button" onPress={()=>router.replace({pathname:'/mapa',params:controle?.parametrosAtivos()??{}})}><Text>Retomar navegação</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" onPress={()=>router.replace('/(tabs)/home')}><Text>Voltar ao início</Text></TouchableOpacity>
    </View>;
}
