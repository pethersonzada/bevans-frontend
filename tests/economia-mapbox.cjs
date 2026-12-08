const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,fixture}=require('./helpers/roteiro.cjs');
const {harness,flush}=require('./helpers/mapa.cjs');
const geo=load('src/services/geometriaNavegacao.ts');
const motor=load('src/services/motorNavegacao.ts',{'./geometriaNavegacao':geo});
const ponto=(x,y)=>({latitude:-8.6+y/111120,longitude:-35.6+x/110100});
const exec={usuarioId:'driver',turmaId:7,viagemId:42,sentido:'IDA'};
const service=()=>load('src/services/economiaDirecoes.ts');

test('cooldown de 15 s e exceção evidente não entram em loop',()=>{
 const e=service(),s=e.obterSessaoDirecoes(exec);
 assert.equal(e.iniciarConsulta(s,100000),true);
 assert.equal(e.reservarEnvio(s),true);
 assert.equal(e.iniciarConsulta(s,100001,true),false);
 e.finalizarConsulta(s,101000);
 assert.equal(e.podeConsultar(s,105999,true),false);
 assert.equal(e.podeConsultar(s,106000,false),false);
 assert.equal(e.iniciarConsulta(s,106000,true),true);
 e.reservarEnvio(s);e.finalizarConsulta(s,107000);
 assert.equal(e.podeConsultar(s,112000,true),false);
 assert.equal(e.podeConsultar(s,122000,false),true);
});

test('contador é exclusivamente remoto e só orçamento confirmado bloqueia viagem',()=>{
 const e=service(),s=e.obterSessaoDirecoes(exec);
 for(let i=0;i<20;i++){
  assert.equal(e.iniciarConsulta(s,100000+i*16000),true);
  assert.equal(e.reservarEnvio(s),true);
  e.finalizarConsulta(s);
 }
 assert.equal(s.consultas,0);
 e.confirmarContador(s,13);e.confirmarContador(s,12);e.confirmarContador(s,NaN);
 assert.equal(s.consultas,13);
 assert.equal(e.podeConsultar(s,999999),true);
 s.orcamentoEsgotado=true;
 assert.equal(e.obterSessaoDirecoes({...exec}),s);
 assert.equal(e.podeConsultar(s,999999,true,true),false);
 assert.equal(e.obterSessaoDirecoes({...exec,viagemId:43}).consultas,0);
});
 
test('geometria só volta na mesma assinatura, revisão, viagem e paradas',()=>{
 const e=service(),s=e.obterSessaoDirecoes(exec);
 const p={chave:'1:INDIVIDUAL:',nome:'P',...ponto(100,0)};
 const g={coordenadas:[[0,0],[1,1]],manobras:[],paradas:[{chave:p.chave,nome:p.nome,ponto:p,indiceRota:1}],duracoes:[60]};
 e.guardarGeometria(s,'a',2,g);
 assert.equal(e.recuperarGeometria(s,'a',2,[p]),g);
 assert.equal(e.recuperarGeometria(s,'a',3,[p]),null);
 assert.equal(e.recuperarGeometria(s,'b',2,[p]),null);
 assert.equal(e.recuperarGeometria(s,'a',2,[{...p,latitude:1}]),null);
 assert.equal(e.recuperarGeometria(e.obterSessaoDirecoes({...exec,viagemId:43}),'a',2,[p]),null);
});

test('desvio lateral requer 25 m e 2 s, desvio evidente exige precisão e persistência',()=>{
 const reta=geo.medirRota([ponto(0,0),ponto(500,0)].map(p=>[p.longitude,p.latitude]));
 function replay(y,accuracy=4){
   const m=motor.criarMotorNavegacao();let time=100000;
   return [0,1,2,3,4].map((i)=>{
      time+=700;return m.processar({timestamp:time,coords:{...ponto(10+i*7,y),accuracy,speed:10,heading:90}},time,{medidas:reta,inicio:0,fim:1});
   });
 }
 assert.ok(replay(18).every(r=>r.desvio===null));
 const normal=replay(35);
 assert.equal(normal[2].desvio,null);assert.equal(normal[3].desvio,'fora');assert.equal(normal[3].desvioEvidente,false);
 const grave=replay(75);assert.equal(grave[1].desvio,null);assert.equal(grave[2].desvio,'fora');assert.equal(grave[2].desvioEvidente,true);
 assert.ok(replay(75,40).every(r=>!r.desvioEvidente));
});

test('reabre mesma viagem sem novo Directions; outra revisão exige novo trajeto',async()=>{
 const e=service(),dados=fixture('PORTA_A_PORTA','IDA');
 Object.assign(dados[1],ponto(100,0));Object.assign(dados[2],ponto(200,0));
 const a=harness({dados,sessaoDirecoes:e});a.render();await flush();a.render();
 assert.equal(a.direcoes.length,1);a.unmount();
 const b=harness({dados,sessaoDirecoes:e});b.render();await flush();b.render();
 assert.equal(b.direcoes.length,0);b.unmount();
 const c=harness({dados,sessaoDirecoes:e,panelHandler:p=>Response.json({...p,ordemRevisao:1})});
 c.render();await flush();c.render();
 c.advance(16000);c.tick(ponto(0,0));await flush();assert.equal(c.direcoes.length,1);c.unmount();
});

test('sessão confirmada sem tela mantém Directions único e respeita cooldown ao retornar',async()=>{
 const h=harness({primeiraAmostra:false});h.render();await flush();h.blur();
 h.tick(ponto(0,0));await flush();assert.equal(h.direcoes.length,1);
 h.focus();h.tick(ponto(2,0));await flush();assert.equal(h.direcoes.length,1);h.unmount();
});

test('orçamento esgotado interrompe fallback antes de enviar e cancelamento não inicia outra etapa',async()=>{
 const r=load('src/services/roteiroNavegacao.ts');
 for(const cancelada of [false,true]){
   const ctrl=new AbortController();let chamadas=0;
   const d=load('src/services/direcoesNavegacao.ts',{'./geometriaNavegacao':geo,'./roteiroNavegacao':r},{
      fetch:async()=>{chamadas++;if(cancelada)ctrl.abort();return Response.json({code:'NoSegment'});}
   });
   let reservas=0;
   await assert.rejects(d.buscarDirecoes(d.pedidoGateway(42,0,[1],'RAIO'),async()=>{chamadas++;if(cancelada)ctrl.abort();return Response.json({estado:'LOCAL',codigo:'NoSegment',revisao:0});},ctrl.signal,undefined,()=>++reservas<=1));
   assert.equal(chamadas,1);
   assert.equal(reservas,1);
 }
});

test('contador acima de 12 não bloqueia e somente orçamento por viagem confirmado impede novos pedidos',async()=>{
 const e=service(),s=e.obterSessaoDirecoes(exec);
 e.confirmarContador(s,12);
 const dados=fixture('PORTA_A_PORTA','IDA');
 const a=harness({dados,sessaoDirecoes:e,mapboxHandler:()=>Response.json({estado:'LOCAL',codigo:'Orcamento',revisao:0,consultasDirections:48})});
 a.render();await flush();assert.equal(a.direcoes.length,1);assert.equal(s.consultas,48);
 const nodes=require('./helpers/mapa.cjs').nodes;
 const tela=nodes(a.render());
 assert.ok(tela.some(n=>n.type==='Controls'));
 assert.ok(tela.some(n=>n.type==='Text'&&String(n.props.children).includes('Limite de consultas desta viagem')));
 a.advance(60000);a.tick(ponto(0,0));await flush();assert.equal(a.direcoes.length,1);a.unmount();
 const b=harness({dados,sessaoDirecoes:e});b.render();await flush();assert.equal(b.direcoes.length,0);b.unmount();
});

test('cota global e recusas sem reserva não esgotam orçamento da viagem',async()=>{
 const e=service(),s=e.obterSessaoDirecoes(exec);
 const h=harness({sessaoDirecoes:e,mapboxHandler:(_p,n)=>Response.json({
  estado:'LOCAL',codigo:n===1?'OrcamentoGlobal':'SemGps',revisao:0,consultasDirections:null,retryAfterSegundos:60
 })});
 h.render();await flush();h.render();
 assert.equal(h.direcoes.length,1);assert.equal(s.consultas,0);assert.equal(s.orcamentoEsgotado,false);
 h.tick(ponto(0,0),{advance:61000});await flush();h.render();
 assert.equal(h.direcoes.length,2);assert.equal(s.consultas,0);assert.equal(s.orcamentoEsgotado,false);
 h.unmount();
});
