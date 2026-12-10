const {test}=require('node:test');const assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');const {deslizeCompleto,criarTravaConfirmacao}=load('src/services/deslizeConfirmacao.ts');
test('toque, gesto incompleto, vertical e cancelado nunca confirmam',()=>{
 for(const [dx,dy,w,c] of [[0,0,200,false],[169,0,200,false],[190,110,200,false],[200,0,200,true],[70,0,60,false],[NaN,0,200,false]])assert.equal(deslizeCompleto(dx,dy,w,c),false);
 assert.equal(deslizeCompleto(170,10,200,false),true);
});
test('trava impede operação concorrente e permite reconciliação posterior',()=>{
 const t=criarTravaConfirmacao();assert.equal(t.iniciar(),true);assert.equal(t.iniciar(),false);
 assert.equal(t.ocupada(),true);t.finalizar();assert.equal(t.iniciar(),true);
});
test('controle não possui ação de toque direto para confirmar',()=>{
 const s=require('node:fs').readFileSync('src/components/mapa/DeslizarConfirmacao.tsx','utf8');
 assert.match(s,/onPanResponderRelease/);assert.match(s,/onPanResponderTerminate/);assert.match(s,/useAppAlert/);assert.match(s,/Alert.alert/);
 assert.doesNotMatch(s,/onPress=\{confirmar\}/);
});

test('componente executa apenas a liberação válida e exige confirmação adicional na alternativa acessível',async()=>{
 let gesto,layout,acao,dialogo,calls=0,retorno,estadoApp;const ocupacoes=[];
 const jsx=(type,props)=>({type,props}),walk=n=>n&&typeof n==='object'?[n,...[n.props?.children].flat(Infinity).flatMap(walk)]:[];
 const rn={ActivityIndicator:'Spinner',AppState:{addEventListener:(_e,fn)=>(estadoApp=fn,{remove(){}})},Animated:{Value:class{setValue(){}stopAnimation(){}},add:()=>0,View:'AnimatedView',spring:()=>({start(){}})},PanResponder:{create:x=>(gesto=x,{panHandlers:{}})},Text:'Text',View:'View',Vibration:{vibrate(){}}};
 const hooks={useRef:current=>({current}),useState:x=>[x,v=>{if(typeof x==='boolean')ocupacoes.push(v);}],useEffect:f=>f()};
 const {DeslizarConfirmacao}=load('src/components/mapa/DeslizarConfirmacao.tsx',{
  'react':hooks,'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':rn,'@expo/vector-icons':{Ionicons:'Icon'},
  '../../styles/theme':load('src/styles/theme.ts'),'../../hooks/useThemeRevision':{useThemeRevision(){}},
  '../../contexts/AppAlertContext':{useAppAlert:()=>({alert:(_t,_m,b)=>{dialogo=b;}})},
  '../../services/deslizeConfirmacao':{deslizeCompleto,criarTravaConfirmacao},
 });
 const tree=DeslizarConfirmacao({label:'Deslize',accessibilityLabel:'Confirmar embarque',onConfirm:()=>{calls++;return new Promise(r=>retorno=r);}});
 layout=tree.props.onLayout;layout({nativeEvent:{layout:{width:256}}});
 const estado=(dx,dy=0)=>({dx,dy,numberActiveTouches:1});
 const liberar=(dx,dy=0)=>{gesto.onPanResponderGrant();gesto.onPanResponderMove(null,estado(dx,dy));gesto.onPanResponderRelease(null,estado(dx,dy));};
 liberar(0);liberar(120);assert.equal(calls,0);
 gesto.onPanResponderGrant();gesto.onPanResponderMove(null,estado(190));gesto.onPanResponderTerminate();gesto.onPanResponderRelease(null,estado(190));assert.equal(calls,0);
 acao=walk(tree).find(n=>n.props?.onAccessibilityAction).props.onAccessibilityAction;
 const ativar=()=>acao({nativeEvent:{actionName:'activate'}});
 liberar(180);liberar(180);assert.equal(calls,1);
 ativar();assert.equal(dialogo,undefined,'não abre diálogo enquanto a operação está pendente');
 assert.equal(ocupacoes.at(-1),true);
 retorno();
 // A Promise do callback pertence ao host; o componente transpilado usa outro
 // contexto vm. Duas microtarefas do host não garantem o finally do componente.
 await new Promise(setImmediate);
 assert.equal(ocupacoes.at(-1),false,'finally liberou o estado ocupado');
 assert.equal(gesto.onStartShouldSetPanResponder(),true,'finally liberou a trava');
 ativar();assert.equal(calls,1);assert.ok(dialogo);
 const antigo=dialogo[1].onPress;
 estadoApp('background');antigo();assert.equal(calls,1,'diálogo obsoleto não confirma');
 estadoApp('active');ativar();
 const concluir=dialogo[1].onPress;
 concluir();concluir();assert.equal(calls,2);retorno();await new Promise(setImmediate);
 assert.equal(ocupacoes.at(-1),false);assert.equal(gesto.onStartShouldSetPanResponder(),true);
});
