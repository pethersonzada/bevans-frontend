import test from 'node:test';
import assert from 'node:assert/strict';
import {criarOrientacaoWeb} from '../app/lib/orientacao-web.mjs';
import {criarMotorNavegacao} from '../../../packages/navigation/index.ts';
import {medirRota,coordenadaValida} from '../../../packages/maps/index.ts';
const coords=[[-35,-8],[-34.999,-8],[-34.998,-8]];
const sample=(i,over={})=>({timestamp:100000+i*1000,coords:{latitude:-8,longitude:-35+i*0.00005,accuracy:5,speed:5,heading:90,...over}});
test('navegador executa o mesmo motor GPS sobre perna visual única',()=>{
 const web=criarOrientacaoWeb({geometria:coords,pernaUnica:true}),motor=criarMotorNavegacao();
 const medidas=medirRota(coords),janela={medidas,inicio:0,fim:2};
 let alinhado=false;
 for(let i=0;i<12;i++){
  const fix=sample(i),raw=motor.processar(fix,fix.timestamp,janela),view=web.processar(fix,fix.timestamp);
  assert.notEqual(typeof raw,'string');assert.equal(view.estado,raw.estado);assert.equal(view.desvio,raw.desvio);
  if(view.metros!==null){alinhado=true;assert.equal(view.metros,raw.orientacao.metros);assert.ok(view.restante>=0);}
 }
 assert.ok(alinhado);
});
test('GPS inválido, impreciso, antigo ou sem fix não publica orientação',()=>{
 const web=criarOrientacaoWeb({geometria:coords,pernaUnica:true});
 for(const fix of [sample(0,{latitude:91}),sample(1,{accuracy:90}),sample(2,{accuracy:0})])assert.equal(web.processar(fix,fix.timestamp),null);
 assert.equal(web.processar(sample(3),109000),null);
 assert.equal(web.processar(null),null);
 assert.equal(coordenadaValida({latitude:0,longitude:0}),false);
});
test('multiplas paradas não habilitam projeção nem distância oficial',()=>{
 const web=criarOrientacaoWeb({geometria:coords,pernaUnica:false});
 for(let i=0;i<10;i++){const fix=sample(i);const x=web.processar(fix,fix.timestamp);assert.equal(x.restante,null);assert.equal(x.metros,null);}
});
test('perda de sinal e nova sessão não reaproveitam progresso',()=>{
 const web=criarOrientacaoWeb({geometria:coords,pernaUnica:true});
 const fix=sample(0);assert.ok(web.processar(fix,fix.timestamp));
 assert.equal(web.atual(fix.timestamp+5000),null);
 const next=criarOrientacaoWeb({geometria:coords,pernaUnica:true});assert.equal(next.atual(fix.timestamp),null);
 web.perderSinal();assert.equal(web.atual(fix.timestamp),null);
});
test('desvio simulado tem o mesmo resultado em navegador e motor',()=>{
 const web=criarOrientacaoWeb({geometria:coords,pernaUnica:true}),motor=criarMotorNavegacao();
 const janela={medidas:medirRota(coords),inicio:0,fim:2};
 for(let i=0;i<25;i++){const fix=sample(i,{latitude:-8+Math.min(0.001,Math.max(0,i-5)*0.00006)});const a=motor.processar(fix,fix.timestamp,janela),b=web.processar(fix,fix.timestamp);if(typeof a==='string')assert.equal(b,null);else{assert.equal(b.estado,a.estado);assert.equal(b.desvio,a.desvio);}}
});
