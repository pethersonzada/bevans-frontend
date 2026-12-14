import test from 'node:test';
import assert from 'node:assert/strict';
import {coordenadaValida,distanciaMetros,medirRota,projetarNoSegmento} from '../maps/index.ts';
import {criarMotorNavegacao} from '../navigation/index.ts';
test('geometria pura e coordenadas operacionais',()=>{
 const a={latitude:-8,longitude:-35},b={latitude:-8,longitude:-34.999};
 assert.ok(coordenadaValida(a));assert.ok(!coordenadaValida({latitude:NaN,longitude:-35}));assert.ok(!coordenadaValida({latitude:0,longitude:0}));
 const m=medirRota([[-35,-8],[-34.999,-8]]);assert.equal(m.acumuladas[1],distanciaMetros(a,b));
 const p=projetarNoSegmento({latitude:-8,longitude:-34.9995},a,b);assert.ok(Math.abs(p.t-0.5)<1e-8);
});
test('replay determinístico, sem estado global entre sessões',()=>{
 const a=criarMotorNavegacao(),b=criarMotorNavegacao(),medidas=medirRota([[-35,-8],[-34.999,-8]]),janela={medidas,inicio:0,fim:1};
 for(let i=0;i<12;i++){const timestamp=100000+i*1000,fix={timestamp,coords:{latitude:-8,longitude:-35+i*0.00004,accuracy:5,speed:5,heading:90}};assert.deepEqual(a.processar(fix,timestamp,janela),b.processar(fix,timestamp,janela));}
 const stale={timestamp:100000,coords:{latitude:-8,longitude:-35,accuracy:5}};
 assert.equal(a.processar(stale,120000,janela),'fora-de-ordem');
});
