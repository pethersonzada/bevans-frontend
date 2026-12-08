const {test}=require('node:test'),assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');
function harness({granted=true,post,estado='ATUALIZADA'}={}){
    let agora=100000,tarefa,started=false,options,stops=0,bgPedidos=0;
    const storage=new Map(),envios=[];
    const auth={currentUser:{uid:'motorista-a'},authStateReady:async()=>{}};
    let authSession=null;
    const getApiSession=()=>{if(!auth.currentUser)return null;if(authSession?.owner!==auth.currentUser)authSession={owner:auth.currentUser};return authSession;};
    const isApiSessionActive=s=>!!s&&getApiSession()===s;
    const app={currentState:'active'};
    class ApiError extends Error{constructor(status,kind='http'){super('falha');this.status=status;this.kind=kind;}}
    const amostras=load('src/services/amostrasSegundoPlano.ts');
    const mod=load('src/services/gpsSegundoPlano.ts',{
        '@react-native-async-storage/async-storage':{__esModule:true,default:{getItem:async k=>storage.get(k)??null,setItem:async(k,v)=>storage.set(k,v),removeItem:async k=>storage.delete(k)}},
        'expo-location':{
            Accuracy:{High:4},getForegroundPermissionsAsync:async()=>({granted:true,android:{accuracy:'fine'}}),
            getBackgroundPermissionsAsync:async()=>({granted,canAskAgain:true}),requestBackgroundPermissionsAsync:async()=>{bgPedidos++;return {granted};},
            hasServicesEnabledAsync:async()=>true,hasStartedLocationUpdatesAsync:async()=>started,
            startLocationUpdatesAsync:async(name,o)=>{assert.equal(name,mod.TAREFA_GPS);started=true;options=o;},
            stopLocationUpdatesAsync:async()=>{started=false;stops++;},
        },
        'expo-task-manager':{isAvailableAsync:async()=>true,defineTask:(name,fn)=>{tarefa=fn;}},
        'react-native':{Platform:{OS:'android'},AppState:app},'../config/firebase':{auth},'../config/api':{ApiError,getApiSession,isApiSessionActive},
        './amostrasSegundoPlano':amostras,
        './motorNavegacao':load('src/services/motorNavegacao.ts',{'./geometriaNavegacao':load('src/services/geometriaNavegacao.ts')}),
        './rastreamento':{consultarGps:async()=>({estado}),publicarGps:async(tipo,id,dados,signal)=>{envios.push({tipo,id,dados,signal});if(post)await post(signal);}},
    },{Date:class extends Date{static now(){return agora;}}});
    const sample=(timestamp=agora,accuracy=5)=>({timestamp,coords:{latitude:-8,longitude:-35,accuracy,speed:0}});
    return {mod,amostras,app,auth,storage,envios,ApiError,sample,advance:ms=>{agora+=ms;},event:(...locations)=>tarefa({data:{locations}}),setEstado:x=>{estado=x;},started:()=>started,options:()=>options,stops:()=>stops,bgPedidos:()=>bgPedidos};
}
test('foreground service publica com tela bloqueada, descarta amostras antigas e limita envios',async()=>{
    const h=harness();assert.equal(await h.mod.iniciarGpsSegundoPlano('VIAGEM','42'),true);
    assert.equal(h.options().foregroundService.notificationTitle,'BeVans: viagem em andamento');
    h.app.currentState='background';h.advance(6000);
    await h.event(h.sample(1),h.sample());
    assert.equal(h.envios.length,1);assert.equal(h.envios[0].id,'42');assert.equal(h.envios[0].tipo,'VIAGEM');
    await h.event(h.sample());assert.equal(h.envios.length,1);
    h.advance(6000);await h.event(h.sample(undefined,80));assert.equal(h.envios.length,1);
    await h.event(h.sample());assert.equal(h.envios.length,2);
    await h.mod.pararGpsSegundoPlano('VIAGEM','42');assert.equal(h.started(),false);assert.equal(h.storage.size,0);
    h.advance(6000);await h.event(h.sample());assert.equal(h.envios.length,2);
});
test('permissão em segundo plano recusada não registra task nem armazena execução',async()=>{
    const h=harness({granted:false});
    await assert.rejects(h.mod.iniciarGpsSegundoPlano('VIAGEM','42'),/Permita localização/);
    assert.equal(h.bgPedidos(),1);assert.equal(h.started(),false);assert.equal(h.storage.size,0);
});
test('logout cancela requisição em curso e invalida contexto antes de novas amostras',async()=>{
    let release;
    const h=harness({post:signal=>new Promise(resolve=>{release=resolve;signal.addEventListener('abort',resolve,{once:true});})});
    await h.mod.iniciarGpsSegundoPlano('EXCURSAO','5');h.advance(6000);
    const p=h.event(h.sample());await new Promise(setImmediate);
    assert.equal(h.envios.length,1);await h.mod.pararGpsSegundoPlano();
    assert.equal(h.envios[0].signal.aborted,true);release?.();await p;
    assert.equal(h.storage.size,0);assert.equal(h.started(),false);
    h.auth.currentUser={uid:'motorista-b'};h.advance(6000);await h.event(h.sample());assert.equal(h.envios.length,1);
});
test('encerramento de outra execução não desliga o serviço da viagem atual',async()=>{
    const h=harness();await h.mod.iniciarGpsSegundoPlano('VIAGEM','42');
    await h.mod.pararGpsSegundoPlano('EXCURSAO','42');assert.equal(h.started(),true);
    await h.mod.pararGpsSegundoPlano('VIAGEM','43');assert.equal(h.started(),true);
    h.auth.currentUser={uid:'motorista-b'};h.advance(6000);await h.event(h.sample());assert.equal(h.envios.length,0);
    assert.equal(h.started(),false);
});
test('409 por ordem de amostra não encerra a task, mas viagem oficialmente encerrada encerra',async()=>{
    let h;
    h=harness({post:async()=>{throw new h.ApiError(409);}});
    await h.mod.iniciarGpsSegundoPlano('VIAGEM','42');h.advance(6000);await h.event(h.sample());
    assert.equal(h.started(),true);h.setEstado('FINALIZADA');h.advance(6000);await h.event(h.sample());
    assert.equal(h.started(),false);assert.equal(h.storage.size,0);
});

test('404 na publicação encerra GPS, limpa somente a execução e mantém Firebase',async()=>{
    let h;h=harness({post:async()=>{throw new h.ApiError(404);}});
    const owner=h.auth.currentUser;await h.mod.iniciarGpsSegundoPlano('VIAGEM','42');
    h.advance(6000);await h.event(h.sample());assert.equal(h.started(),false);assert.equal(h.storage.size,0);
    h.advance(6000);await h.event(h.sample());assert.equal(h.envios.length,1);assert.equal(h.auth.currentUser,owner);
});

test('a mesma tarefa entrega GPS atual ao motor montado sem multiplicar publicação HTTP',async()=>{
 const h=harness(),recebidas=[];const off=h.amostras.assinarAmostrasSegundoPlano(a=>recebidas.push(a));
 await h.mod.iniciarGpsSegundoPlano('VIAGEM','42');assert.equal(h.options().timeInterval,2000);
 h.app.currentState='background';h.advance(2000);await h.event(h.sample());
 h.advance(2000);await h.event(h.sample());h.advance(2000);await h.event(h.sample());
 assert.equal(recebidas.length,3);assert.equal(h.envios.length,1);
 assert.ok(recebidas.every(a=>a.id==='42'&&a.uid==='motorista-a'));
 off();h.advance(2000);await h.event(h.sample());assert.equal(recebidas.length,3);
 await h.mod.pararGpsSegundoPlano();
});
