const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,fixture}=require('./helpers/roteiro.cjs');
const {harness,nodes,flush}=require('./helpers/mapa.cjs');
const geo=load('src/services/geometriaNavegacao.ts');
const m=load('src/services/movimentoVisual.ts',{'./geometriaNavegacao':geo});
const c=load('src/services/cameraNavegacao.ts');
const d=load('src/services/direcoesNavegacao.ts',{'./geometriaNavegacao':geo,'./roteiroNavegacao':load('src/services/roteiroNavegacao.ts')});
test('interpolação longitudinal percorre a curva e cruza norte pelo arco curto',()=>{
 const medidas=geo.medirRota([[-35,-8],[-35.001,-8],[-35.001,-8.001]]);
 const a=geo.quadroNaRota(medidas,0,359),b=geo.quadroNaRota(medidas,medidas.acumuladas.at(-1),1);
 const t=m.interpolarQuadro(a,b,.5);
 assert.ok(Math.abs(t.heading)<.001);assert.ok(Math.abs(t.posicao.longitude+35.001)<.00002);
 assert.ok(m.INTERVALO_QUADRO_MS>=1000/30);assert.equal(m.duracaoVisual(650),320);
});
test('saída visual imediata e reentrada com duas amostras',()=>{
 const h=m.criarHistereseVisual();
 assert.equal(h.avaliar(true,true),true);assert.equal(h.avaliar(true,false),false);
 assert.equal(h.avaliar(true,true),false);assert.equal(h.avaliar(true,true),true);
});
test('histórico físico mantém lacunas e não conecta salto nem fix impreciso',()=>{
 let h={trechos:[],ultimo:null};const fix=(lat,t,precisao=5)=>({ponto:{latitude:lat,longitude:-35},instante:t,precisao,velocidade:10});
 h=m.adicionarHistorico(h,fix(-8,1000));h=m.adicionarHistorico(h,fix(-8.0001,2000));
 h=m.adicionarHistorico(h,fix(-8.1,3000));h=m.adicionarHistorico(h,fix(-8.1001,4000));
 h=m.adicionarHistorico(h,fix(-8.1002,5000,100));h=m.adicionarHistorico(h,fix(-8.1003,6000));
 assert.deepEqual(Array.from(h.trechos,t=>t.length),[2,2,1]);
});
test('câmera usa histerese de zona e limites de chegada e paisagem',()=>{
 let p=c.perfilCamera(70,1000,null,false);assert.equal(p.zona,'RODOVIA');assert.equal(p.zoom,16);
 p=c.perfilCamera(58,1000,p,false);assert.equal(p.zona,'RODOVIA');
 p=c.perfilCamera(20,190,p,false);assert.equal(p.zona,'PROXIMA');
 p=c.perfilCamera(20,70,p,true);assert.equal(p.zona,'CHEGADA');assert.ok(p.pitch<=48);
 assert.equal(c.perfilCamera(20,90,p,true).zona,'CHEGADA');
 assert.ok(c.limitesVisaoGeral([[-35,-8],[-36,-9]]));
});
test('gateway não envia índices não contíguos, e contador remoto aceita reservas acima do teto antigo',async()=>{
 assert.throws(()=>d.pedidoGateway(42,0,[1,3],'RAIO'),e=>e.codigo==='TrechoLocal');
 let n=0;const p=d.pedidoGateway(42,0,[1],'RAIO');
 await assert.rejects(d.buscarDirecoes(p,async()=>Response.json({estado:'LOCAL',codigo:'Orcamento',revisao:0,consultasDirections:48}),new AbortController().signal,undefined,undefined,x=>n=x),e=>e.codigo==='Orcamento');
 assert.equal(n,48);
});
test('modo local mantém paradas, halo, atribuição e histórico independente da geometria',async()=>{
 const dados=fixture('PORTA_A_PORTA','IDA');
 const h=harness({dados,mapboxHandler:()=>Response.json({estado:'LOCAL',codigo:'Orcamento',revisao:0})});
 h.render();await flush();h.render();
 h.tick({latitude:-8.5999,longitude:-35.6},{advance:700,speed:10});h.tick({latitude:-8.5998,longitude:-35.6},{advance:700,speed:10});h.frame(320);
 const tela=nodes(h.render()),mapa=tela.find(x=>x.type==='Map');
 assert.equal(mapa.props.logoEnabled,true);assert.equal(mapa.props.attributionEnabled,true);
 assert.ok(tela.some(x=>x.props.id==='proximaParadaHalo'));
 const historico=tela.find(x=>x.props.id==='historicoFisicoSource').props.shape.features;
 assert.ok(historico.length);assert.ok(historico.every(f=>f.geometry.type==='Point'&&f.properties.tipo==='incerto'));
 assert.ok(tela.find(x=>x.type==='Controls'));assert.equal(h.direcoes.length,1);h.unmount();
});

test('conflito de revisão dispara nova leitura do roteiro sem esperar polling',async()=>{
 const h=harness({mapboxHandler:()=>Response.json({message:'conflito'},{status:409})});
 h.render();await flush();h.render();
 assert.equal(h.direcoes.length,1);
 assert.equal(h.requests.filter(u=>u.endsWith('/snapshot')).length,2);
 h.unmount();
});

test('roteiro com mais de 24 destinos mantém fila oficial e calcula primeiro trecho',async()=>{
 const {ponto}=require('./helpers/roteiro.cjs');
 const dados=[ponto('ORIGEM','Origem',-8.6,-35.6),
  ...Array.from({length:26},(_,i)=>ponto('PARADA','Parada '+(i+1),-8.599+i*.0001,-35.6,100+i)),
  ponto('DESTINO','Destino',-8.59,-35.6)];
 const h=harness({dados});
 h.render();await flush();
 const tela=nodes(h.render());
 assert.equal(h.direcoes.length,1);
 assert.equal(h.direcoes[0].length,25);
 assert.deepEqual(Array.from(h.direcoes[0][24]),[dados[24].longitude,dados[24].latitude]);
 assert.ok(tela.find(x=>x.props.id==='rotaFuturaSource').props.shape.features.length);
 const controles=tela.find(x=>x.type==='Controls');
 assert.equal(controles.props.distanciaRestante,null);
 assert.equal(controles.props.etaMinutos,null);
 assert.ok(tela.some(x=>x.type==='Text' && [x.props.children].flat(Infinity).join('').trim()==='26 restantes'));
 h.unmount();
});

test('ao consumir a primeira janela, calcula novo trecho a partir do GPS sem saltar pontos',async()=>{
 const {ponto,passageiro}=require('./helpers/roteiro.cjs');
 const dados=[ponto('ORIGEM','Origem',-8.6,-35.6),
  ...Array.from({length:26},(_,i)=>ponto('INDIVIDUAL','Pessoa '+(i+1),-8.599+i*.0001,-35.6,null,[passageiro(i+1,-8.599+i*.0001,-35.6)])),
  ponto('DESTINO','Destino',-8.59,-35.6)];
 const h=harness({dados,statusCampos:{modalidade:'PRIVADA'}});
 h.render();await flush();h.render();
 assert.equal(h.direcoes.length,1);
 for(let i=1;i<=24;i++)h.setEstado(i,'EMBARCADO');
 h.tick({latitude:dados[24].latitude,longitude:dados[24].longitude},{advance:16000});
 await h.refresh();await flush();h.render();
 assert.equal(h.direcoes.length,2);
 assert.equal(h.direcoes[1].length,4);
 assert.deepEqual(Array.from(h.direcoes[1][1]),[dados[25].longitude,dados[25].latitude]);
 h.unmount();
});

for(const quantidade of [25,49,60])test('janela parcial '+quantidade+' destinos informa apenas distância e ETA da próxima parada',async()=>{
 const {ponto}=require('./helpers/roteiro.cjs');
 const dados=[ponto('ORIGEM','Origem',-8.6,-35.6), ...Array.from({length:quantidade-1},(_,i)=>ponto('PARADA','P'+i,-8.599+i*.0001,-35.6,100+i)),ponto('DESTINO','Destino',-8.58,-35.6)];
 const h=harness({dados,mapboxHandler:coords=>Response.json({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:coords},legs:coords.slice(1).map(()=>({duration:60,steps:[]}))}],waypoints:coords.map(location=>({location}))})});
 try{h.render();await flush();h.render();h.tick({latitude:-8.5999,longitude:-35.6},{advance:1000,speed:10});h.tick({latitude:-8.5998,longitude:-35.6},{advance:1000,speed:10});await flush();const p=nodes(h.render()).find(x=>x.type==='Controls').props;
 assert.equal(p.distanciaRestante,null);assert.equal(p.etaMinutos,null);assert.ok(p.distanciaProximaParada>0);assert.equal(p.etaProximaParadaMinutos,1);assert.equal(h.direcoes.length,1);assert.equal(h.direcoes[0].length,25);assert.equal(h.gps().mutacoesOperacionais.length,0);
 }finally{h.unmount();}
});
