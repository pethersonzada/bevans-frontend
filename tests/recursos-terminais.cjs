const {test}=require('node:test'),assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const firebase={uid:'a',getIdToken:async()=> 'token'};
function apiHarness(fetch){const auth={currentUser:firebase,authStateReady:async()=>{}};const api=load('src/config/api.ts',{'./config':{API_URL:'https://api.test'},'./firebase':{auth}},{fetch});return {auth,api};}
function remoteHarness(){
    let user={id:'a'},cursor=0,task,enabled;const cells=[];
    const react={useRef:v=>{const i=cursor++;return cells[i]??(cells[i]={current:v});},useState:v=>{const i=cursor++;if(!(i in cells))cells[i]=v;return [cells[i],n=>{cells[i]=typeof n==='function'?n(cells[i]):n;}];}};
    const hook=load('src/hooks/useRemoteResource.ts',{'react':react,'../contexts/AuthContext':{useAuth:()=>({user})},'./useFocusedPolling':(function(){return {useFocusedPolling:(fn,_interval,key)=>{task=fn;enabled=key;}};})(),'../config/api':{errorMessage:e=>e.message}});
    return {account:id=>{user={id};},render:(key,fn,options)=>{cursor=0;return hook.useRemoteResource(key,fn,1000,undefined,options);},run:()=>task(new AbortController().signal),enabled:()=>enabled};
}
test('404 terminal no polling invalida dados, preserva erro, deduplica eventos e bloqueia reload',async()=>{
    const h=remoteHarness(),a=defer(),b=defer();let calls=0,terminal=0;
    const {api}=apiHarness(async()=>Response.json({}));const error=new api.ResourceUnavailableError('turma','7',new api.ApiError('indisponível','http',404));
    const opts={terminal:e=>e instanceof api.ResourceUnavailableError,onTerminal:()=>terminal++};
    const fn=()=>{calls++;return calls===1?Promise.resolve('antigo'):calls===2?a.promise:b.promise;};
    h.render('7',fn,opts);await h.run();assert.equal(h.render('7',fn,opts).data,'antigo');
    const first=h.run(),second=h.run();a.reject(error);await first;b.reject(error);await second;
    const result=h.render('7',fn,opts);assert.equal(result.data,null);assert.equal(result.cause,error);assert.equal(result.terminal,true);assert.equal(terminal,1);assert.equal(h.enabled(),false);
    result.reload();h.render('7',fn,opts);await h.run();assert.equal(calls,3);
    h.render('8',async()=> 'outra',opts);await h.run();assert.equal(h.render('8',fn,opts).data,'outra');
});
test('troca A B A descarta 404 atrasado e resposta da geração anterior',async()=>{
    const h=remoteHarness(),a=defer(),b=defer();let terminal=0;
    const opts={terminal:e=>e.status===404,onTerminal:()=>terminal++};
    h.render('7',()=>a.promise,opts);const first=h.run();
    h.account('b');h.render('7',()=>b.promise,opts);const second=h.run();
    h.account('a');h.render('7',async()=> 'atual',opts);await h.run();
    a.reject(Object.assign(new Error('404'),{status:404}));b.resolve('conta b');await Promise.all([first,second]);
    assert.equal(h.render('7',async()=>null,opts).data,'atual');assert.equal(terminal,0);
});
test('404 não expira Firebase nem perde status HTTP; troca de conta invalida resposta',async()=>{
    const pending=defer();let calls=0,expired=0;
    const {auth,api}=apiHarness(async()=>++calls===1?Response.json({erro:'Recurso indisponível.'},{status:404}):pending.promise);
    api.onSessionExpired(()=>expired++);
    await assert.rejects(api.apiRequest('/turma'),e=>e instanceof api.ApiError&&e.status===404&&e.kind==='http');
    assert.equal(auth.currentUser,firebase);assert.equal(expired,0);
    const task=api.apiRequest('/turma');await new Promise(setImmediate);
    auth.currentUser={uid:'b',getIdToken:async()=> 'b'};pending.resolve(Response.json({erro:'antigo'},{status:404}));
    await assert.rejects(task,e=>e.kind==='session');assert.equal(expired,0);assert.equal(auth.currentUser.uid,'b');
});
test('SSE mantém 404 tipado para revalidação, sem confundir fallback válido',async()=>{
    const radar=load('src/services/radarEventos.ts',{});const error=Object.assign(new Error('404'),{status:404});const events=[];
    await assert.rejects(radar.consumirRadar(42,new AbortController().signal,async()=>{throw error;},async()=>{throw Object.assign(new Error('403'),{status:403});},v=>events.push(v)),e=>e===error);
    assert.equal(events.at(-1).estado,'INDISPONIVEL');
    await radar.consumirRadar(42,new AbortController().signal,async()=>{throw error;},async()=>({viagemId:42,estado:'ATIVA'}),v=>events.push(v));
    assert.equal(events.at(-1).estado,'ATIVA');
});

test('evento terminal nativo não atravessa identidade Firebase ou recurso observado',()=>{
    const {api,auth}=apiHarness(async()=>Response.json({}));const owner=auth.currentUser;let a=0,b=0;
    const offA=api.onResourceUnavailable(e=>{if(e.resourceId==='7')a++;});
    auth.currentUser={uid:'b',getIdToken:async()=> 'b'};const offB=api.onResourceUnavailable(e=>{if(e.resourceId==='8')b++;});
    const e=new api.ResourceUnavailableError('viagem','7',new api.ApiError('indisponível','http',404));
    api.notifyResourceUnavailable(owner,e);assert.equal(a,0);assert.equal(b,0);
    api.notifyResourceUnavailable(auth.currentUser,e);assert.equal(b,0);
    api.notifyResourceUnavailable(auth.currentUser,new api.ResourceUnavailableError('viagem','8'));assert.equal(b,1);offA();offB();
});

test('404 de registro isolado não invalida a viagem se as consultas autorizadas responderem',async()=>{
    const {api}=apiHarness(async()=>Response.json({status:'ATIVA',viagemId:42}));
    const service=load('src/services/operacoes.ts',{'../config/api':api,'./catalogo':{recursoId:Number}});
    const e=new api.ApiError('passageiro ausente','http',404);
    assert.equal(await service.confirmarIndisponibilidadeOperacao(e,'VIAGEM','42',true,undefined,'7'),e);
    assert.equal(await service.confirmarIndisponibilidadeOperacao(e,'EXCURSAO','42',true),e);
});
