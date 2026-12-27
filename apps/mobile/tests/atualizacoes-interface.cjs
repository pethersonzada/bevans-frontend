const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const source=fs.readFileSync('src/app/atualizacoes.tsx','utf8');
function render(state,offline=false,overrides={}){
 const action=()=>Promise.resolve();
 const updates={subscribe:()=>()=>{},snapshot:()=>state,check:action,download:action,cancel(){},confirm:action,install:action,permission:action,discard:action,cancelInstallation:action,prefer:action,auto:action,...overrides};
 const colors={text:'#111',textLight:'#555',primary:'#123',subtle:'#eee',danger:'#d00',border:'#ddd'};
 const mocks={react:{useState:v=>[v,()=>{}],useSyncExternalStore:(_s,get)=>get()},'react/jsx-runtime':{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})},'react-native':{ActivityIndicator:'Activity',Pressable:'Pressable',Switch:'Switch',Text:'Text',View:'View'},'@expo/vector-icons':{Ionicons:'Icon'},'expo-router':{useRouter:()=>({back(){}})},'@react-native-community/netinfo':{useNetInfo:()=>({isConnected:!offline,isInternetReachable:!offline})},'../components/ui/Primitives':{Screen:'Screen',ActionButton:'ActionButton',Section:'Section'},'../contexts/AppAlertContext':{useAppAlert:()=>({alert(){}})},'../hooks/useThemeRevision':{useThemeRevision:()=>0},'../services/atualizacoes':{atualizacoes:updates},'../styles/theme':{theme:{colors}}};
 const exports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:name=>{assert.ok(name in mocks,name);return mocks[name];},Date,Number,JSON});
 return exports.default();
}
const nodes=t=>!t||typeof t!=='object'?[]:[t,...[t.props?.children].flat(Infinity).flatMap(nodes)];
const base={phase:'idle',operation:null,progress:0,decision:null,manifest:null,installed:null,installation:null,lastCheck:null,channel:'experimental',wifiAuto:false,message:''};
test('exibe uma ação principal adequada para cada estado e informa a pausa',()=>{
 for(const [state,label] of [[{phase:'checking'},'Verificar atualizações'],[{phase:'paused'},'Retomar download'],[{phase:'downloading'},'Pausar download'],[{phase:'ready',installation:{sessionId:-1,permission:false}},'Permitir instalação'],[{phase:'ready',installation:{sessionId:-1,permission:true}},'Instalar atualização'],[{installation:{sessionId:7,canConfirm:true}},'Confirmar instalação']]){
  const tree=render({...base,...state});const actions=nodes(tree).filter(n=>n.type==='ActionButton'&&n.props.variant==='primary');assert.equal(actions.length,1);assert.equal(actions[0].props.title,label);
 }
});
test('download mostra bytes reais e bloqueio de rede desabilita instalação',()=>{
 const manifest={versionName:'1.0.1',notes:'Novidades'},decision={state:'available',artifact:{bytes:104857600}};
 let tree=render({...base,phase:'downloading',progress:.25,manifest,decision});assert.match(JSON.stringify(tree),/25 MiB de 100 MiB/);
 tree=render({...base,phase:'ready',manifest,decision,installation:{sessionId:-1,permission:true}},true);const action=nodes(tree).find(n=>n.type==='ActionButton'&&n.props.variant==='primary');assert.equal(action.props.disabled,true);assert.match(JSON.stringify(tree),/Sem conexão/);
});
test('não declara incompatibilidade ou downgrade como atualização concluída',()=>{
 for(const decision of [{state:'incompatible',reason:'Arquitetura não suportada.'},{state:'downgrade'}]){const text=JSON.stringify(render({...base,lastCheck:1,decision}));assert.doesNotMatch(text,/Seu BeVans está atualizado/);}
});

test('um toque baixa e solicita instalação somente após APK verificado',async()=>{
 const events=[];let current={...base,phase:'idle'};
 const manifest={versionName:'1.0.4',notes:'Melhorias'};const decision={state:'available',artifact:{bytes:100}};
 current={...base,manifest,decision};const updates={snapshot:()=>current,download:async()=>{events.push('download');if(current.phase!=='error')current={...current,phase:'ready'};},install:async()=>{events.push('install');}};
 let tree=render({...base,manifest,decision},false,updates);let action=nodes(tree).find(n=>n.type==='ActionButton'&&n.props.variant==='primary');
 assert.equal(action.props.title,'Baixar e instalar');action.props.onPress();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(events,['download','install']);
 events.length=0;current={...base,phase:'error'};action.props.onPress();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(events,['download']);
});
