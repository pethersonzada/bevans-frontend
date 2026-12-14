import {requireOptionalNativeModule} from 'expo';
import {Platform} from 'react-native';
import {createUpdateController,type UpdateTransport} from '../../../../packages/updates/controller.ts';
import {parsePrivateManifest} from '../../../../packages/updates/index.ts';
import {API_URL} from '../config/config';
import {getApiSession,assertApiSession} from '../config/api';
import {criarSegurancaAtualizacao} from './updateSafety';
type AuthArgs=[base:string,token:string,uid:string];
type NativePrivate=Omit<UpdateTransport,'consultar'|'baixar'|'prepareInstall'|'confirmInstall'>&{
 consultar(channel:Parameters<UpdateTransport['consultar']>[0],...auth:AuthArgs):Promise<string>;
 baixar(variant:Parameters<UpdateTransport['baixar']>[0],wifi:boolean,...auth:AuthArgs):ReturnType<UpdateTransport['baixar']>;
 prepareInstall(variant:Parameters<NonNullable<UpdateTransport['prepareInstall']>>[0],lease:string,ms:number,...auth:AuthArgs):Promise<number>;
 confirmInstall(lease:string,ms:number,...auth:AuthArgs):Promise<boolean>;
};
const native=Platform.OS==='android'?requireOptionalNativeModule<NativePrivate>('BevansUpdates'):null;
async function withAuth<T>(call:(...auth:AuthArgs)=>Promise<T>):Promise<T>{
 const session=getApiSession();assertApiSession(session);
 if(!API_URL||!API_URL.startsWith('https://'))throw Error('Distribuição privada indisponível.');
 const abort=()=>native?.cancelar();session.signal.addEventListener('abort',abort,{once:true});
 try{
  const token=await session.owner.getIdToken();assertApiSession(session);
  const result=await call(API_URL,token,session.owner.uid);assertApiSession(session);return result;
 }finally{session.signal.removeEventListener('abort',abort);}
}
const transport:UpdateTransport|null=native?{
 installed:()=>native.installed(),
 consultar:channel=>withAuth(async(...auth)=>{const raw=await native.consultar(channel,...auth);parsePrivateManifest(JSON.parse(raw));return raw;}),
 baixar:(variant,wifi)=>withAuth((...auth)=>native.baixar(variant,wifi,...auth)),
 prepareInstall:(variant,lease,ms)=>withAuth((...auth)=>native.prepareInstall(variant,lease,ms,...auth)),
 confirmInstall:(lease,ms)=>withAuth((...auth)=>native.confirmInstall(lease,ms,...auth)),
 cancelar:()=>native.cancelar(),descartar:()=>native.descartar!(),wifi:()=>native.wifi!(),
 preferencias:()=>native.preferencias!(),preferir:(channel,wifi)=>native.preferir!(channel,wifi),
 installStatus:()=>native.installStatus!(),requestPermission:()=>native.requestPermission!(),
 newRequestId:()=>native.newRequestId!(),cancelInstall:()=>native.cancelInstall!(),
 addListener:(name,listener)=>native.addListener(name,listener),
}:null;
export const atualizacoes=createUpdateController(transport,Date.now,transport?criarSegurancaAtualizacao(transport):undefined);
