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
