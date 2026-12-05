const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./helpers/excursoes.cjs');
const tick=()=>new Promise(setImmediate);
const filtros=cidade=>({cidade,destino:'',categoria:'',somenteFavoritas:false});
const item=id=>({id,nome:'Rota '+id});
function fixture(){
 const m=harness('src/services/buscaCatalogo.ts').mod, requests=[],states=[],timers=[];
 const controller=m.criarBuscaCatalogo((f,cursor,signal)=>new Promise((resolve,reject)=>requests.push({f,cursor,signal,resolve,reject})),s=>states.push(s),(fn,ms)=>{const t={fn,ms,cancelled:false};timers.push(t);return()=>{t.cancelled=true;};});
 return {controller,requests,states,timers,run:()=>{for(const t of timers.splice(0))if(!t.cancelled)t.fn();},state:()=>states.at(-1)};
}
test('debounce 350ms coalesce mudanças e aborta imediatamente, ignorando resposta antiga',async()=>{
 const f=fixture();f.controller.pesquisar(filtros('R'),'R');f.controller.pesquisar(filtros('Re'),'Re');f.controller.pesquisar(filtros('Recife'),'Recife');
 assert.equal(f.requests.length,0);assert.ok(f.timers.every(t=>t.ms===350));f.run();assert.equal(f.requests.length,1);
 f.controller.pesquisar(filtros('Recife'),'Recife');f.run();assert.equal(f.requests.length,1);
 f.controller.pesquisar(filtros('Olinda'),'Olinda');assert.equal(f.requests[0].signal.aborted,true);
 f.run();f.requests[1].resolve({itens:[item(20)],proximoCursor:null});await tick();
 f.requests[0].resolve({itens:[item(10)],proximoCursor:null});await tick();
 assert.equal(f.state().chave,'Olinda');assert.equal(f.state().itens[0].id,20);
});
test('cursor carrega uma página por vez, mantém itens no erro e permite retry explícito',async()=>{
 const f=fixture();f.controller.pesquisar(filtros('Recife'),'Recife',true);assert.equal(f.requests.length,1);
 f.requests[0].resolve({itens:[item(1)],proximoCursor:1});await tick();
 f.controller.carregarMais();f.controller.carregarMais();assert.equal(f.requests.length,2);assert.equal(f.requests[1].cursor,1);
 f.requests[1].reject(Error('Falha'));await tick();assert.equal(f.state().itens[0].id,1);assert.equal(f.state().erroMais,'Falha');
 f.controller.carregarMais();assert.equal(f.requests.length,2);f.controller.carregarMais(true);assert.equal(f.requests.length,3);
 f.requests[2].resolve({itens:[item(2)],proximoCursor:null});await tick();assert.deepEqual(Array.from(f.state().itens,x=>x.id),[1,2]);
 f.controller.carregarMais();assert.equal(f.requests.length,3);
 f.controller.atualizar();assert.equal(f.requests.length,4);assert.equal(f.requests[3].cursor,null);
 f.controller.cancelar();assert.equal(f.requests[3].signal.aborted,true);const count=f.states.length;
 f.requests[3].resolve({itens:[item(3)],proximoCursor:null});await tick();assert.equal(f.states.length,count);
});
test('pesquisa explícita antecipa debounce sem duplicar chamadas já iniciadas',()=>{
 const f=fixture();f.controller.pesquisar(filtros('Recife'),'Recife');f.controller.pesquisar(filtros('Recife'),'Recife',true);f.run();assert.equal(f.requests.length,1);
 f.controller.pesquisar(filtros('Recife'),'Recife',true);assert.equal(f.requests.length,1);f.controller.cancelar();
});

test('retorno ao foco atualiza somente a primeira página e preserva paginação acumulada',async()=>{
 const f=fixture(), filtro=filtros('Recife');
 f.controller.retomar(filtro,'Recife');f.run();
 f.requests[0].resolve({itens:[item(1)],proximoCursor:1});await tick();
 f.controller.suspender();f.controller.retomar(filtro,'Recife');
 assert.equal(f.requests.length,2);assert.equal(f.requests[1].cursor,null);
 f.requests[1].resolve({itens:[item(1)],proximoCursor:1});await tick();
 f.controller.carregarMais();f.requests[2].resolve({itens:[item(2)],proximoCursor:2});await tick();
 f.controller.carregarMais();assert.equal(f.requests[3].cursor,2);
 f.controller.suspender();assert.equal(f.requests[3].signal.aborted,true);
 f.controller.retomar(filtro,'Recife');assert.equal(f.requests.length,4);
 f.requests[3].resolve({itens:[item(999)],proximoCursor:null});await tick();
 assert.deepEqual(Array.from(f.state().itens,x=>x.id),[1,2]);
 f.controller.carregarMais();assert.equal(f.requests[4].cursor,2);
 f.requests[4].resolve({itens:[item(3)],proximoCursor:null});await tick();
 assert.deepEqual(Array.from(f.state().itens,x=>x.id),[1,2,3]);
 f.controller.suspender();f.controller.retomar(filtros('Olinda'),'Olinda');f.run();
 assert.equal(f.requests[5].cursor,null);assert.equal(f.requests[5].f.cidade,'Olinda');
});
test('retorno ao foco reinicia primeira consulta interrompida e ignora resposta tardia',async()=>{
 const f=fixture(), filtro=filtros('Recife');
 f.controller.retomar(filtro,'Recife');f.run();f.controller.suspender();
 assert.equal(f.requests[0].signal.aborted,true);
 f.controller.retomar(filtro,'Recife');f.run();assert.equal(f.requests.length,2);
 f.requests[1].resolve({itens:[item(2)],proximoCursor:null});await tick();
 f.requests[0].resolve({itens:[item(1)],proximoCursor:null});await tick();
 assert.deepEqual(Array.from(f.state().itens,x=>x.id),[2]);
});
