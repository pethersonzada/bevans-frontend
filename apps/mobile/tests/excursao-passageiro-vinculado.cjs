
const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness,find,nodes}=require('./helpers/excursoes.cjs');
const flush=()=>new Promise(r=>setImmediate(r));
test('operação vinculada no Android confirma versão, recarrega e impede alerta de outra sessão',async()=>{
 let reg={id:31,inscricaoId:21,estado:'AGUARDANDO',versao:0},confirm,calls=[],reloads=0;
 const list=[{execucaoId:9,sentido:'IDA',estado:'EM_ANDAMENTO',iniciadaEm:'2026-12-14T12:00:00Z',finalizadaEm:null}];
 const h=harness('src/components/excursoes/OperacaoPassageiroVinculado.tsx',{
  user:{id:'8',tipo:'PASSAGEIRO'},
  resources:key=>({data:key=== 'excursao-execucoes:21'?list:key==='excursao-registro:21:9'?reg:key==='excursao-historico:21:9'?[]:null,error:'',reload(){reloads++;}}),
  extras:{'../../contexts/AppAlertContext':{useAppAlert:()=>({alert:(_title,_msg,buttons)=>{confirm=buttons.find(b=>b.text==='Confirmar').onPress;}})},'../../config/api':{apiRequest:async(path,opts)=>{calls.push({path,body:JSON.parse(opts.body)});reg={...reg,estado:calls.at(-1).body.estado,versao:reg.versao+1};return reg;}}}
 });
 const props={inscricaoId:21,offline:false};
 let tree=h.render('OperacaoPassageiroVinculado',props);find(tree,'Ida · EM_ANDAMENTO').props.onPress();
 tree=h.render('OperacaoPassageiroVinculado',props);find(tree,'Confirmar: Embarcado').props.onPress();confirm();await flush();
 assert.equal(calls.length,1);assert.deepEqual(calls[0],{path:'/operacoes/EXCURSAO/9/minha/estado',body:{estado:'EMBARCADO',versao:0,correcao:false}});
 assert.ok(reloads>=3);
 tree=h.render('OperacaoPassageiroVinculado',props);find(tree,'Confirmar: Desembarcado').props.onPress();confirm();await flush();
 assert.equal(calls[1].body.versao,1);assert.equal(calls[1].body.estado,'DESEMBARCADO');
 reg={...reg,estado:'AGUARDANDO'};tree=h.render('OperacaoPassageiroVinculado',props);find(tree,'Confirmar: Embarcado').props.onPress();
 h.firebase.currentUser={uid:'outra-conta'};confirm();await flush();assert.equal(calls.length,2);
 h.unmount();
});
