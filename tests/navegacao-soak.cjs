const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');
const {performance}=require('node:perf_hooks');
const geo=load('src/services/geometriaNavegacao.ts');
const visual=load('src/services/movimentoVisual.ts',{'./geometriaNavegacao':geo});
const motor=load('src/services/motorNavegacao.ts',{'./geometriaNavegacao':geo});
test('quatro horas de fixes e lacunas: memória do traçado limitada, ordem física preservada',()=>{
 let h={trechos:[],ultimo:null};const inicio=performance.now();let maior=0,maiorTrecho=0;
 for(let i=0;i<14400;i++){
  const fix={ponto:{latitude:-8.6,longitude:-35.6+i*8/110100},instante:100000+i*1000,precisao:i%300===0?65:5,velocidade:8};
  h=visual.adicionarHistorico(h,fix); const total=h.trechos.reduce((n,t)=>n+t.length,0);maior=Math.max(maior,total);
  assert.ok(total<=visual.MAX_PONTOS_HISTORICO);assert.ok(h.trechos.length<=64);
  for(const trecho of h.trechos){maiorTrecho=Math.max(maiorTrecho,trecho.length);assert.ok(trecho.length<=2000);}
 }
 assert.equal(h.trechos.at(-1).at(-1)[0],-35.6+14399*8/110100);
 assert.equal(maior,8000);assert.ok(h.trechos.length>1);assert.ok(h.trechos.every(t=>t.length>0));
 console.log('NAV_SOAK '+JSON.stringify({duracaoSimuladaS:14400,fixes:14400,maiorPontos:maior,maiorTrecho,processamentoMs:Math.round(performance.now()-inicio)}));
});
test('quatro horas de GPS e interrupções periódicas: orientação volta após perda, sem fabricar fix',()=>{
 const m=motor.criarMotorNavegacao(), p=x=>({latitude:-8.6,longitude:-35.6+x/110100});
 const coords=Array.from({length:721},(_,i)=>{const q=p(i*160);return [q.longitude,q.latitude]});
 const rota={medidas:geo.medirRota(coords),inicio:0,fim:coords.length-1};let perdas=0,recuperacoes=0,anterior=false,orientados=0,estimadosDegradados=0;const dur=[];
 for(let i=0;i<14400;i++){
  const agora=100000+i*1000,precisao=i%600>=590?65:5,ini=performance.now();
  const r=m.processar({timestamp:agora,coords:{...p(i*8),accuracy:precisao,speed:8,heading:90}},agora,rota);
  dur.push(performance.now()-ini);const ok=typeof r!=='string'&&!!r.orientacao;
  if(precisao===65){
   // A continuidade de progresso anterior é explicitamente estimada por no
   // máximo 3,2 s. Jamais é novo matching nem orientação confirmada.
   if(ok){assert.equal(r.orientacao.aproximada,true);assert.notEqual(r.estado,'alinhado');estimadosDegradados++;}
   if(i%600>=593)assert.equal(ok,false,'estimativa expirou após 3,2 s');
  }if(ok&&r.estado==='alinhado')orientados++;
  if(anterior&&!ok)perdas++;if(!anterior&&ok)recuperacoes++;anterior=ok;
 }
 assert.ok(orientados>14000);assert.ok(perdas>=23);assert.ok(recuperacoes>=23);
 dur.sort((a,b)=>a-b);const pctl=p=>dur[Math.ceil(dur.length*p)-1];
 console.log('NAV_MOTOR_SOAK '+JSON.stringify({fixes:dur.length,orientados,estimadosDegradados,perdas,recuperacoes,p50Ms:pctl(.5),p95Ms:pctl(.95),p99Ms:pctl(.99)}));
});
