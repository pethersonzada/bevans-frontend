const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const compiled=ts.transpileModule(fs.readFileSync('src/app/coleta-privada.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const nodes=t=>!t||typeof t!=='object'?[]:[t,...[t.props?.children].flat(Infinity).flatMap(nodes)];
const by=(tree,label)=>nodes(tree).find(n=>n.props?.accessibilityLabel===label||n.props?.title===label||n.props?.label===label);
const plain=x=>JSON.parse(JSON.stringify(x));
function harness(overrides={}){
    const slots=[],alerts=[],writes=[],paths=[];let cursor=0,reloads=0;
    const react={useState:initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v];},useRef:initial=>{const i=cursor++;return slots[i]??(slots[i]={current:initial});},useCallback:fn=>fn};
    const mocks={
        react,'react/jsx-runtime':{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})},
        'react-native':{ActivityIndicator:'Spinner',BackHandler:{addEventListener:()=>({remove(){}})},Pressable:'Pressable',ScrollView:'Scroll',StyleSheet:{create:x=>x,hairlineWidth:1},Text:'Text',TextInput:'Input',View:'View'},
        'expo-router':{useRouter:()=>({push:p=>paths.push(p),back:()=>paths.push('back')}),useLocalSearchParams:()=>({turmaId:'7'}),useFocusEffect:()=>{}},
        'react-native-safe-area-context':{SafeAreaView:'SafeArea'},'@expo/vector-icons':{Ionicons:'Icon'},
        '../components/AsyncState':{AsyncState:'Async'},'../components/AppModal':{AppModal:'Modal'},
        '../components/EnderecoMapaPicker':{default:'Picker',__esModule:true},'../components/MapaPreviaPublica':{default:'Preview',__esModule:true},
        '../contexts/AuthContext':{useAuth:()=>({user:{id:1,tipo:'MOTORISTA'}})},
        '../contexts/AppAlertContext':{useAppAlert:()=>({alert:(...a)=>alerts.push(a)})},
        '../hooks/useRemoteResource':{useRemoteResource:()=>({data:null,error:'',reload(){}})},
        '../hooks/useThemeRevision':{useThemeRevision:()=>{}},
        '../services/coletaPrivada':{salvarColetaPrivada:async(...a)=>writes.push(a),escolherParadaPrivada:async(...a)=>writes.push(a)},
        '../services/viagens':{},'../config/api':{errorMessage:e=>e.message},
        '../styles/theme':{theme:{colors:{primary:'#14253A',surface:'#fff',danger:'#f00',success:'#090'}}},'../styles/themedStyles':{themedStyles:fn=>fn()},
        ...overrides
    };
    const exports={};
    vm.runInNewContext(compiled,{exports,require:name=>{assert.ok(name in mocks,name);return mocks[name];}});
    const guard={current:{dirty:false,busy:false}};
    const data={turmaId:7,sentido:'IDA',modo:'PORTA_A_PORTA',versao:1,paradas:[],escolhidaId:null,sugestao:null,viagemId:null};
    const defaults={data,motorista:true,guard,bloqueado:false,ativa:false,estadoConhecido:true,erroConsulta:'',enderecos:[],erroEnderecos:'',recarregarEnderecos(){},enderecoConsulta:'',onEndereco(){},recarregar(){},reload(){reloads++;}};
    return {alerts,writes,paths,guard,data,reloads:()=>reloads,render:(props={})=>{cursor=0;return exports.ColetaEditor({...defaults,...props});},screen:()=>{cursor=0;return exports.default();}};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('porta a porta não renderiza mapa vazio nem editor permanente; salva apenas após revisão',async()=>{
    const h=harness();let t=h.render();
    assert.equal(nodes(t).some(n=>n.type==='Preview'||n.type==='Picker'),false);
    assert.equal(by(t,'Salvar configuração').props.disabled,true);
    by(t,'Paradas definidas').props.onPress();
    t=h.render();assert.equal(h.guard.current.dirty,true);assert.equal(by(t,'Salvar configuração').props.disabled,true);
    const add=nodes(t).find(n=>n.type==='Pressable'&&nodes(n).some(x=>x.type==='Text'&&x.props.children==='Adicionar parada'));
    add.props.onPress();
    t=h.render();assert.equal(nodes(t).filter(n=>n.type==='Picker').length,1);
    nodes(t).find(n=>n.type==='Picker').props.onChange({nome:'Praça',latitude:-8.23,longitude:-35.75});
    t=h.render();by(t,'Aplicar parada').props.onPress();
    t=h.render();assert.equal(nodes(t).some(n=>n.type==='Picker'),false);
    assert.equal(nodes(t).find(n=>n.type==='Preview').props.pontos[0].nome,'Praça');
    assert.equal(by(t,'Salvar configuração').props.disabled,false);
    by(t,'Salvar configuração').props.onPress();assert.equal(h.writes.length,0);
    h.alerts.at(-1)[2].find(x=>x.text==='Salvar').onPress();await flush();
    assert.equal(h.writes.length,1);
    assert.deepEqual(plain(h.writes[0]),['7','IDA',1,'PARADAS_DEFINIDAS',[{nome:'Praça',latitude:-8.23,longitude:-35.75,id:null,horario:null}]]);
    assert.equal(h.reloads(),1);
});

test('editar parada preserva identidade, horário e coordenadas até confirmação explícita',()=>{
    const h=harness();const p={id:11,nome:'Antiga',latitude:-8.2,longitude:-35.7,horario:'18:00:00'};
    const props={data:{...h.data,modo:'PARADAS_DEFINIDAS',paradas:[p]}};
    let t=h.render(props);by(t,'Editar Antiga').props.onPress();
    t=h.render(props);assert.equal(nodes(t).some(n=>n.type==='Picker'),false);
    by(t,'Nome da parada').props.onChangeText('Nova');
    t=h.render(props);by(t,'Aplicar parada').props.onPress();
    t=h.render(props);
    assert.deepEqual(plain(nodes(t).find(n=>n.type==='Preview').props.pontos),[{...p,nome:'Nova',paradaId:11,tipo:'COLETA'}]);
    assert.equal(h.writes.length,0);
});
test('viagem ativa e versão concorrente bloqueiam edição e salvamento',()=>{
    const h=harness();let t=h.render({bloqueado:true,ativa:true});
    assert.equal(by(t,'Paradas definidas').props.disabled,true);
    assert.equal(by(t,'Salvar configuração').props.disabled,true);
    t=h.render();by(t,'Paradas definidas').props.onPress();
    t=h.render({data:{...h.data,versao:2}});
    assert.equal(by(t,'Porta a porta').props.disabled,true);
    assert.equal(by(t,'Salvar configuração').props.disabled,true);
    assert.equal(h.guard.current.dirty,true);
});
test('passageiro pode selecionar parada sem receber controles de edição',async()=>{
    const h=harness();const props={motorista:false,data:{...h.data,modo:'PARADAS_DEFINIDAS',paradas:[{id:12,nome:'Praça',latitude:-8.2,longitude:-35.7,horario:null}]}};
    let t=h.render(props);
    assert.equal(by(t,'Salvar configuração'),undefined);
    assert.equal(by(t,'Remover Praça'),undefined);
    by(t,'Praça').props.onPress();await flush();
    assert.deepEqual(plain(h.writes),[['7','IDA',1,12]]);
});
test('abas independentes pedem confirmação antes de descartar rascunho',()=>{
    const data={turmaId:7,sentido:'IDA',modo:'PORTA_A_PORTA',versao:1,paradas:[],viagemId:null};
    const h=harness({'../hooks/useRemoteResource':{useRemoteResource:key=>({data:key&&key.startsWith('estado-coleta:')?{status:'INATIVA'}:key?data:null,error:'',reload(){}})}});
    let t=h.screen();assert.equal(by(t,'Ida').props.accessibilityState.selected,true);
    const child=nodes(t).find(n=>typeof n.type==='function'&&n.type.name==='ColetaEditor');
    child.props.guard.current.dirty=true;
    by(t,'Volta').props.onPress();assert.equal(h.alerts.length,1);
    assert.equal(by(h.screen(),'Ida').props.accessibilityState.selected,true);
    h.alerts[0][2].find(x=>x.text==='Descartar').onPress();
    assert.equal(by(h.screen(),'Volta').props.accessibilityState.selected,true);
});
