import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ep} from '../app/lib/bevans-api.mjs';
import {carregarCentralNotificacoes,lerPaginaNotificacoes} from '../app/lib/notificacoes-web.mjs';

test('central navega pelos 45 avisos e consulta a contagem oficial',async()=>{
 const itens=Array.from({length:45},(_,i)=>({id:45-i,tipo:'VIAGEM_INICIADA',contextoTipo:'VIAGEM',contextoId:7,titulo:'Aviso',mensagem:'Mensagem',criadaEm:'2026-12-14T12:00:00Z',lidaEm:null}));
 const api=async(path)=>{
  if(path===ep.notificacoesNaoLidas)return 23;
  const n=Number(new URL('https://example.test'+path).searchParams.get('pagina'));
  return {content:itens.slice(n*20,n*20+20),number:n,totalPages:3,totalElements:45};
 };
 const paginas=await Promise.all([0,1,2].map(n=>carregarCentralNotificacoes(api,n)));
 assert.deepEqual(paginas.flatMap(p=>p.itens),itens);
 assert.equal(paginas[2].naoLidas,23);
 assert.equal(paginas[2].totalPaginas,3);
});

test('limpeza externa reposiciona página extinta sem exibir dados antigos',async()=>{
 const chamadas=[];
 const signal=new AbortController().signal;
 const api=async(path,options)=>{
  assert.equal(options.signal,signal);
  chamadas.push(path);
  if(path===ep.notificacoesNaoLidas)return 0;
  const n=Number(new URL('https://example.test'+path).searchParams.get('pagina'));
  return {content:[],number:n,totalPages:0,totalElements:0};
 };
 const r=await carregarCentralNotificacoes(api,2,signal);
 assert.equal(r.pagina,0);
 assert.deepEqual(r.itens,[]);
 assert.ok(chamadas.includes(ep.notificacoesPagina(0)));
});

test('contratos de leitura coletiva e limpeza preservam os endpoints oficiais',()=>{
 assert.equal(ep.notificacoesLerTodas,'/notificacoes/leitura');
 assert.equal(ep.notificacoesLimpar,'/notificacoes');
 assert.equal(ep.notificacaoLida(7),'/notificacoes/7/leitura');
 assert.throws(()=>ep.notificacoesPagina(-1));
 assert.throws(()=>ep.notificacoesPagina('1'));
 assert.throws(()=>lerPaginaNotificacoes({content:[],number:1,totalPages:2,totalElements:22},0));
 assert.throws(()=>lerPaginaNotificacoes({content:[{id:0}],number:0,totalPages:1,totalElements:1},0));
});
