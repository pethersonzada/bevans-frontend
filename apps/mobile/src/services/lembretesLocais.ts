import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { dataLocal, idLembrete, prefixoConta, prefixoLembretes, prefixoTurma, type Lembrete, type PerfilLembrete, type SentidoLembrete } from './planejamentoLembretes';

let queue=Promise.resolve();
function serial(task:()=>Promise<void>){
    const next=queue.catch(()=>{}).then(task);queue=next.catch(()=>{});return next;
}
export function sincronizarLembretes(owner:string,turma:number,plan:Lembrete[],current:()=>boolean){
    return serial(async()=>{
        if(!current())return;
        const permission=await Notifications.getPermissionsAsync();
        const wanted=new Map((permission.status==='granted'?plan:[]).map(p=>[p.id,p]));
        const existing=await Notifications.getAllScheduledNotificationsAsync();
        const keep=new Set<string>();
        for(const item of existing){
            if(!current())return;
            if(!item.identifier.startsWith(prefixoTurma(owner,turma)))continue;
            const p=wanted.get(item.identifier);
            if(p&&item.content.data?.at===p.at&&!keep.has(p.id))keep.add(p.id);
            else await Notifications.cancelScheduledNotificationAsync(item.identifier);
        }
        if(Platform.OS==='android'&&wanted.size)await Notifications.setNotificationChannelAsync('operacional',{name:'Viagens',importance:Notifications.AndroidImportance.DEFAULT,lockscreenVisibility:Notifications.AndroidNotificationVisibility.PRIVATE});
        for(const p of wanted.values()){
            if(!current())return;
            if(keep.has(p.id)||p.at<=Date.now())continue;
            await Notifications.scheduleNotificationAsync({identifier:p.id,content:{title:p.title,body:p.body,data:{at:p.at,lembrete:true}},
                trigger:{type:Notifications.SchedulableTriggerInputTypes.DATE,date:new Date(p.at),channelId:'operacional'}});
            if(!current())await Notifications.cancelScheduledNotificationAsync(p.id);
        }
    });
}
export function cancelarLembretesHoje(owner:string,turma:number,perfil:PerfilLembrete,sentidos:readonly SentidoLembrete[],date=new Date()){
    return serial(async()=>{
        for(const sentido of sentidos)await Notifications.cancelScheduledNotificationAsync(idLembrete(owner,turma,dataLocal(date),sentido,perfil));
    });
}
export function limparLembretesDeOutrasContas(owner:string|null, current:()=>boolean=()=>true){
    return serial(async()=>{
        if(!current())return;
        for(const item of await Notifications.getAllScheduledNotificationsAsync()){
            if(!current())return;
            if(item.identifier.startsWith(prefixoLembretes)&&(!owner||!item.identifier.startsWith(prefixoConta(owner))))
                await Notifications.cancelScheduledNotificationAsync(item.identifier);
        }
    });
}

const chavePartida=(owner:string,turma:number,date:Date,sentido:SentidoLembrete)=>'@'+idLembrete(owner,turma,dataLocal(date),sentido,'motorista');
export function registrarPartidaLembrete(owner:string,turma:number,sentido:SentidoLembrete,date=new Date()){
    return serial(async()=>{
        await AsyncStorage.setItem(chavePartida(owner,turma,date,sentido),'1');
        await Notifications.cancelScheduledNotificationAsync(idLembrete(owner,turma,dataLocal(date),sentido,'motorista'));
    });
}
export async function partidasRegistradasHoje(owner:string,turma:number,date=new Date()):Promise<SentidoLembrete[]>{
    const sentidos:SentidoLembrete[]=['IDA','VOLTA'];
    const result=await Promise.all(sentidos.map(async sentido=>await AsyncStorage.getItem(chavePartida(owner,turma,date,sentido))==='1'?sentido:null));
    return result.filter((s):s is SentidoLembrete=>s!==null);
}

/** Consulta os agendamentos reais para apresentar status sem prometer entrega. */
export async function consultarLembretesAgendados(owner:string,turma:number):Promise<string[]>{
    if((await Notifications.getPermissionsAsync()).status!=='granted')return [];
    return (await Notifications.getAllScheduledNotificationsAsync())
        .filter(item=>item.identifier.startsWith(prefixoTurma(owner,turma)))
        .map(item=>item.identifier);
}
