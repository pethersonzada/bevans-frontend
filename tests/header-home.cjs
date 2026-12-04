const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(file,mocks){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,Date,process:{env:{}},requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{},require:n=>{if(n.endsWith('/useThemeRevision'))return {useThemeRevision:()=> 'light'};if(n.endsWith('/themedStyles'))return {themedStyles:factory=>factory()};if(n.endsWith('/PreferenciaAparencia'))return {PreferenciaAparencia:'Appearance'};if(n.endsWith('/ThemeContext'))return {ThemeProvider:'ThemeProvider'};return mocks[n];}});return exports;}
const jsx=(type,props)=>({type,props});
test('cabeçalho compartilhado reserva o sino e permite nome longo com Safe Area lateral',()=>{
 const theme=load('src/styles/theme.ts',{}).theme;
 const m=load('src/components/HeaderHome.tsx',{'react':{useState:f=>[f(),()=>{}]},'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{View:'View',Text:'Text',StyleSheet:{create:x=>x}},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:24,left:12,right:18})},'../hooks/useFocusedPolling':{useFocusedPolling(){}},'./AtalhoNotificacoes':{AtalhoNotificacoes:'Bell'},'../styles/theme':{theme}});
 const nome='Nome de passageiro muito longo para validar a quebra de linha';const tree=m.HeaderHome({nome});
 assert.equal(tree.props.style[1].paddingHorizontal,20);
 const row=tree.props.children;assert.equal(row.props.style[0].alignSelf,'center');assert.equal(row.props.style[1].maxWidth,theme.layout.contentMaxWidth-40);
 const group=row.props.children[0];assert.equal(group.props.style.flex,1);assert.equal(group.props.style.minWidth,0);
 const text=group.props.children[1];assert.equal(text.props.numberOfLines,undefined);assert.equal(text.props.children[1],nome);assert.equal(text.props.allowFontScaling,undefined);assert.equal(row.props.children[1].type,'Bell');
});
test('motorista delega a identidade e o nome completo ao mesmo cabeçalho',()=>{
 const m=load('src/components/motorista/HeaderMotorista.tsx',{'react/jsx-runtime':{jsx},'../HeaderHome':{HeaderHome:'SharedHeader'}});const tree=m.HeaderMotorista({nomeMotorista:'Nome Completo'});assert.equal(tree.type,'SharedHeader');assert.equal(tree.props.nome,'Nome Completo');
});

test('home passageiro usa cabeçalho de ponta a ponta e o mesmo padrão de espaçamento do motorista',()=>{
 const p=fs.readFileSync('src/app/home-passageiro.tsx','utf8');
 assert.match(p,/<View style=\{styles.container\}>\s*<StatusBar/);
 assert.match(p,/<HeaderHome nome=\{user.nome\}/);
 assert.match(p,/container: \{ flex: 1, backgroundColor: theme.colors.background \}/);
 assert.doesNotMatch(p,/<CardTurmaPassageiro/);
});
test('seleção de turma do passageiro abre lista pesquisável em vez de carrossel',()=>{
 const p=fs.readFileSync('src/components/cards/CardsTurmasPassageiro.tsx','utf8');
 assert.match(p,/TURMA ATUAL/);assert.match(p,/Trocar turma/);assert.match(p,/<AppModal/);
 assert.match(p,/filterTurmas\(turmas,pesquisa\)/);assert.doesNotMatch(p,/<ScrollView horizontal/);
});
test('radar prioriza a van e mantém comando de recenter após interação manual',()=>{
 const p=fs.readFileSync('src/components/passageiro/MapaRadarPassageiro.tsx','utf8');
 assert.match(p,/lngLat\(posicaoVan \?\? centroMapa\)/);
 assert.match(p,/e.gestures.isGestureActive/);
 assert.match(p,/Centralizar e acompanhar a van/);
 assert.match(p,/Última posição conhecida/);
});

test('radar compacto bloqueia gestos, oferece zoom por botões e libera gestos na tela cheia',()=>{
 const theme=load('src/styles/theme.ts',{}).theme;
 const slots=[];let cursor=0,commands=[],focused=true;
 const react={memo:fn=>fn,useState:init=>{const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}]},useRef:init=>{const i=cursor++;return slots[i]??(slots[i]={current:init});},useEffect(){}};
 const mock={setAccessToken(){},MapView:'Map',Camera:'Camera',PointAnnotation:'Marker',StyleURL:{Light:'light',Dark:'dark'}};
 const m=load('src/components/passageiro/MapaRadarPassageiro.tsx',{'react':react,'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{Modal:'Modal',Pressable:'Button',View:'View',Text:'Text',StyleSheet:{create:x=>x,hairlineWidth:1}},'react-native-safe-area-context':{SafeAreaView:'Safe'},'expo-router/react-navigation':{useIsFocused:()=>focused},'@expo/vector-icons':{Ionicons:'Icon'},'@rnmapbox/maps':{__esModule:true,default:mock},'../../styles/theme':{theme},'../../services/radarVisual':{interpolarRadar:(_a,_b,n)=>n},'../../services/geometriaNavegacao':{distanciaMetros:()=>0}});
 const pos={latitude:-8,longitude:-35,expiresAt:Date.now()+30000};
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
 const render=()=>{cursor=0;const tree=m.MapaRadarPassageiro({centroMapa:pos,posicaoVan:pos,minhaLocalizacao:null,atual:true});nodes(tree).find(n=>n.type==='Camera').props.ref.current={setCamera:x=>commands.push(x)};return tree;};
 const button=(tree,label)=>nodes(tree).find(n=>n.props?.accessibilityLabel===label);
 const map=tree=>nodes(tree).find(n=>n.type==='Map');
 let tree=render();
 assert.equal(map(tree).props.scrollEnabled,false);assert.equal(map(tree).props.zoomEnabled,false);
 button(tree,'Aumentar zoom').props.onPress();button(tree,'Aumentar zoom').props.onPress();
 assert.equal(commands.at(-1).zoomLevel,17);assert.equal(commands.at(-1).centerCoordinate,undefined);
 tree=render();button(tree,'Diminuir zoom').props.onPress();assert.equal(commands.at(-1).zoomLevel,16);
 button(tree,'Abrir mapa em tela cheia').props.onPress();tree=render();
 assert.equal(tree.type,'View');assert.equal(nodes(tree).filter(n=>n.type==='Map').length,1);assert.equal(map(tree).props.scrollEnabled,true);assert.equal(map(tree).props.zoomEnabled,true);
 assert.equal(nodes(tree).find(n=>n.type==='Camera').props.defaultSettings.zoomLevel,16);
 map(tree).props.onCameraChanged({gestures:{isGestureActive:true},properties:{zoom:12,center:[-35.1,-8.1]}});
 tree=render();assert.equal(button(tree,'Centralizar e acompanhar a van').props.accessibilityState.selected,false);
 button(tree,'Aumentar zoom').props.onPress();assert.equal(commands.at(-1).zoomLevel,13);
 tree=render();button(tree,'Fechar mapa em tela cheia').props.onPress();tree=render();
 assert.equal(map(tree).props.scrollEnabled,false);assert.equal(map(tree).props.zoomEnabled,false);
 assert.equal(nodes(tree).find(n=>n.type==='Camera').props.defaultSettings.zoomLevel,13);
 assert.equal(button(tree,'Centralizar e acompanhar a van').props.accessibilityState.selected,true);
 for(let i=0;i<30;i++)button(render(),'Aumentar zoom').props.onPress();
 assert.equal(commands.at(-1).zoomLevel,20);assert.equal(button(render(),'Aumentar zoom').props.disabled,true);
 for(let i=0;i<30;i++)button(render(),'Diminuir zoom').props.onPress();
 assert.equal(commands.at(-1).zoomLevel,5);assert.equal(button(render(),'Diminuir zoom').props.disabled,true);
 focused=false;tree=render();assert.equal(nodes(tree).filter(n=>n.type==='Map').length,1);
 assert.equal(map(tree).props.scrollEnabled,false);assert.equal(tree.props.pointerEvents,'none');
});

test('entrada na turma tem cabeçalho de ponta a ponta com Safe Area interna e botão voltar acessível',()=>{
 const theme=load('src/styles/theme.ts',{}).theme;
 let voltou=0;
 const m=load('src/app/entrar-turma.tsx',{
  'react':{useState:v=>[v,()=>{}]},'react/jsx-runtime':{jsx,jsxs:jsx},
  'react-native':{View:'View',Text:'Text',TextInput:'Input',TouchableOpacity:'Button',StatusBar:'StatusBar',ActivityIndicator:'Spinner',StyleSheet:{create:x=>x}},
  'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:24,left:12,right:18,bottom:20})},
  '@expo/vector-icons':{Ionicons:'Icon'},'expo-router':{useRouter:()=>({back:()=>voltou++})},
  '../contexts/AppAlertContext':{useAppAlert:()=>({alert(){}})},
  '../contexts/AuthContext':{useAuth:()=>({user:{id:1},isLoading:false})},
  '../config/api':{},'../styles/theme':{theme},
 });
 const tree=m.default();
 assert.equal(tree.props.style.flex,1);
 assert.equal(tree.props.style.padding,undefined);
 assert.equal(tree.props.style.paddingHorizontal,undefined);
 const header=tree.props.children[1],content=tree.props.children[2];
 assert.equal(header.props.style[1].paddingTop,24+theme.spacing.xs);
 assert.equal(header.props.style[1].paddingLeft,12+theme.spacing.md);
 assert.equal(header.props.style[1].paddingRight,18+theme.spacing.md);
 assert.equal(header.props.children[1].props.style.flex,1);
 assert.equal(header.props.children[0].props.accessibilityLabel,'Voltar');
 header.props.children[0].props.onPress();
 assert.equal(voltou,1);
 assert.equal(content.props.style[1].paddingLeft,12+theme.spacing.lg);
 assert.equal(content.props.style[1].paddingBottom,20+theme.spacing.lg);
});
