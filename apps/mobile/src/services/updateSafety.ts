import {AppState} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import {getApiSession,isApiSessionActive,estadoMutacoesAtualizacao} from '../config/api';
import {TAREFA_GPS} from './gpsSegundoPlano';
import {existeMotorSegundoPlano} from './amostrasSegundoPlano';
import {pipNativo} from './pipNativo';
import type {SessionUser} from './session';
import {canInstall} from '../../../../packages/updates/index.ts';
// Existing per-resource reads are not a global maintenance lease. Never assume an inactive account.
// The missing contract must cover all modalities, other clients and in-flight mutations.
export async function autorizarInstalacao(user:SessionUser):Promise<boolean>{
 const session=getApiSession();
 if(!user.id||!session||AppState.currentState!=='active'||pipNativo.ativo())return false;
 try{
  const keys=await AsyncStorage.getAllKeys();
  const persisted=await AsyncStorage.multiGet(keys.filter(k=>k.startsWith('@bevans:sessao-navegacao:v1:')||k==='@bevans:gps-ativo:v1'));
  const gpsActive=await Location.hasStartedLocationUpdatesAsync(TAREFA_GPS)||existeMotorSegundoPlano()||persisted.some(([,v])=>v!==null);
  const mutations=estadoMutacoesAtualizacao();
  return canInstall({foreground:AppState.currentState==='active',officialStateKnown:false,activeOperation:true,pendingMutation:mutations.pending>0||mutations.uncertain||mutations.locked,gpsActive,sessionUnchanged:isApiSessionActive(session),explicitConsent:true});
 }catch{return false;}
}
