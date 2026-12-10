const {test}=require('node:test');const assert=require('node:assert/strict');
const {load,fixture}=require('./helpers/roteiro.cjs');
const {harness,flush,nodes}=require('./helpers/mapa.cjs');
const {criarControleCompacto,resumoVigente,textoManobra,criarCroquiCompacto}=load('src/services/navegacaoCompacta.ts');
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

test('croqui compacto mantém somente projeção limitada e rejeita pontos inválidos',()=>{
 const van={latitude:-8.6,longitude:-35.6};
 const c=criarCroquiCompacto([van,{...van,longitude:-35.599}],van);
 assert.ok(c);assert.equal(c.van[0],50);assert.equal(c.van[1],50);
 assert.ok(c.linha[1][0]>50);assert.ok(c.linha.flat().every(v=>v>=0&&v<=100));
 assert.equal(criarCroquiCompacto([van,{...van,latitude:NaN}],van),null);
 assert.equal(criarCroquiCompacto(Array(33).fill(van),van),null);
 assert.equal(criarCroquiCompacto([van,{...van,longitude:-34}],van),null);
});
test('expiração nativa não termina a Activity; encerramento explícito continua permitido',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const s=fs.readFileSync(path.join(__dirname,'../modules/bevans-navigation-pip/android/src/main/java/expo/modules/bevanspip/BevansNavigationPipModule.kt'),'utf8');
 const refresh=s.slice(s.indexOf('private fun refresh()'),s.indexOf('fun configure('));
 assert.match(refresh,/now>=allowedUntil/);assert.doesNotMatch(refresh,/\.finish\(/);
 assert.match(s,/if\(!enabled\)[\s\S]*?activity\.finish\(/);
});

test('instruções compactas não confundem acesso à via com conversão',()=>{
 assert.equal(textoManobra('merge_left'),'Confira o trajeto no mapa');
 assert.equal(textoManobra('fork_right'),'Mantenha à direita');
 assert.equal(textoManobra('turn_left'),'Vire à esquerda');
 assert.equal(textoManobra('off ramp_right'),'Confira o trajeto no mapa');
});
test('PiP expira orientação, não usa Canvas e mantém mapa cartográfico',()=>{
 const fs=require('node:fs');
 const s=fs.readFileSync('modules/bevans-navigation-pip/android/src/main/java/expo/modules/bevanspip/BevansNavigationPipModule.kt','utf8');
 assert.match(s,/if\(now>=validUntil\) showWarning/);
 assert.match(s,/if\(now>=allowedUntil\)[\s\S]*?Retorne ao BeVans/);
 assert.doesNotMatch(s,/Canvas|CroquiView/);
 const view=fs.readFileSync('src/components/mapa/NavegacaoCompactaFlutuante.tsx','utf8');
 assert.match(view,/MapboxGL.MapView/);assert.match(view,/MapboxGL.ShapeSource/);
 assert.match(view,/estado.emMapa\|\|pip/);
 assert.doesNotMatch(view,/react-native-svg|watchPosition|buscarDirecoes/);
});
test('mapa compacto descarta fix vencido e rejeita posição futura',()=>{
 const {mapaCompactoVigente}=load('src/services/navegacaoCompacta.ts');
 const m={posicao:[-35,-8],linha:[],rumo:null,validoAte:2000,conectado:false};
 assert.equal(mapaCompactoVigente(m,1999),m);
 assert.equal(mapaCompactoVigente(m,2000),null);
 assert.equal(mapaCompactoVigente(m,-15000),null);
});

test('PiP cartográfico recebe fixes atuais do produtor em segundo plano sem reiniciar o motor',async()=>{
 const h=harness({primeiraAmostra:false,gpsNativo:{background:true}});
 try{
  h.render();await flush();h.tick({latitude:-8.6,longitude:-35.6});await flush();
  const ativar=nodes(h.render()).find(n=>n.props.accessibilityLabel==='Ativar navegação compacta');assert.ok(ativar);
  ativar.props.onPress();h.render();h.pip(true);h.appState('background');await flush();
  const inscricoes=h.gps().inscricoesGps,consultas=h.direcoes.length;
  h.backgroundFix({latitude:-8.59995,longitude:-35.59995},{speed:4,heading:45});await flush();
  const a=h.compacto();assert.equal(a.emPip,true);assert.ok(a.mapa);assert.equal(a.mapa.validoAte>h.tempo(),true);
  h.backgroundFix({latitude:-8.5999,longitude:-35.5999},{uid:'outra-conta',speed:4,heading:45});
  assert.equal(h.compacto().mapa,a.mapa);
  h.backgroundFix({latitude:-8.59985,longitude:-35.59985},{speed:4,heading:45});await flush();
  const b=h.compacto();assert.ok(b.mapa);assert.ok(b.mapa.validoAte>a.mapa.validoAte);
  assert.notDeepEqual(Array.from(b.mapa.posicao),Array.from(a.mapa.posicao));
  assert.equal(h.configuracoesPip.at(-1)[3],b.mapa,'proteção nativa acompanha a validade do mapa');
  assert.equal(h.gps().inscricoesGps,inscricoes);assert.equal(h.direcoes.length,consultas);
  assert.equal(h.gps().mutacoesOperacionais.length,0);
  h.pip(false);h.appState('active');await flush();
 }finally{h.unmount();}
 assert.equal(h.compacto(),null);
});
