const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');
const radar=load('src/services/radarEventos.ts');
const makeFix=(now=Date.now(),extra={})=>({viagemId:7,estado:'ATUALIZADA',latitude:-8,longitude:-35,
 observadoEm:new Date(now-1000).toISOString(),expiraEm:new Date(now+29000).toISOString(),precisao:5,velocidade:10,
 eta:{paradasAntes:2,distanciaRestanteMetros:1300,etaMinSegundos:90,etaMaxSegundos:180,confianca:'MEDIA',
 ordemRevisao:3,atualizadoEm:new Date(now).toISOString(),alvo:'EMBARQUE'},...extra});

test('radar valida ETA individual e descarta posição e previsão na expiração ou revogação',()=>{
 const now=Date.now(),fix=makeFix(now);
 assert.equal(radar.normalizarRadar(fix,7,now).position.eta.paradasAntes,2);
 assert.equal(radar.normalizarRadar(fix,7,now+29000).position,null);
 assert.equal(radar.normalizarRadar({...fix,estado:'FINALIZADA'},7,now).position,null);
 assert.equal(radar.normalizarRadar({...fix,estado:'SEM_AUTORIZACAO'},7,now).position,null);
 assert.equal(radar.normalizarRadar(fix,8,now).position,null);
 assert.equal(radar.normalizarRadar({...fix,eta:{...fix.eta,confianca:'ALTA'}},7,now).position.eta,null);
 assert.equal(radar.normalizarRadar({...fix,eta:null},7,now).position.eta,null);
});
test('parser SSE aceita fragmentação e ignora heartbeat; queda usa snapshot REST e terminal não reconecta',async()=>{
 const snapshots=[],parse=radar.criarParserRadar(s=>snapshots.push(s));
 const event='event:localizacao\r\ndata:'+JSON.stringify(makeFix())+'\r\n\r\n';
 parse(':heartbeat\n\n'+event.slice(0,31));parse(event.slice(31));
 assert.equal(snapshots.length,1);
 const received=[],signal=new AbortController().signal;let fallback=0;
 await radar.consumirRadar(7,signal,async apply=>{apply(makeFix());throw Error('offline');},
 async()=>{fallback++;return makeFix();},s=>received.push(s));
 assert.equal(fallback,1);assert.equal(received[1].position,null);assert.equal(received[2].position.eta.ordemRevisao,3);
 await radar.consumirRadar(7,signal,async apply=>apply({viagemId:7,estado:'FINALIZADA'}),
 async()=>{fallback++;return makeFix();},s=>received.push(s));
 assert.equal(fallback,1);assert.equal(received.at(-1).estado,'FINALIZADA');
 const controller=new AbortController();
 await radar.consumirRadar(7,controller.signal,async apply=>{controller.abort();apply(makeFix());},
 async()=>{fallback++;return makeFix();},()=>assert.fail('cancelado'));
 assert.equal(fallback,1);
});
test('rumo interpolado segue arco curto e correção de ETA no mesmo fix é aceita',()=>{
 const geo=load('src/services/geometriaNavegacao.ts'),visual=load('src/services/radarVisual.ts',{'./geometriaNavegacao':geo});
 const now=Date.now(),a={latitude:-8,longitude:-35,heading:350,expiresAt:now+20000,observadoEm:now-10000},
 b={...a,latitude:-8.0002,heading:10,expiresAt:now+24000,observadoEm:now-6000,velocidade:8,precisao:5};
 const mid=visual.interpolarRadar(a,a,b,450);
 assert.ok(mid.heading<2||mid.heading>358);assert.equal(visual.interpolarRadar(a,a,b,1000),b);
 assert.equal(visual.atualizarFixRadar(b,{...b,eta:null}).eta,null);
 assert.equal(visual.atualizarFixRadar(b,{...b,expiresAt:now-1}),null);
});
test('permissões recusadas não registram GPS; Android reutiliza FCM e motorista pede precisão alta',async()=>{
 const calls=[],platform={OS:'android'},loc={Accuracy:{High:4,Balanced:3},getForegroundPermissionsAsync:async()=>({status:'denied',canAskAgain:true})};
 const native={getPermissionsAsync:async()=>({status:'denied',canAskAgain:false}),requestPermissionsAsync:async()=>({status:'denied'})};
 let denied=true;
 const permissions=load('src/services/permissoesHome.ts',{'expo-notifications':native,'expo-location':loc,'react-native':{Platform:platform},
 './push':{ativarPushAndroid:async(id,active)=>{if(denied)throw Error('recusado');calls.push([id,active()]);}},'./location':{getCurrentCoordinates:async o=>{calls.push(o.accuracy);return {latitude:0,longitude:0};}}});
 const state=await permissions.verificarPermissoesHome();assert.equal(state.notificacoes,false);assert.equal(state.gps,false);
 await assert.rejects(permissions.permitirNotificacoesHome('25',()=>true),/recusado/);
 denied=false;assert.equal(await permissions.permitirNotificacoesHome('25',()=>true),true);
 assert.deepEqual(calls[0],['25',true]);
 const signal=new AbortController();await permissions.permitirGpsHome(true,signal.signal);await permissions.permitirGpsHome(false,signal.signal);
 signal.abort();assert.equal(await permissions.permitirGpsHome(true,signal.signal),null);assert.equal(calls[1],4);assert.equal(calls[2],3);
 platform.OS='ios';assert.equal(await permissions.permitirNotificacoesHome('25',()=>true),false);
});
const planner=load('src/services/planejamentoLembretes.ts');
const config={ida:'08:00',volta:'17:00',viagem:'60',margem:'10',antecedencia:'15',dias:[0,1,2,3,4,5,6]};
test('lembretes usam H - T - margem e presença cancela só o sentido concluído',()=>{
 const now=new Date(2030,0,2,6,0),p=planner.planejarLembretes('25',7,'motorista',config,[],now,1);
 assert.equal(p.length,2);assert.equal(new Date(p[0].at).getHours(),6);assert.equal(new Date(p[0].at).getMinutes(),50);
 const passenger=planner.planejarLembretes('25',7,'passageiro',config,planner.sentidosConfirmados('IDA'),now,1);
 assert.equal(passenger.length,1);assert.equal(passenger[0].sentido,'VOLTA');assert.equal(new Date(passenger[0].at).getMinutes(),45);
 assert.equal(planner.planejarLembretes('25',7,'passageiro',config,planner.sentidosConfirmados('NAO_VOU'),now,1).length,0);
 assert.equal(planner.planejarLembretes('25',7,'passageiro',planner.configVazia(),[],now,1).length,0);
 assert.notEqual(p[0].id,p[1].id);assert.notEqual(p[0].id,planner.idLembrete('26',7,p[0].data,'IDA','motorista'));
});
test('reconciliação nativa é idempotente, cancela presença e partida e não mistura contas',async()=>{
 const scheduled=new Map(),storage=new Map(),cancelled=[];let created=0,granted=true;
 const native={getPermissionsAsync:async()=>({status:granted?'granted':'denied'}),
 getAllScheduledNotificationsAsync:async()=>[...scheduled.values()],scheduleNotificationAsync:async req=>{created++;scheduled.set(req.identifier,req);return req.identifier;},
 cancelScheduledNotificationAsync:async id=>{cancelled.push(id);scheduled.delete(id);},
 SchedulableTriggerInputTypes:{DATE:'date'},AndroidImportance:{DEFAULT:3},AndroidNotificationVisibility:{PRIVATE:0},
 setNotificationChannelAsync:async()=>{}};
 const m=load('src/services/lembretesLocais.ts',{'expo-notifications':native,'react-native':{Platform:{OS:'android'}},
 './planejamentoLembretes':planner,'@react-native-async-storage/async-storage':{__esModule:true,default:{setItem:async(k,v)=>storage.set(k,v),getItem:async k=>storage.get(k)||null}}});
 const date=new Date(),data=planner.dataLocal(date),id=planner.idLembrete('25',7,data,'IDA','passageiro');
 const plan=[{id,at:Date.now()+3600000,sentido:'IDA',data,title:'Teste',body:'Confirme'}];
 await m.sincronizarLembretes('25',7,plan,()=>true);await m.sincronizarLembretes('25',7,plan,()=>true);
 assert.equal(created,1);assert.equal(scheduled.size,1);
 assert.equal(Array.from(await m.consultarLembretesAgendados('25',7)).join(','),id);
 assert.equal((await m.consultarLembretesAgendados('26',7)).length,0);
 await m.cancelarLembretesHoje('25',7,'passageiro',['IDA'],date);assert.equal(scheduled.size,0);
 await m.registrarPartidaLembrete('25',7,'VOLTA',date);assert.equal(Array.from(await m.partidasRegistradasHoje('25',7,date)).join(','),'VOLTA');
 await m.sincronizarLembretes('25',7,plan,()=>true);await m.limparLembretesDeOutrasContas('26');assert.equal(scheduled.size,0);
 await m.sincronizarLembretes('25',7,plan,()=>true);granted=false;assert.equal((await m.consultarLembretesAgendados('25',7)).length,0);await m.sincronizarLembretes('25',7,plan,()=>true);assert.equal(scheduled.size,0);
});
