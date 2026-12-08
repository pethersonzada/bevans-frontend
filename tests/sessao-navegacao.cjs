const {test}=require('node:test');const assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');const {harness,flush}=require('./helpers/mapa.cjs');
const {criarSessaoNavegacao,lerIdentidade}=load('src/services/sessaoNavegacao.ts');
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
