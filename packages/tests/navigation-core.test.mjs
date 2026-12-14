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

import {selecionarJanelaDirecoes,LIMITE_DESTINOS_GATEWAY} from '../navigation/roteiro.ts';
test('seletor comum conserva ordem, identidade, coincidências e fila',()=>{
 assert.equal(LIMITE_DESTINOS_GATEWAY,24);
 for(const n of [0,1,24,25,50,125]){
  const fila=Object.freeze(Array.from({length:n},(_,i)=>Object.freeze({chave:String(i),latitude:-8,longitude:-35})));
  const janela=selecionarJanelaDirecoes(fila);
  assert.deepEqual(janela,fila.slice(0,24));assert.notEqual(janela,fila);
  assert.equal(fila.length,n);assert.equal(new Set(janela.map(p=>p.chave)).size,Math.min(n,24));
 }
});

import {reconciliarFilaDirecoes} from '../navigation/roteiro.ts';
test('reconciliação operacional preserva a geometria somente no sufixo oficial mapeado',()=>{
 const pontos=Array.from({length:50},(_,i)=>({chave:'p'+i,nome:'Parada '+i,latitude:-8,longitude:-35+i/10000,tipo:'PARADA',paradaId:i+1,passageiros:[]}));
 const antes=pontos.map((p,i)=>({chave:p.chave,ponto:p,indiceRota:i<24?i+1:-1}));
 for(let i=0;i<24;i++){
  const r=reconciliarFilaDirecoes(antes,pontos.slice(i),0);
  assert.equal(r.mesmoSufixo,true);assert.equal(r.inicioRestante,i);assert.equal(r.proxima.chave,'p'+i);
  assert.equal(r.proxima.indiceRota,i+1);
 }
 assert.equal(reconciliarFilaDirecoes(antes,pontos.slice(24)).mesmoSufixo,false);
 assert.equal(reconciliarFilaDirecoes(antes.slice(1),pontos).mesmoSufixo,false);
 assert.equal(reconciliarFilaDirecoes(antes,[{...pontos[0],latitude:-9},...pontos.slice(1)]).mesmoSufixo,false);
 assert.equal(reconciliarFilaDirecoes(antes,[pontos[1],pontos[0],...pontos.slice(2)]).mesmoSufixo,false);
 assert.equal(reconciliarFilaDirecoes(antes,[]).proxima,null);
 assert.equal(antes.length,50);
});

import {seloConsultaOperacional} from '../navigation/roteiro.ts';
import {fixRoteavel} from '../navigation/index.ts';
test('guardas de sessão e fix roteável rejeitam revisão e GPS obsoletos',()=>{
 const chaves=['a','b'];
 const selo=seloConsultaOperacional('conta/viagem',2,chaves);
 assert.notEqual(selo,seloConsultaOperacional('outra/viagem',2,chaves));
 assert.notEqual(selo,seloConsultaOperacional('conta/viagem',3,chaves));
 assert.notEqual(selo,seloConsultaOperacional('conta/viagem',2,['b']));
 assert.notEqual(selo,seloConsultaOperacional('conta/viagem',2,['b','a']));
 const fix={ponto:{latitude:-8,longitude:-35},instante:100000,precisao:55,velocidade:5,rumoSensor:90};
 assert.equal(fixRoteavel(fix,104999),true);assert.equal(fixRoteavel(fix,105000),false);
 assert.equal(fixRoteavel({...fix,precisao:56},100000),false);
 assert.equal(fixRoteavel(fix,98999),false);assert.equal(fixRoteavel(null,100000),false);
});
