import {AppState} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import {apiRequest,getApiSession,isApiSessionActive,estadoMutacoesAtualizacao,prepararBarreiraAtualizacao,gpsForegroundAtualizacao,type ApiSession} from '../config/api';
import {TAREFA_GPS,gpsSegundoPlanoAtualizacaoOcupado} from './gpsSegundoPlano';
import {existeMotorSegundoPlano} from './amostrasSegundoPlano';
import {pipNativo} from './pipNativo';
import {chaveIdentidadeNavegacao,persistenciaIdentidade,navegacaoAtualizacaoOcupada} from './sessaoNavegacao';
import {createMaintenanceCoordinator,validLeaseId,type MaintenanceRecord} from '../../../../packages/updates/maintenance.ts';
import type {UpdateTransport} from '../../../../packages/updates/controller.ts';
const KEY='@bevans:reserva-atualizacao:v1';
type Captured={uid:string;current():boolean;session:ApiSession};
export function criarSegurancaAtualizacao(native:UpdateTransport){
 return createMaintenanceCoordinator({
  session(){const session=getApiSession();if(!session)return null;return {uid:session.owner.uid,session,current:()=>isApiSessionActive(session)};},
  async localIdle(s){
   if(!s.current()||AppState.currentState!=='active'||pipNativo.ativo()||navegacaoAtualizacaoOcupada()||gpsForegroundAtualizacao()||gpsSegundoPlanoAtualizacaoOcupado()||existeMotorSegundoPlano()||estadoMutacoesAtualizacao().pending!==0)return false;
   try{
    const stored=await persistenciaIdentidade.executar(async()=>{const items=Object.fromEntries(await AsyncStorage.multiGet(['firebaseUid','userId','@bevans:gps-ativo:v1']));if(items.firebaseUid!==s.uid||!items.userId||!/^\d+$/.test(items.userId))throw Error('Identidade local não confirmada.');return [await AsyncStorage.getItem(chaveIdentidadeNavegacao(items.userId)),items['@bevans:gps-ativo:v1']];});
    const gps=await Location.hasStartedLocationUpdatesAsync(TAREFA_GPS);
    return !gps&&!stored.some(v=>v!==null)&&s.current()&&AppState.currentState==='active'&&!pipNativo.ativo()&&!navegacaoAtualizacaoOcupada()&&!gpsForegroundAtualizacao()&&!gpsSegundoPlanoAtualizacaoOcupado()&&!existeMotorSegundoPlano()&&estadoMutacoesAtualizacao().pending===0;
   }catch{return false;}
  },
  freeze:prepararBarreiraAtualizacao,
  async read(){const raw=await AsyncStorage.getItem(KEY);if(!raw)return null;const record=JSON.parse(raw) as MaintenanceRecord;if(!validLeaseId(record.id)||typeof record.uid!=='string'||!record.uid)throw Error('Reserva local inválida.');return record;},
  async write(record){if(record)await AsyncStorage.setItem(KEY,JSON.stringify(record));else await AsyncStorage.removeItem(KEY);},
  newId(){if(!native.newRequestId)throw Error('Atualizador indisponível.');return native.newRequestId();},
  async request(s,path,method,body){const captured=s as Captured;if(!captured.current())throw Error('Sessão alterada.');const value=await apiRequest(path,{method,headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:captured.session.signal,affectsData:false,timeoutMs:10000});if(!captured.current())throw Error('Sessão alterada.');return value;},
  now:()=>performance.now(),
  cancelNative:()=>native.cancelInstall?.()??Promise.resolve(false),
 });
}
