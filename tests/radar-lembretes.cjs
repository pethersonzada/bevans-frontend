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

test('validação normaliza horários e minutos do teclado e mantém regras explícitas',()=>{
 const c={...config,ida:' 17:00\u200e',volta:'２２：００',viagem:' 60 ',margem:'10\u200b',dias:[5,1,2,3,4,1]};
 const n=planner.normalizarConfig(c,'motorista');
 assert.equal(n.ida,'17:00');assert.equal(n.volta,'22:00');
 assert.equal(n.viagem,'60');assert.equal(n.margem,'10');assert.deepEqual(Array.from(n.dias),[1,2,3,4,5]);
 assert.equal(planner.validarConfig({...config,ida:'17:00',volta:'22:00',dias:[1,2,3,4,5]},'motorista'),true);
 for(const invalid of [{ida:'24:00'},{volta:'22:60'},{viagem:'0'},{margem:'-1'},{margem:'721'},{dias:[]},{dias:[7]},{ida:'',volta:''}]){
  assert.equal(planner.normalizarConfig({...c,...invalid},'motorista'),null);
 }
 assert.equal(planner.normalizarConfig({...c,margem:'0'},'motorista').margem,'0');
 assert.equal(planner.normalizarConfig(null,'motorista'),null);
 assert.equal(planner.formatarHorario(new Date(2030,0,2,7,5)),'07:05');
 const date=planner.dataSeletorHorario('22:00',new Date(2030,0,2,8,17));
 assert.equal(date.getHours(),22);assert.equal(date.getMinutes(),0);
 assert.equal(planner.previaLembrete(n,'motorista','IDA').horario,'15:50');
 assert.equal(planner.previaLembrete(n,'motorista','VOLTA').horario,'20:50');
 const overnight=planner.previaLembrete({...n,ida:'00:30'},'motorista','IDA');
 assert.equal(overnight.horario,'23:20');assert.equal(overnight.diasAntes,1);
 const p=planner.planejarLembretes('25',7,'motorista',n,[],new Date(2030,0,2,6),1);
 assert.equal(p.length,2);assert.equal(planner.formatarHorario(new Date(p[0].at)),'15:50');assert.equal(planner.formatarHorario(new Date(p[1].at)),'20:50');
});
test('card Android seleciona horas, exibe prévia, salva e confirma notificações realmente agendadas',async()=>{
 const {harness,nodes}=require('./helpers/excursoes.cjs');
 const storage=new Map(),scheduled=new Map();
 const store={getItem:async k=>storage.get(k)??null,setItem:async(k,v)=>storage.set(k,v),removeItem:async k=>storage.delete(k)};
 let granted=true,failCancel=false;
 const native={getPermissionsAsync:async()=>({status:granted?'granted':'denied'}),getAllScheduledNotificationsAsync:async()=>[...scheduled.values()],
 scheduleNotificationAsync:async req=>{scheduled.set(req.identifier,req);return req.identifier;},cancelScheduledNotificationAsync:async id=>{if(failCancel)throw Error('cancelamento indisponível');scheduled.delete(id);},
 SchedulableTriggerInputTypes:{DATE:'date'},AndroidImportance:{DEFAULT:3},AndroidNotificationVisibility:{PRIVATE:0},setNotificationChannelAsync:async()=>{}};
 const platform={OS:'android'};
 const local=load('src/services/lembretesLocais.ts',{'expo-notifications':native,'react-native':{Platform:platform},
 './planejamentoLembretes':planner,'@react-native-async-storage/async-storage':{__esModule:true,default:store}});
 const rn={Text:'Text',TextInput:'Input',View:'View',Pressable:'Button',ActivityIndicator:'Spinner',Platform:platform,
 StyleSheet:{create:x=>x},AppState:{addEventListener:()=>({remove(){}})}};
 const h=harness('src/components/LembretesHome.tsx',{extras:{'react-native':rn,
 '@react-native-async-storage/async-storage':{__esModule:true,default:store},
 '../services/lembretesLocais':local,'../services/planejamentoLembretes':planner}});
 const props={owner:'25',turma:7,turno:'Noite',perfil:'motorista',concluidos:[],ready:true,permissionRevision:0};
 const render=()=>h.render('LembretesHome',props);
 const words=t=>nodes(t).filter(n=>n.type==='Text').map(n=>[n.props.children].flat(Infinity).join(''));
 const button=(t,label)=>nodes(t).find(n=>n.type==='Button'&&(n.props.accessibilityLabel===label||words(n).includes(label)));
 const settle=()=>new Promise(r=>setImmediate(r));
 try{
  render();await settle();let t=render();button(t,'Configurar lembretes').props.onPress();t=render();
  button(t,'Horário do turno de ida').props.onPress();t=render();
  let picker=nodes(t).find(n=>n.type==='NativeDatePicker');
  assert.equal(picker.props.mode,'time');assert.equal(picker.props.is24Hour,true);assert.equal(picker.props.display,'clock');
  picker.props.onChange({type:'set'},new Date(2030,0,2,17));t=render();
  button(t,'Horário do turno de volta').props.onPress();t=render();
  picker=nodes(t).find(n=>n.type==='NativeDatePicker');picker.props.onChange({type:'dismissed'});t=render();
  assert.equal(button(t,'Horário do turno de volta').props.accessibilityValue.text,'Não selecionado');
  button(t,'Horário do turno de volta').props.onPress();t=render();
  nodes(t).find(n=>n.type==='NativeDatePicker').props.onChange({type:'set'},new Date(2030,0,2,22));t=render();
  nodes(t).find(n=>n.props.accessibilityLabel==='Duração estimada da viagem (min)').props.onChangeText('60');
  nodes(t).find(n=>n.props.accessibilityLabel==='Margem de segurança (min)').props.onChangeText('10');t=render();
  assert.ok(words(t).includes('Saída/Ida: 15:50'));assert.ok(words(t).includes('Volta: 20:50'));
  for(const day of ['Seg','Ter','Qua','Qui','Sex']){button(t,day).props.onPress();t=render();}
  button(t,'Salvar lembretes').props.onPress();await settle();render();await settle();t=render();
  const saved=JSON.parse(storage.get('@bevans:lembretes:config:25:7:motorista'));
  assert.equal(saved.ida,'17:00');assert.equal(saved.volta,'22:00');assert.deepEqual(saved.dias,[1,2,3,4,5]);
  assert.ok(scheduled.size>0);assert.ok(words(t).includes('Ativos'));assert.ok(!words(t).some(x=>x.includes('Informe')));
  for(const req of scheduled.values())assert.ok(['15:50','20:50'].includes(planner.formatarHorario(req.trigger.date)));
  granted=false;props.permissionRevision++;render();await settle();t=render();assert.equal(scheduled.size,0);assert.ok(!words(t).includes('Ativos'));
  button(t,'Editar horários e dias').props.onPress();t=render();
  button(t,'Horário do turno de ida').props.onPress();t=render();
  nodes(t).find(n=>n.type==='NativeDatePicker').props.onError(new Error('seletor indisponível'));t=render();
  const manual=nodes(t).find(n=>n.type==='Input'&&n.props.accessibilityLabel==='Horário do turno de ida');
  assert.equal(manual.props.value,'17:00');manual.props.onChangeText(' 18:00 ');t=render();
  assert.ok(words(t).includes('Saída/Ida: 16:50'));button(t,'Salvar lembretes').props.onPress();await settle();render();await settle();t=render();
  assert.equal(JSON.parse(storage.get('@bevans:lembretes:config:25:7:motorista')).ida,'18:00');
  assert.ok(!words(t).includes('Ativos'));
  granted=true;props.permissionRevision++;render();await settle();t=render();
  assert.ok(scheduled.size>0);
  failCancel=true;button(t,'Desativar lembretes').props.onPress();await settle();render();await settle();t=render();
  assert.equal(JSON.parse(storage.get('@bevans:lembretes:config:25:7:motorista')).ida,'18:00');
  assert.ok(words(t).some(x=>x.includes('Não foi possível desativar')));assert.ok(scheduled.size>0);
  failCancel=false;button(t,'Desativar lembretes').props.onPress();await settle();render();await settle();t=render();
  assert.equal(storage.has('@bevans:lembretes:config:25:7:motorista'),false);assert.equal(scheduled.size,0);assert.ok(words(t).includes('Desativados'));
 }finally{h.unmount();}
});
