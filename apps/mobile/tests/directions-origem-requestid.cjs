const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');
const geo=load('src/services/geometriaNavegacao.ts');
const d=load('src/services/direcoesNavegacao.ts',{'./geometriaNavegacao':geo,'./roteiroNavegacao':load('src/services/roteiroNavegacao.ts')});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const origem={latitude:-8.05,longitude:-34.9,accuracy:8,heading:92,speed:7.5,observadoEm:'2026-12-06T10:00:00.000Z'};
async function capturar(pedido){
 let body=null;
 await assert.rejects(d.buscarDirecoes(pedido,async(_p,o)=>{body=JSON.parse(o.body);return Response.json({estado:'LOCAL',codigo:'EmCurso',revisao:0,retryAfterSegundos:7},{headers:{'Retry-After':'7'}});},new AbortController().signal));
 return body;
}
test('pedido envia requestId UUID e origem fresca quando informada',async()=>{
 const body=await capturar(d.pedidoGateway(42,0,[1],'RAIO',origem));
 assert.match(body.requestId,UUID);
 assert.deepEqual(body.origem,origem);
});
test('requestId é único por pedido e não vaza viagemId no corpo',async()=>{
 const a=d.pedidoGateway(42,0,[1],'RAIO'),b=d.pedidoGateway(42,0,[1],'RAIO');
 assert.notEqual(a.requestId,b.requestId);
 assert.equal((await capturar(a)).viagemId,undefined);
});
test('sem origem o corpo legado não ganha campo origem',async()=>{
 const body=await capturar(d.pedidoGateway(42,0,[1],'RAIO'));
 assert.equal('origem' in body,false);
});
test('origem com campos inválidos é descartada em vez de enviada',async()=>{
 for(const ruim of [{...origem,latitude:NaN},{...origem,accuracy:-1},{...origem,observadoEm:'ontem'}]){
  assert.equal('origem' in await capturar(d.pedidoGateway(42,0,[1],'RAIO',ruim)),false);
 }
 const semRumo=await capturar(d.pedidoGateway(42,0,[1],'RAIO',{...origem,heading:null,speed:null}));
 assert.equal(semRumo.origem.heading,null);
});
test('EmCurso do servidor espera o Retry-After real, sem piso de 15 s',async()=>{
 const p=d.pedidoGateway(42,0,[1],'RAIO');
 await assert.rejects(d.buscarDirecoes(p,async()=>Response.json({estado:'LOCAL',codigo:'EmCurso',revisao:0,retryAfterSegundos:7},{headers:{'Retry-After':'7'}}),new AbortController().signal),e=>e.codigo==='EmCurso'&&e.tentarAposMs===7000);
});
test('outros bloqueios locais mantêm o piso de 15 s',async()=>{
 const p=d.pedidoGateway(42,0,[1],'RAIO');
 await assert.rejects(d.buscarDirecoes(p,async()=>Response.json({estado:'LOCAL',codigo:'Orcamento',revisao:0,retryAfterSegundos:3}),new AbortController().signal),e=>e.codigo==='Orcamento'&&e.tentarAposMs===15000);
});

test('retentativa só reutiliza UUID com payload integralmente idêntico',()=>{
 const anterior=d.pedidoGateway(42,0,[1,2],'RAIO',origem);
 const novo=()=>d.pedidoGateway(42,0,[1,2],'RAIO',origem);
 assert.equal(d.identidadeRetentativa(novo(),anterior).requestId,anterior.requestId);
 for(const p of [
  d.pedidoGateway(43,0,[1,2],'RAIO',origem),
  d.pedidoGateway(42,1,[1,2],'RAIO',origem),
  d.pedidoGateway(42,0,[2,3],'RAIO',origem),
  d.pedidoGateway(42,0,[1,2],'PADRAO',origem),
  ...[{latitude:-8.051},{longitude:-34.91},{accuracy:9},{heading:null},{speed:8},
      {observadoEm:'2026-12-06T10:00:01.000Z'}].map(delta=>d.pedidoGateway(42,0,[1,2],'RAIO',{...origem,...delta}))
 ]){
  assert.equal(d.identidadeRetentativa(p,anterior).requestId,p.requestId);
  assert.notEqual(p.requestId,anterior.requestId);
 }
 assert.equal(d.identidadeRetentativa(novo()).origem.observadoEm,origem.observadoEm);
});

test('política classifica todos os códigos, separando erro permanente de recuperação',()=>{
 const grupos={sucesso:['Ok'],alternativa:['NoRoute','NoSegment'],'novo-intento':['Rede','Servidor','RespostaInvalida','ReplayIndisponivel','RequestIdConflitante','ContadorIndisponivel','Cancelada'],aguardar:['EmCurso','Limite','OrcamentoGlobal','SemGps'],contexto:['InvalidInput','TrechoLocal'],configuracao:['SemAcesso','Desativado'],revisao:['Revisao'],fim:['Orcamento']};
 for(const [politica,codigos] of Object.entries(grupos))for(const codigo of codigos)assert.equal(d.politicaDirecoes(codigo),politica,codigo);
});
