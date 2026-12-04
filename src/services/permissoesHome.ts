import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { ativarPushAndroid } from './push';
import { getCurrentCoordinates } from './location';

export async function verificarPermissoesHome(){
    const [notificacoes,gps]=await Promise.all([Notifications.getPermissionsAsync(),Location.getForegroundPermissionsAsync()]);
    return {notificacoes: notificacoes.status==='granted',gps:gps.status==='granted',
        podeNotificacoes:notificacoes.canAskAgain,podeGps:gps.canAskAgain};
}
export async function permitirNotificacoesHome(owner:string,atual:()=>boolean){
    if(!atual()) return false;
    if(Platform.OS==='android') {await ativarPushAndroid(owner,atual);return atual();}
    const permission=await Notifications.requestPermissionsAsync();
    return atual()&&permission.status==='granted';
}
export async function permitirGpsHome(motorista:boolean,signal:AbortSignal){
    if(signal.aborted) return null;
    return getCurrentCoordinates({signal,accuracy:motorista?Location.Accuracy.High:Location.Accuracy.Balanced});
}
