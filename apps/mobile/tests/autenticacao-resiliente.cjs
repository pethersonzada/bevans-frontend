const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load}=require('./helpers/roteiro.cjs');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const turn=()=>new Promise(setImmediate);
const unauthorized=()=>new Response('{}',{status:401});
function harness(fetch, refresh) {
    let observer,before,token='synthetic-old',forced=0,now=10000;
    const owner={uid:'a',getIdToken:async force=>{
        if(force){forced++;token=await refresh();}
        return token;
    }};
    const auth={currentUser:owner,authStateReady:async()=>{},beforeAuthStateChanged:fn=>{before=fn;},onAuthStateChanged:fn=>{observer=fn;}};
    const api=load('src/config/api.ts',{'./config':{API_URL:'https://example.test'},'./firebase':{auth}},
        {fetch,process:{env:{}},Date:{now:()=>now}});
    return {api,auth,owner,forced:()=>forced,advance:ms=>now+=ms,change:user=>{before(user);auth.currentUser=user;observer(user);}};
}
test('dez 401 concorrentes e resposta antiga atrasada compartilham exatamente um refresh',async()=>{
    const gate=deferred(),arrived=deferred(),late=deferred();let old=0,fresh=0;
    const h=harness(async(url,opts)=>{
        const token=opts.headers.get('Authorization');
        if(token==='Bearer synthetic-old'){if(++old===10)arrived.resolve();return url.endsWith('/late')?late.promise:unauthorized();}
        assert.equal(token,'Bearer synthetic-new');fresh++;return Response.json({ok:true});
    },()=>gate.promise);
    const tasks=Array.from({length:9},(_,i)=>h.api.apiRequest('/'+i));
    const delayed=h.api.apiRequest('/late');
    await arrived.promise;await turn();assert.equal(h.forced(),1);
    gate.resolve('synthetic-new');await Promise.all(tasks);
    late.resolve(unauthorized());assert.equal((await delayed).ok,true);
    assert.equal(h.forced(),1);assert.equal(old,10);assert.equal(fresh,10);
});
test('401 persistente tem limite de um retry, invalidação única e bloqueio de rede',async()=>{
    let calls=0,expired=0;const h=harness(async()=>{calls++;return unauthorized();},async()=> 'synthetic-new');
    h.api.onSessionExpired(()=>expired++);
    await assert.rejects(h.api.apiFetch('/a'),e=>e.kind==='session'&&e.status===401&&e.code==='auth/invalid-session');
    await assert.rejects(h.api.apiFetch('/b'),e=>e.kind==='session');
    assert.equal(calls,2);assert.equal(h.forced(),1);assert.equal(expired,1);
});
test('rede e Firebase indisponível não encerram sessão; cooldown compartilhado e recuperação',async()=>{
    for(const code of ['auth/network-request-failed','auth/internal-error']){
        let fail=true,expired=0,calls=0;
        const h=harness(async(_,o)=>{calls++;return o.headers.get('Authorization')==='Bearer synthetic-new'?Response.json({ok:true}):unauthorized();},
            async()=>{if(fail)throw Object.assign(Error('secret synthetic-old'),{code});return 'synthetic-new';});
        h.api.onSessionExpired(()=>expired++);
        const expected=code==='auth/network-request-failed'?'network':'firebase';
        await assert.rejects(h.api.apiFetch('/a'),e=>e.kind===expected&&!e.message.includes('synthetic'));
        await assert.rejects(h.api.apiFetch('/b'),e=>e.kind===expected);
        assert.equal(h.forced(),1);assert.equal(calls,1);assert.equal(expired,0);
        fail=false;h.advance(3001);assert.equal((await h.api.apiRequest('/a')).ok,true);
        assert.equal(h.forced(),2);assert.equal(expired,0);
    }
});
test('503, 403 e 404 são HTTP distintos sem refresh nem logout; rede de transporte também preserva sessão',async()=>{
    let status=503,expired=0;const h=harness(async()=>{if(!status)throw TypeError('offline');return new Response('{}',{status});},async()=>assert.fail('refresh indevido'));
    h.api.onSessionExpired(()=>expired++);
    for(const s of [503,403,404]){status=s;await assert.rejects(h.api.apiRequest('/a'),e=>e.kind==='http'&&e.status===s);}
    status=0;await assert.rejects(h.api.apiFetch('/a'),e=>e.kind==='network');assert.equal(expired,0);assert.equal(h.forced(),0);
});
test('logout e troca de conta durante refresh descartam o resultado e não enviam token antigo',async()=>{
    for(const action of ['logout','switch']){
        const gate=deferred(),started=deferred();const sent=[];let expired=0;
        const h=harness(async(_,o)=>{const token=o.headers.get('Authorization');sent.push(token);return token==='Bearer synthetic-old'?unauthorized():Response.json({ok:true});},()=>{started.resolve();return gate.promise;});
        h.api.onSessionExpired(()=>expired++);
        const request=h.api.apiFetch('/a');const rejected=assert.rejects(request,e=>e.kind==='session');
        await started.promise;
        if(action==='logout')h.api.beginApiLogout(h.owner);
        else h.change({uid:'b',getIdToken:async()=> 'synthetic-b'});
        await rejected;gate.resolve('synthetic-refresh-discarded');await turn();
        if(action==='switch')assert.equal((await h.api.apiRequest('/b')).ok,true);
        else await assert.rejects(h.api.apiFetch('/b'),e=>e.kind==='session');
        assert.deepEqual(sent,action==='switch'?['Bearer synthetic-old','Bearer synthetic-b']:['Bearer synthetic-old']);
        assert.equal(expired,0);
    }
});
test('resposta materializada da sessão antiga não pode ser lida pela conta seguinte',async()=>{
    const h=harness(async()=>Response.json({private:'a'}),async()=>assert.fail('refresh'));
    const response=await h.api.apiFetch('/a');h.change({uid:'b',getIdToken:async()=> 'synthetic-b'});
    await assert.rejects(h.api.readApiJson(response),e=>e.kind==='session');
});
test('mutação rejeitada não é repetida, consulta subsequente usa token renovado',async()=>{
    const sent=[];const h=harness(async(_,o)=>{sent.push([o.method||'GET',o.headers.get('Authorization')]);return o.method==='POST'?unauthorized():Response.json({ok:true});},async()=> 'synthetic-new');
    await assert.rejects(h.api.apiFetch('/write',{method:'POST',body:'{}'}),e=>e.code==='auth/retry-required');
    assert.equal(h.forced(),1);assert.equal(h.api.getApiDataRevision(),0);
    assert.equal((await h.api.apiRequest('/read')).ok,true);
    assert.deepEqual(sent,[['POST','Bearer synthetic-old'],['GET','Bearer synthetic-new']]);
});
test('revogação definitiva cancela a sessão e o SSE ativo sem fallback ou log de token',async()=>{
    const open=deferred(),read=deferred();let cancelled=0,fallback=0,gpsStopped=0;
    const h=harness(async(url)=>{if(url.endsWith('/radar'))fallback++;return unauthorized();},async()=>{throw Object.assign(Error('synthetic-secret'),{code:'auth/id-token-revoked'});});
    h.api.onSessionExpired(()=>gpsStopped++);
    const events=[];const radarEvents=load('src/services/radarEventos.ts',{});
    const stream=load('src/config/radarStream.ts',{'expo/fetch':{fetch:async(_,opts)=>{
        opts.signal.addEventListener('abort',()=>read.resolve({done:true}),{once:true});
        return {status:200,ok:true,headers:new Headers({'content-type':'text/event-stream'}),body:{getReader:()=>({read:()=>{open.resolve();return read.promise;},cancel:async()=>{cancelled++;}})}};
    }},'./api':h.api,'./config':{API_URL:'https://example.test'},'../services/radarEventos':radarEvents},{process:{env:{}},TextDecoder});
    const task=stream.acompanharRadar(42,new AbortController().signal,v=>events.push(v));
    await open.promise;
    await assert.rejects(h.api.apiFetch('/private'),e=>e.code==='auth/id-token-revoked'&&!e.message.includes('synthetic'));
    await task;assert.equal(cancelled,1);assert.equal(fallback,0);assert.equal(gpsStopped,1);assert.deepEqual(events,[]);
});
test('logout voluntário permite apenas revogação push com credencial já adquirida',async()=>{
    const sent=[];const h=harness(async(url,o)=>{sent.push([url,o.method||'GET',o.headers.get('Authorization')]);return new Response(null,{status:204});},async()=>assert.fail('refresh'));
    await h.api.apiFetch('/read');const revoke=h.api.beginApiLogout(h.owner);
    await assert.rejects(h.api.apiFetch('/private'),e=>e.kind==='session');
    await revoke('installation_123456789');
    h.change({uid:'b',getIdToken:async()=> 'synthetic-b'});
    await assert.rejects(revoke('installation_123456789'),e=>e.kind==='session');
    assert.equal(sent.length,2);assert.equal(sent[1][1],'DELETE');assert.equal(sent[1][2],'Bearer synthetic-old');
});
test('401 com motivo explícito diferencia token expirado e revogado',async()=>{
    let calls=0,expired=0;const h=harness(async()=>++calls===1?Response.json({codigo:'ID_TOKEN_EXPIRED'},{status:401}):Response.json({ok:true}),async()=> 'synthetic-new');
    h.api.onSessionExpired(()=>expired++);
    assert.equal((await h.api.apiRequest('/a')).ok,true);assert.equal(h.forced(),1);assert.equal(expired,0);
    const revoked=harness(async()=>Response.json({codigo:'ID_TOKEN_REVOKED',erro:'secret synthetic-old'},{status:401}),async()=>assert.fail('refresh de token revogado'));
    revoked.api.onSessionExpired(()=>expired++);
    await assert.rejects(revoked.api.apiFetch('/a'),e=>e.code==='auth/id-token-revoked'&&!e.message.includes('synthetic'));
    assert.equal(revoked.forced(),0);assert.equal(expired,1);
});
test('cancelamento de uma requisição não cancela refresh compartilhado por outra',async()=>{
    const gate=deferred(),arrived=deferred();let old=0;
    const h=harness(async(_,o)=>{if(o.headers.get('Authorization')==='Bearer synthetic-old'){if(++old===2)arrived.resolve();return unauthorized();}return Response.json({ok:true});},()=>gate.promise);
    const controller=new AbortController();
    const first=h.api.apiFetch('/a',{signal:controller.signal});const rejected=assert.rejects(first,e=>e.kind==='aborted');
    const second=h.api.apiRequest('/b');await arrived.promise;await turn();controller.abort();await rejected;
    gate.resolve('synthetic-new');assert.equal((await second).ok,true);assert.equal(h.forced(),1);
});
test('REST e handshake SSE com 401 compartilham a mesma renovação',async()=>{
    const gate=deferred(),arrived=deferred();let old=0,restCalls=0,streamCalls=0;
    const oldToken=()=>{if(++old===2)arrived.resolve();return unauthorized();};
    const h=harness(async(_,o)=>{restCalls++;return o.headers.get('Authorization')==='Bearer synthetic-old'?oldToken():Response.json({ok:true});},()=>gate.promise);
    const events=[];
    const stream=load('src/config/radarStream.ts',{'expo/fetch':{fetch:async(_,o)=>{
        streamCalls++;if(o.headers.get('Authorization')==='Bearer synthetic-old')return oldToken();
        assert.equal(o.headers.get('Authorization'),'Bearer synthetic-new');
        return new Response('event: localizacao\ndata: {"viagemId":42,"estado":"FINALIZADA"}\n\n',{headers:{'content-type':'text/event-stream'}});
    }},'./api':h.api,'./config':{API_URL:'https://example.test'},'../services/radarEventos':load('src/services/radarEventos.ts',{})},{process:{env:{}},TextDecoder});
    const rest=h.api.apiRequest('/rest'),sse=stream.acompanharRadar(42,new AbortController().signal,v=>events.push(v));
    await arrived.promise;await turn();assert.equal(h.forced(),1);gate.resolve('synthetic-new');
    assert.equal((await rest).ok,true);await sse;
    assert.equal(h.forced(),1);assert.equal(restCalls,2);assert.equal(streamCalls,2);assert.equal(events.at(-1).estado,'FINALIZADA');
});
test('A -> logout -> A não reabre a geração anterior, mesmo reutilizando o objeto Firebase',async()=>{
    const pending=deferred(),started=deferred();
    const h=harness(async()=>{started.resolve();return pending.promise;},async()=>assert.fail('refresh'));
    const old=h.api.apiFetch('/a');const rejected=assert.rejects(old,e=>e.kind==='session');
    await started.promise;const before=h.api.getApiSession();h.change(null);h.change(h.owner);
    assert.notEqual(h.api.getApiSession(),before);await rejected;pending.resolve(Response.json({secret:'old'}));await turn();
});
test('POST genérico com affectsData:false continua sem replay',async()=>{
    let calls=0;const h=harness(async()=>{calls++;return unauthorized();},async()=> 'synthetic-new');
    await assert.rejects(h.api.apiFetch('/generic',{method:'POST',affectsData:false,body:'{}'}),e=>e.code==='auth/retry-required');
    assert.equal(calls,1);assert.equal(h.forced(),1);
});

test('revogação push preserva transporte sem redirect ou cookies e não repete resultado incerto',async()=>{
 const sent=[];const h=harness(async(url,o)=>{sent.push({url,method:o.method,redirect:o.redirect,credentials:o.credentials,authorization:o.headers.get('Authorization')});return o.method==='DELETE'?new Response(null,{status:307,headers:{Location:'https://other.invalid'}}):Response.json({ok:true});},async()=>assert.fail('refresh'));
 await h.api.apiFetch('/read');const revoke=h.api.beginApiLogout(h.owner);
 await assert.rejects(revoke('installation_123456789'),/Redirecionamento/);await assert.rejects(revoke('installation_123456789'),e=>e.kind==='session');
 assert.equal(sent.length,2);assert.equal(sent[1].redirect,'error');assert.equal(sent[1].credentials,'omit');assert.equal(sent[1].authorization,'Bearer synthetic-old');
});
