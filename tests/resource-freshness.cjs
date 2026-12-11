const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');

function harness(){
 const slots=[];let cursor=0,task,uid='25',generation=1,revision=0,now=1000;
 const react={
  useRef:v=>{const i=cursor++;return slots[i]??(slots[i]={current:v});},
  useState:v=>{const i=cursor++;if(!(i in slots))slots[i]=v;return [slots[i],x=>{slots[i]=typeof x==='function'?x(slots[i]):x;}];}
 };
 const exports={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/hooks/useRemoteResource.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
  {exports,JSON,Date:{now:()=>now},Error,require:name=>({
   react,'../contexts/AuthContext':{useAuth:()=>({user:{id:uid},sessionGeneration:generation})},
   './useFocusedPolling':{useFocusedPolling:fn=>{task=fn;}},'../config/api':{errorMessage:e=>e.message}
  })[name]});
 const render=()=>{cursor=0;return exports.useRemoteResource('avisos:'+revision,load,30000,'avisos',{trackFetching:true});};
 let load=async()=>({uid});
 return {render,run:signal=>task(signal),load:fn=>{load=fn;},now:n=>{now=n;},rev:()=>revision++,account:(id,gen)=>{uid=id;generation=gen;}};
}
test('timestamp pertence somente ao último sucesso, inclusive em erro e recarga',async()=>{
 const h=harness();
 assert.equal(h.render().lastUpdatedAt,null);
 await h.run(new AbortController().signal);
 assert.equal(h.render().lastUpdatedAt,1000);assert.equal(h.render().isRetained,false);
 h.rev();h.now(2000);h.load(async()=>{throw Error('Sem conexão');});
 assert.equal(h.render().isRetained,true);
 await h.run(new AbortController().signal);
 assert.equal(h.render().lastUpdatedAt,1000);assert.equal(h.render().data.uid,'25');assert.equal(h.render().error,'Sem conexão');
 h.load(async()=>({uid:'25',ok:true}));h.render();await h.run(new AbortController().signal);
 assert.equal(h.render().lastUpdatedAt,2000);assert.equal(h.render().isRetained,false);
 h.account('26',2);assert.equal(h.render().data,null);assert.equal(h.render().lastUpdatedAt,null);
 h.account('25',3);assert.equal(h.render().data,null);assert.equal(h.render().lastUpdatedAt,null);
});
test('cancelamento de atualização não confirma dados nem apaga a requisição seguinte',async()=>{
 const h=harness();h.render();await h.run(new AbortController().signal);
 let resolveOld,resolveNew;
 h.load(()=>new Promise(r=>{resolveOld=r;}));h.render();
 const old=new AbortController();const oldTask=h.run(old.signal);assert.equal(h.render().isFetching,true);
 old.abort();assert.equal(h.render().isFetching,false);assert.equal(h.render().lastUpdatedAt,1000);
 h.rev();h.now(3000);h.load(()=>new Promise(r=>{resolveNew=r;}));h.render();
 const current=new AbortController();const next=h.run(current.signal);assert.equal(h.render().isFetching,true);
 resolveOld({uid:'antigo'});await oldTask;assert.equal(h.render().isFetching,true);assert.equal(h.render().data.uid,'25');
 resolveNew({uid:'25',novo:true});await next;
 assert.equal(h.render().isFetching,false);assert.equal(h.render().lastUpdatedAt,3000);assert.equal(h.render().data.novo,true);
});
