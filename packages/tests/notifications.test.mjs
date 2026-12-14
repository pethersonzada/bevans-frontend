import test from 'node:test';
import assert from 'node:assert/strict';
import {endpointsNotificacoes as ep,parsePaginaNotificacoes,parseContagemNotificacoes,parsePreferenciasNotificacao,carregarCentralNotificacoes,tituloEvento} from '../notifications/index.ts';
const aviso={id:7,tipo:'NOVA_SOLICITACAO',contextoTipo:'EMBARQUE',contextoId:12,titulo:'Aviso',mensagem:'Mensagem',criadaEm:'2026-12-14T12:00:00Z',lidaEm:null};
test('contrato Spring e legado, deduplicação e tipo operacional',()=>{
 const page=parsePaginaNotificacoes({content:[aviso,aviso],number:0,totalPages:1,totalElements:1},0);
 assert.deepEqual(page.itens,[aviso]);
 assert.deepEqual(parsePaginaNotificacoes({itens:[aviso],pagina:0,totalPaginas:1,total:1},0),page);
 assert.equal(tituloEvento(aviso),'Novo pedido de embarque');
 for(const patch of [{id:0},{contextoId:0},{criadaEm:'inválida'},{lidaEm:'inválida'}])assert.throws(()=>parsePaginaNotificacoes({content:[{...aviso,...patch}],number:0,totalPages:1,totalElements:1},0));
 assert.throws(()=>parsePaginaNotificacoes({content:[],number:1,totalPages:1,totalElements:0},0));
 for(const n of [null,-1,1.5,'2'])assert.throws(()=>parseContagemNotificacoes(n));
 assert.equal(parseContagemNotificacoes(2),2);
 assert.throws(()=>parsePreferenciasNotificacao({pushOperacional:true}));
 assert.deepEqual(parsePreferenciasNotificacao({pushOperacional:true,pushInformativo:false}),{pushOperacional:true,pushInformativo:false});
 assert.equal(ep.ler(7),'/notificacoes/7/leitura');
 assert.throws(()=>ep.ler('../7'));
 assert.throws(()=>ep.pagina(-1));
});
test('reconciliação de página após limpeza usa estado oficial e sinal da conta',async()=>{
 const controller=new AbortController(),calls=[];
 const api=async(path,{signal})=>{assert.equal(signal,controller.signal);calls.push(path);if(path===ep.naoLidas)return 0;return {content:[],number:Number(new URL('https://fixture.invalid'+path).searchParams.get('pagina')),totalPages:0,totalElements:0};};
 assert.deepEqual(await carregarCentralNotificacoes(api,2,controller.signal),{itens:[],pagina:0,totalPaginas:0,total:0,naoLidas:0});
 assert.deepEqual(calls,[ep.pagina(2),ep.naoLidas,ep.pagina(0)]);
});
test('resposta atrasada de conta cancelada não é entregue',async()=>{
 const controller=new AbortController();let liberar;
 const pending=new Promise(r=>{liberar=r;});
 const result=carregarCentralNotificacoes(async path=>{await pending;return path===ep.naoLidas?1:{content:[aviso],number:0,totalPages:1,totalElements:1};},0,controller.signal);
 controller.abort();liberar();await assert.rejects(result,/cancelada/);
});

test('destinos autorizados preservam tipo e referência, recusam avisos antigos e cancelados',async()=>{
 const {resolverDestinoNotificacao,notificacaoTemDestino}=await import('../notifications/index.ts');
 const aviso={id:2,tipo:'VIAGEM_INICIADA',contextoTipo:'VIAGEM',contextoId:9,titulo:'Aviso',mensagem:'Mensagem',criadaEm:'2026-12-14T12:00:00Z',lidaEm:null};
 const calls=[];
 const api=async(path)=>{calls.push(path);return {tipo:'VIAGEM',referenciaId:9};};
 assert.deepEqual(await resolverDestinoNotificacao(api,aviso,true,3),{area:'operacao',contexto:'VIAGEM',id:9,tipo:'VIAGEM'});
 assert.deepEqual(calls,['/operacoes/VIAGEM/9']);
 await assert.rejects(resolverDestinoNotificacao(async()=>({tipo:'VIAGEM',referenciaId:8}),aviso,true,3),/outra operação/);
 await assert.rejects(resolverDestinoNotificacao(async()=>{throw Object.assign(Error('removido'),{status:404});},aviso,false,3),/removido/);
 const controller=new AbortController();let liberar;
 const p=resolverDestinoNotificacao(()=>new Promise(r=>{liberar=r;}),aviso,true,3,controller.signal);controller.abort();liberar({tipo:'VIAGEM',referenciaId:9});await assert.rejects(p,/cancelada/);
 assert.equal(notificacaoTemDestino({...aviso,contextoTipo:'ANTIGO'},true),false);
 assert.equal(notificacaoTemDestino({...aviso,contextoTipo:'EXCURSAO'},false),false);
});
