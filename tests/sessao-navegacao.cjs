const {test}=require('node:test');const assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');const {harness,flush}=require('./helpers/mapa.cjs');
const {criarSessaoNavegacao,lerIdentidade,criarFilaIdentidade}=load('src/services/sessaoNavegacao.ts');
const exec={usuarioId:'driver',turmaId:7,viagemId:42,sentido:'IDA',privadaConfirmada:true};
test('desmontar e remontar rota preserva identidade, motor e consulta em curso',()=>{
 const s=criarSessaoNavegacao('driver'),a={},b={};let ciclos=0;const off=s.assinar(()=>ciclos++);
 assert.equal(s.anexar(a,{turmaId:'7',sentido:'ida'}),true);
 const p=s.consultar();assert.ok(s.confirmar(p,exec));
 const vista={inFlight:true,consultas:1};s.publicar(p,vista);assert.equal(s.lerVista(a),vista);
 s.desanexar(a);assert.equal(s.consultar(),p);assert.equal(s.lerVista(a),null);
 assert.equal(s.anexar(b,{}),true);assert.equal(s.consultar(),p);assert.equal(s.lerVista(b),vista);
 s.desanexar(a);assert.equal(s.focada(),true);assert.equal(ciclos,1);off();
});
test('recriação restaura somente identidade própria e exige novo snapshot oficial',()=>{
 const s=criarSessaoNavegacao('driver'),a={};
 s.anexar(a,{turmaId:'7'});const id=s.confirmar(s.consultar(),exec);
 const outra=criarSessaoNavegacao('other');assert.equal(outra.restaurar(JSON.stringify(id)),false);
 const nova=criarSessaoNavegacao('driver');assert.equal(nova.restaurar(JSON.stringify(id)),true);
 assert.equal(nova.focada(),false);assert.equal(nova.consultar().parametros.viagemId,'42');
 assert.equal(nova.lerVista(a),null);assert.equal(nova.anexar(a,{viagemId:'99'}),false);
 assert.equal(nova.anexar(a,{viagemId:'42'}),true);assert.equal(nova.lerVista(a),null);
 assert.equal(lerIdentidade(JSON.stringify({...id,parametros:{...id.parametros,viagemId:'x'}}),'driver'),null);
});
test('encerramento invalida publicação tardia e permite outra execução',()=>{
 const s=criarSessaoNavegacao('driver'),a={};s.anexar(a,{viagemId:'42'});const p=s.consultar();
 s.confirmar(p,exec);assert.equal(s.encerrar(p),true);s.anexar(a,{viagemId:'43'});
 s.publicar(p,'antiga');assert.equal(s.lerVista(a),null);assert.equal(s.encerrar(p),false);
});
test('motor mantém a mesma inscrição e rota durante remoção e retorno da apresentação',async()=>{
 const h=harness({primeiraAmostra:false});try{
 h.render();await flush();h.tick({latitude:-8.6,longitude:-35.6});await flush();h.render();
 const antes=h.gps().inscricoesGps,n=h.direcoes.length;
 h.blur();h.tick({latitude:-8.6,longitude:-35.59998},{advance:1000,speed:3});await flush();
 h.focus();h.render();await flush();assert.equal(h.gps().inscricoesGps,antes);assert.equal(h.direcoes.length,n);
 assert.equal(h.gps().mutacoesOperacionais.length,0);
 }finally{h.unmount();}
});

test('persistência lenta não ressuscita identidade encerrada',async()=>{
 const fila=criarFilaIdentidade();let liberar;let salvo;
 const gravar=fila.executar(async()=>{await new Promise(r=>{liberar=r});salvo='42';});
 const remover=fila.executar(async()=>{salvo=null;});await flush();assert.equal(typeof liberar,'function');
 liberar();await gravar;await remover;assert.equal(salvo,null);
});
test('resposta Directions em voo sobrevive à desmontagem da tela sem novo pedido',async()=>{
 let entregar;const h=harness({primeiraAmostra:false,mapboxHandler:coords=>new Promise(resolve=>{
 entregar=()=>resolve(Response.json({code:'Ok',routes:[{geometry:{type:'LineString',coordinates:coords},legs:coords.slice(1).map(()=>({steps:[]}))}],waypoints:coords.map(location=>({location}))}));
 })});
 try{
 h.render();await flush();h.tick({latitude:-8.6,longitude:-35.6});await flush();
 assert.equal(h.direcoes.length,1);assert.equal(typeof entregar,'function');h.blur();entregar();await flush();
 h.focus();h.render();h.tick({latitude:-8.6,longitude:-35.59999},{advance:1000,speed:3});await flush();
 assert.equal(h.direcoes.length,1);assert.equal(h.gps().inscricoesGps,1);assert.equal(h.gps().mutacoesOperacionais.length,0);
 }finally{h.unmount();}
});
test('a sessão destacada do mapa recebe fix de background e retoma sem assinatura duplicada',async()=>{
 const h=harness({primeiraAmostra:false,gpsNativo:{background:true}});
 try{
 h.render();await flush();h.tick({latitude:-8.6,longitude:-35.6});await flush();h.render();
 assert.equal(h.direcoes.length,1);h.blur();h.appState('background');await flush();
 const antes=h.gps().diagnosticosGps.length;
 h.backgroundFix({latitude:-8.6,longitude:-35.5999},{uid:'outra-conta'});
 assert.equal(h.gps().diagnosticosGps.length,antes);
 h.backgroundFix({latitude:-8.6,longitude:-35.5998});await flush();
 assert.ok(h.gps().diagnosticosGps.some(d=>d[0]==='amostra'&&d[3]==='segundo-plano'));
 assert.equal(h.gps().inscricoesGps,1);assert.equal(h.gps().remocoesGps,1);
 h.appState('active');await flush();h.focus();h.render();assert.equal(h.gps().inscricoesGps,2);
 assert.equal(h.direcoes.length,1);assert.equal(h.gps().mutacoesOperacionais.length,0);
 }finally{h.unmount();}
});
test('identidade restaurada que não corresponde ao status atual não consulta Directions',async()=>{
 const h=harness({params:{viagemId:'99'},primeiraAmostra:false});
 try{h.render();await flush();h.render();assert.equal(h.direcoes.length,0);assert.equal(h.gps().mutacoesOperacionais.length,0);}
 finally{h.unmount();}
});

test('pedido abandonado antes do snapshot não conserva proprietário de GPS',()=>{
 const s=criarSessaoNavegacao('driver'),a={},b={};
 s.anexar(a,{turmaId:'7'});const antiga=s.consultar();s.desanexar(a);
 assert.equal(s.consultar(),null);assert.equal(s.anexar(b,{turmaId:'9'}),true);
 assert.equal(s.confirmar(antiga,exec),null);assert.notEqual(s.consultar(),antiga);
});
test('preferência compacta é preservada sem recuperar manobra ou coordenada',()=>{
 const s=criarSessaoNavegacao('driver'),a={};s.anexar(a,{turmaId:'7'});const p=s.consultar();
 assert.equal(s.preferirCompacto(p,true),null);s.confirmar(p,exec);const raw=JSON.stringify(s.preferirCompacto(p,true));
 const nova=criarSessaoNavegacao('driver');assert.equal(nova.restaurar(raw),true);
 assert.equal(nova.consultar().compactoPreferido,true);assert.equal(nova.consultar().restaurada,true);
 assert.equal(nova.lerVista(a),null);
 assert.equal(nova.preferirCompacto(nova.consultar(),false),null);
});
test('recriação do motor não abre GPS antes de confirmar snapshot oficial',async()=>{
 let liberar;const h=harness({restaurada:true,primeiraAmostra:false,params:{viagemId:'42'},panelHandler:p=>new Promise(resolve=>{liberar=()=>resolve(Response.json(p));})});
 try{
 h.render();await flush();assert.equal(h.gps().inscricoesGps,0);assert.equal(h.direcoes.length,0);
 assert.equal(typeof liberar,'function');liberar();await flush();h.render();await flush();
 assert.equal(h.gps().inscricoesGps,1);h.tick({latitude:-8.6,longitude:-35.6});await flush();
 assert.equal(h.direcoes.length,1);assert.equal(h.gps().mutacoesOperacionais.length,0);
 }finally{h.unmount();}
});
