const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./helpers/excursoes.cjs');
function setup(status=200,payload=[]){
 const calls=[];
 const mod=harness('src/services/historicoTurma.ts',{extras:{'../config/api':{
    apiFetch:async(path,opts)=>{calls.push([path,opts]);return {status,ok:status===200};},
    readApiJson:async()=>payload,readApiError:async()=>Error('HTTP '+status)
 }}}).mod;
 return {mod,calls};
}
const r=(viagemId)=>({viagemId,sentido:'IDA',modalidade:'PRIVADA',status:'FINALIZADA',dataCriacao:'2026-12-11T10:25:00',estadoPassageiro:'DESEMBARCADO'});
test('histórico usa cursor oficial e conserva o sinal de cancelamento',async()=>{
 const h=setup(200,[r(9),r(4)]),signal=new AbortController().signal;
 const p=await h.mod.consultarHistoricoTurma(14,10,signal);
 assert.equal(h.calls[0][0],'/turmas/14/historico?antes=10');assert.equal(h.calls[0][1].signal,signal);
 assert.equal(p.registros.length,2);assert.equal(h.mod.dataRegistroHistorico(r(9).dataCriacao),'11/12/2026 às 10:25');
 assert.equal(h.mod.rotuloHistoricoPassageiro('DESEMBARCADO'),'Desembarque registrado');
});
test('histórico não distingue ausência de viagens de acesso indisponível',async()=>{
 const h=setup(404);const p=await h.mod.consultarHistoricoTurma(14,null);
 assert.equal(p.indisponivel,true);assert.equal(p.registros.length,0);
 await assert.rejects(setup(403).mod.consultarHistoricoTurma(14,null),/403/);
});
test('histórico rejeita cursor inválido, ordenação incorreta e viagem não finalizada',async()=>{
 for(const payload of [null,[r(10)],[r(8),r(8)],[{...r(9),status:'ATIVA'}]])await assert.rejects(setup(200,payload).mod.consultarHistoricoTurma(14,10),/inválido/);
 const h=setup();await assert.rejects(h.mod.consultarHistoricoTurma(-1,null));await assert.rejects(h.mod.consultarHistoricoTurma(14,0));assert.equal(h.calls.length,0);
});
