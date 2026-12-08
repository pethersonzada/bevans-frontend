const {test}=require('node:test');const assert=require('node:assert/strict');
const {load,fixture}=require('./helpers/roteiro.cjs');
const {harness,flush,nodes}=require('./helpers/mapa.cjs');
const {criarControleCompacto,resumoVigente,textoManobra}=load('src/services/navegacaoCompacta.ts');
test('uma única tela possui navegação compacta e perde acesso ao liberar',()=>{
 const c=criarControleCompacto(),a={},b={};let eventos=0;const off=c.assinar(()=>eventos++);
 assert.equal(c.adquirir(a,'motorista'),true);assert.equal(c.adquirir(b,'motorista'),false);
 c.atualizar(b,{habilitado:true});assert.equal(c.consultar().habilitado,false);
 c.atualizar(a,{habilitado:true,emMapa:false});assert.equal(c.consultar().emMapa,false);
 c.liberar(b);assert.equal(c.possui(a),true);c.liberar(a);assert.equal(c.consultar(),null);
 assert.equal(c.adquirir(b,'outra-conta'),true);assert.equal(c.consultar().resumo,null);
 off();assert.equal(eventos,4);
});
test('resumo compacto expira e não reutiliza instrução de fix futuro',()=>{
 const r={validoAte:2000};assert.equal(resumoVigente(r,2000),null);assert.equal(resumoVigente(r,-15000),null);
 assert.equal(resumoVigente(r,1999),r);assert.equal(textoManobra('turn_left'),'Vire à esquerda');
});
test('miniatura opt-in conserva motor ao perder foco, sem nova consulta inicial',async()=>{
 const h=harness();
 try{
  h.render();await flush();let tela=nodes(h.render());
  const ativar=tela.find(n=>n.props.accessibilityLabel==='Ativar navegação compacta');assert.ok(ativar);
  ativar.props.onPress();h.render();
  const antes=h.gps().inscricoesGps;const consultas=h.direcoes.length;
  h.blur();h.tick({latitude:-8.6,longitude:-35.6},{speed:0,advance:1000});await flush();
  h.focus();h.render();await flush();
  assert.equal(h.gps().inscricoesGps,antes);assert.equal(h.direcoes.length,consultas);
  assert.equal(h.gps().mutacoesOperacionais.length,0);
 }finally{h.unmount();}
});

test('ponte de segundo plano não retém amostras e rejeita segundo consumidor',()=>{
 const b=load('src/services/amostrasSegundoPlano.ts');let a=0,z=0;
 const off=b.assinarAmostrasSegundoPlano(()=>a++);const outro=b.assinarAmostrasSegundoPlano(()=>z++);
 b.entregarAmostraSegundoPlano({});assert.equal(a,1);assert.equal(z,0);outro();
 off();b.entregarAmostraSegundoPlano({});assert.equal(a,1);assert.equal(b.existeMotorSegundoPlano(),false);
});
