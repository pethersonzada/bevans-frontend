import test from 'node:test';
import assert from 'node:assert/strict';
import {lerSnapshotWeb,calcularGatewayWeb,reconciliarPercursoWeb} from '../app/lib/gateway-web.mjs';
import {respostaDirections} from '../app/lib/directions-transport.mjs';
const point=(tipo,i)=>({tipo,paradaId:tipo==='PARADA'?i:null,nome:'Ponto '+i,latitude:-8,longitude:-35+i/1000,passageiros:[]});
const ctx={usuarioId:7,turmaId:41,viagemId:77,sentido:'IDA'};
const fixture=(n=3,concluidas=[])=>({roteiro:Array.from({length:n},(_,i)=>point(i===0?'ORIGEM':i===n-1?'DESTINO':'PARADA',i)),painel:{tipo:'VIAGEM',referenciaId:77,sentido:'IDA',ordemRevisao:2,modalidade:'PRIVADA',contadores:{esperados:0},registros:[]},paradasConcluidas:concluidas});
const signal=()=>new AbortController().signal;
const ok=(coordinates)=>Response.json({estado:'VIARIA',codigo:'Ok',revisao:2,consultasDirections:1,dados:{code:'Ok',waypoints:coordinates.map(location=>({location})),routes:[{geometry:{type:'LineString',coordinates},legs:coordinates.slice(1).map(()=>({steps:[],duration:20}))}]}});
test('snapshot transacional valida revisão, ordem e prefixo oficial',()=>{
 const snap=lerSnapshotWeb(fixture(),77,'IDA');assert.equal(snap.revisao,2);
 assert.throws(()=>lerSnapshotWeb({...fixture(),paradasConcluidas:['2:DESTINO:']},77,'IDA'),/conclusões/);
 assert.throws(()=>lerSnapshotWeb({...fixture(),painel:{...fixture().painel,ordemRevisao:-1}},77,'IDA'),/Revisão/);
 assert.throws(()=>lerSnapshotWeb(fixture(),78,'IDA'),/não corresponde/);
});
test('gateway usa janela pendente oficial e não repete coordenadas',async()=>{
 const snap=lerSnapshotWeb(fixture(4,['1:PARADA:1']),77,'IDA'),calls=[];
 const coords=[[-34.999,-8],[-34.998,-8],[-34.997,-8]];
 const result=await calcularGatewayWeb({snapshot:snap,contexto:ctx,uid:'fixture-gateway-1',signal:signal(),agora:100000,requisitar:async(path,options)=>{
  calls.push({path,body:JSON.parse(options.body)});
  return ok(coords);
 }});
 assert.equal(calls.length,1);assert.equal(calls[0].path,'/viagens/77/directions');assert.equal(calls[0].body.inicio,2);assert.equal(calls[0].body.fim,3);assert.equal(calls[0].body.revisao,2);assert.equal(calls[0].body.origem,undefined);assert.match(calls[0].body.requestId,/^[0-9a-f-]{36}$/);
 assert.equal(result.limiteAtual,1);assert.equal(result.pendentes,2);
});
test('não consulta gateway para roteiro encerrado',async()=>{
 let n=0;const requisitar=async()=>{n++;throw Error('indevido');};
 const snap=lerSnapshotWeb(fixture(2,['1:DESTINO:']),77,'IDA');
 await assert.rejects(calcularGatewayWeb({snapshot:snap,contexto:ctx,uid:'fixture-2',signal:signal(),requisitar}));
 assert.equal(n,0);
});
test('janelas sucessivas respeitam limite e prefixo oficial em roteiros longos',async()=>{
 for(const total of [1,24,25,50,125]){
  const original=lerSnapshotWeb(fixture(total+1),77,'IDA');
  const concluidas=[],consultados=[];
  let agora=100000;
  while(concluidas.length<total){
   const snap=lerSnapshotWeb(fixture(total+1,concluidas),77,'IDA');
   const inicio=concluidas.length+1,fim=Math.min(total,inicio+23);
   let chamadas=0;
   const result=await calcularGatewayWeb({snapshot:snap,contexto:ctx,uid:'fixture-extenso-'+total,signal:signal(),agora,requisitar:async(path,options)=>{
    chamadas++;
    const body=JSON.parse(options.body);
    assert.equal(path,'/viagens/77/directions');
    assert.equal(body.inicio,inicio);assert.equal(body.fim,fim);assert.equal(body.revisao,2);assert.equal(body.origem,undefined);
    const coords=snap.pontos.slice(inicio-1,fim+1).map(p=>[p.longitude,p.latitude]);
    return ok(coords);
   }});
   assert.equal(chamadas,1);
   assert.equal(result.pendentes,total-inicio+1);assert.equal(result.destinosJanela,fim-inicio+1);
   assert.equal(result.inicio,inicio);assert.equal(result.fim,fim);assert.equal(result.restantesAposJanela,total-fim);
   assert.deepEqual(snap.concluidas,concluidas); // A consulta não confirma parada.
   consultados.push(...Array.from({length:fim-inicio+1},(_,i)=>inicio+i));
   // O próximo snapshot simula exclusivamente confirmações oficiais.
   concluidas.push(...original.pontos.slice(inicio,fim+1).map(p=>p.chave));
   agora+=60000;
  }
  assert.deepEqual(consultados,Array.from({length:total},(_,i)=>i+1));
 }
});
test('falha na segunda janela não elimina conclusões oficiais nem autoriza outra janela',async()=>{
 const total=50,original=lerSnapshotWeb(fixture(total+1),77,'IDA');
 const concluidas=original.pontos.slice(1,25).map(p=>p.chave);
 const snap=lerSnapshotWeb(fixture(total+1,concluidas),77,'IDA');
 let chamadas=0;
 await assert.rejects(calcularGatewayWeb({snapshot:snap,contexto:ctx,uid:'fixture-falha-janela',signal:signal(),agora:100000,requisitar:async(_,options)=>{
  chamadas++;const body=JSON.parse(options.body);assert.equal(body.inicio,25);assert.equal(body.fim,48);
  return Response.json({estado:'LOCAL',codigo:'Revisao',revisao:3});
 }}),e=>e.codigo==='Revisao');
 assert.equal(chamadas,1);
 assert.deepEqual(snap.concluidas,concluidas);
 assert.equal(snap.pontos.length,51);
});
test('respeita revisão, orçamento e bloqueio de consulta concorrente',async()=>{
 const snap=lerSnapshotWeb(fixture(),77,'IDA');let calls=0,resolve;
 const requisitar=()=>{calls++;return new Promise(r=>{resolve=r;});};
 const args={snapshot:snap,contexto:ctx,uid:'fixture-3',signal:signal(),agora:100000,requisitar};
 const pending=calcularGatewayWeb(args);
 await assert.rejects(calcularGatewayWeb(args),e=>e.codigo==='EmCurso');
 resolve(Response.json({estado:'LOCAL',codigo:'Orcamento',revisao:2,retryAfterSegundos:20}));
 await assert.rejects(pending,e=>e.codigo==='Orcamento');
 await assert.rejects(calcularGatewayWeb({...args,agora:200000}),e=>e.codigo==='Orcamento');assert.equal(calls,1);
 await assert.rejects(calcularGatewayWeb({...args,uid:'fixture-4',requisitar:async()=>Response.json({estado:'LOCAL',codigo:'Revisao',revisao:3})}),e=>e.codigo==='Revisao');
});
test('transporte conserva HTTP e Retry-After sem reenviar POST',async()=>{
 process.env.NEXT_PUBLIC_BEVANS_API_URL='https://api.example.invalid';let calls=0;
 const resp=await respostaDirections('synthetic','/viagens/77/directions',{method:'POST',body:'{}',headers:{'Cache-Control':'no-store'},signal:signal()},async(url,options)=>{
  calls++;assert.equal(url,'https://api.example.invalid/viagens/77/directions');assert.equal(options.headers.get('Authorization'),'Bearer synthetic');assert.equal(options.redirect,'error');assert.equal(options.headers.has('Cache-Control'),false);return Response.json({message:'limit'},{status:429,headers:{'Retry-After':'12'}});
 });
 assert.equal(resp.status,429);assert.equal(resp.headers.get('Retry-After'),'12');assert.equal(calls,1);
 await assert.rejects(respostaDirections('synthetic','/execucoes-excursao/77/directions',{method:'POST'}));
});

import {criarOrientacaoWeb} from '../app/lib/orientacao-web.mjs';
import {selecionarManobra} from '../../../packages/navigation/direcoes.ts';
test('projeção, ETA e manobra não passam da primeira perna oficial',()=>{
 const geometria=[[-35,-8],[-34.999,-8],[-34.998,-8]];
 const manobras=[{instrucao:'Chegue à primeira parada',tipo:'arrive',coordenada:geometria[1],indiceRota:1},{instrucao:'Parada futura',tipo:'arrive',coordenada:geometria[2],indiceRota:2}];
 assert.equal(selecionarManobra(manobras,[0,110,220],0,1,20).instrucao,'Chegue à primeira parada');
 const web=criarOrientacaoWeb({geometria,limite:1,manobras,duracaoAtual:120});
 let confirmado=false;
 for(let i=0;i<12;i++){const timestamp=100000+i*1000;const x=web.processar({timestamp,coords:{latitude:-8,longitude:-35+i*0.00005,accuracy:5,speed:5,heading:90}},timestamp);if(x?.metros!==null&&x?.manobra){confirmado=true;assert.equal(x.manobra,manobras[0].instrucao);assert.ok(x.restante<112);assert.ok(x.etaMinutos<=2);}}
 assert.ok(confirmado);
});
test('consulta já cancelada não envia uma mutação',async()=>{
 const c=new AbortController();c.abort();let chamadas=0;
 await assert.rejects(calcularGatewayWeb({snapshot:lerSnapshotWeb(fixture(),77,'IDA'),contexto:ctx,uid:'fixture-cancelada',signal:c.signal,requisitar:async()=>{chamadas++;}}));
 assert.equal(chamadas,0);
});

// A geometria continua restrita ao sufixo reconhecido pelo backend.
test('conclusão oficial avança para outra perna sem chamar o gateway',async()=>{
 const total=50,anterior=lerSnapshotWeb(fixture(total+1),77,'IDA');
 let chamadas=0;
 const resultado=await calcularGatewayWeb({snapshot:anterior,contexto:ctx,uid:'fixture-progressao',signal:signal(),agora:100000,requisitar:async()=>{
  chamadas++;return ok(anterior.pontos.slice(0,25).map(p=>[p.longitude,p.latitude]));
 }});
 let percurso=resultado,snapshot=anterior;
 for(let i=1;i<24;i++){
  const novo=lerSnapshotWeb(fixture(total+1,anterior.pontos.slice(1,i+1).map(p=>p.chave)),77,'IDA');
  percurso=reconciliarPercursoWeb(ctx,percurso,snapshot,novo);
  assert.ok(percurso);assert.equal(percurso.inicioAtual,i);assert.equal(percurso.limiteAtual,i+1);
  assert.equal(percurso.duracaoAtual,20);assert.equal(percurso.pendentes,total-i);
  snapshot=novo;
 }
 assert.equal(chamadas,1);
 const fronteira=lerSnapshotWeb(fixture(total+1,anterior.pontos.slice(1,25).map(p=>p.chave)),77,'IDA');
 assert.equal(reconciliarPercursoWeb(ctx,percurso,snapshot,fronteira),null);
 assert.equal(reconciliarPercursoWeb(ctx,percurso,snapshot,{...snapshot,revisao:3}),null);
 assert.equal(reconciliarPercursoWeb(ctx,percurso,snapshot,anterior),null);
 assert.equal(reconciliarPercursoWeb(ctx,percurso,snapshot,snapshot,{ponto:{latitude:-9,longitude:-36},precisao:5}),null);
});
test('retentativa de rede mantém requestId e conta distinta não reutiliza identidade',async()=>{
 const snap=lerSnapshotWeb(fixture(),77,'IDA'),retentativa={},pedidos=[];
 const args={snapshot:snap,contexto:ctx,uid:'fixture-replay',signal:signal(),agora:100000,retentativa,requisitar:async(_,options)=>{
  pedidos.push(JSON.parse(options.body));throw Error('rede sintética');
 }};
 await assert.rejects(calcularGatewayWeb(args),e=>e.codigo==='Rede');
 await assert.rejects(calcularGatewayWeb({...args,agora:120000}),e=>e.codigo==='Rede');
 assert.deepEqual(pedidos[0],pedidos[1]);
 await assert.rejects(calcularGatewayWeb({...args,uid:'outra-conta',agora:140000}),e=>e.codigo==='Rede');
 assert.notEqual(pedidos[2].requestId,pedidos[1].requestId);
});
test('resposta tardia de sessão revogada não publica geometria',async()=>{
 const snap=lerSnapshotWeb(fixture(),77,'IDA');
 let liberar,vigente=true;
 const pending=calcularGatewayWeb({snapshot:snap,contexto:ctx,uid:'fixture-tardia',signal:signal(),agora:100000,vigente:()=>vigente,requisitar:()=>new Promise(resolve=>{liberar=resolve;})});
 vigente=false;liberar(ok(snap.pontos.map(p=>[p.longitude,p.latitude])));
 await assert.rejects(pending,/cancelada/);
});
test('orientação da perna seguinte limita ETA e manobra e expira GPS',()=>{
 const geometria=[[-35,-8],[-34.999,-8],[-34.998,-8]];
 const manobras=[{instrucao:'Primeira',tipo:'arrive',coordenada:geometria[1],indiceRota:1},{instrucao:'Segunda',tipo:'arrive',coordenada:geometria[2],indiceRota:2}];
 const web=criarOrientacaoWeb({geometria,inicio:1,limite:2,manobras,duracaoAtual:120});
 let confirmou=false;
 for(let i=0;i<12;i++){
  const timestamp=100000+i*1000;
  const x=web.processar({timestamp,coords:{latitude:-8,longitude:-34.999+i*0.00005,accuracy:5,speed:5,heading:90}},timestamp);
  if(x?.manobra){confirmou=true;assert.equal(x.manobra,'Segunda');assert.ok(x.etaMinutos<=2);assert.ok(x.restante<=112);}
 }
 assert.ok(confirmou);assert.equal(web.atual(116000),null);
});
