const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(file,mocks){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,Date,require:n=>{if(n.endsWith('/useThemeRevision'))return {useThemeRevision:()=> 'light'};if(n.endsWith('/themedStyles'))return {themedStyles:factory=>factory()};if(n.endsWith('/PreferenciaAparencia'))return {PreferenciaAparencia:'Appearance'};if(n.endsWith('/ThemeContext'))return {ThemeProvider:'ThemeProvider'};return mocks[n];}});return exports;}
const jsx=(type,props)=>({type,props});
test('cabeçalho compartilhado reserva o sino e permite nome longo com Safe Area lateral',()=>{
 const theme=load('src/styles/theme.ts',{}).theme;
 const m=load('src/components/HeaderHome.tsx',{'react':{useState:f=>[f(),()=>{}]},'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{View:'View',Text:'Text',StyleSheet:{create:x=>x}},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:24,left:12,right:18})},'../hooks/useFocusedPolling':{useFocusedPolling(){}},'./AtalhoNotificacoes':{AtalhoNotificacoes:'Bell'},'../styles/theme':{theme}});
 const nome='Nome de passageiro muito longo para validar a quebra de linha';const tree=m.HeaderHome({nome});
 assert.equal(tree.props.style[1].paddingLeft,12+theme.spacing.lg);assert.equal(tree.props.style[1].paddingRight,18+theme.spacing.lg);
 const group=tree.props.children[0];assert.equal(group.props.style.flex,1);assert.equal(group.props.style.minWidth,0);
 const text=group.props.children[1];assert.equal(text.props.numberOfLines,undefined);assert.equal(text.props.children[1],nome);assert.equal(text.props.allowFontScaling,undefined);assert.equal(tree.props.children[1].type,'Bell');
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
