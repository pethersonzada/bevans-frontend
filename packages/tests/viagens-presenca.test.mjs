import test from 'node:test';
import assert from 'node:assert/strict';
import {criarViagens} from '../operations/viagens/index.ts';
import {criarPresenca,validarConfirmacao,PresencaIndeterminadaError} from '../operations/presenca/index.ts';
const active={status:'ATIVA',viagemId:9,modalidade:'PRIVADA',sentido:'VOLTA'};
const done={status:'INATIVA',estado:'FINALIZADA',ultimaViagemId:9};
test('encerramento vinculado rejeita execução trocada e não escreve',async()=>{
 let writes=0;const v=criarViagens(async()=>({...active,viagemId:10}),async()=>{writes++});
 await assert.rejects(v.encerrarViagemConferida(2,9),/Outra viagem/);assert.equal(writes,0);
});
test('encerramento confirma identidade, reconcilia resposta perdida, não repete POST',async()=>{
 let state=active,writes=0;const finished=[];
 const v=criarViagens(async()=>state,async(path,options)=>{writes++;assert.equal(path,'/rota/encerrar?turmaId=2&viagemId=9');assert.equal(options.method,'POST');state=done;throw Error('timeout');},id=>finished.push(id));
 await v.encerrarViagemConferida(2,9);await v.encerrarViagemConferida(2,9);
 assert.equal(writes,1);assert.deepEqual(finished,[9,9]);
});
test('ida privada usa conclusão oficial e recusa confirmação de outra viagem',async()=>{
 let state={...active,sentido:'IDA'};let writes=0;
 const v=criarViagens(async()=>state,async(path)=>{writes++;assert.equal(path,'/operacoes/VIAGEM/9/concluir-ida');state={...done,ultimaViagemId:10};});
 await assert.rejects(v.encerrarViagemConferida(2,9,true),/não|ativa/);assert.equal(writes,1);
});
test('presença reconcilia timeout e exige endereços IDA/VOLTA correspondentes',async()=>{
 let writes=0;
 const dto={status:'AMBOS',enderecoIda:{id:5},enderecoVolta:{id:6}};
 const p=criarPresenca(async()=>dto,async(path)=>{writes++;assert.equal(path,'/rota/confirmar?usuarioId=3&turmaId=2&status=AMBOS&enderecoIda=5&enderecoVolta=6');throw Object.assign(Error('timeout'),{kind:'timeout'});});
 assert.deepEqual(await p.salvarPresencaPassageiro('3',2,'AMBOS',5,6),dto);assert.equal(writes,1);
 const different=criarPresenca(async()=>({...dto,enderecoVolta:{id:8}}),async()=>{});
 await assert.rejects(different.salvarPresencaPassageiro('3',2,'AMBOS',5,6),/diferente/);
});
test('presença ausente exige DTO explícito e leitura indisponível não vira sucesso',async()=>{
 assert.equal(validarConfirmacao({status:'',enderecoIda:null,enderecoVolta:null}),null);
 for(const invalid of [null,{},[],{status:''}])assert.throws(()=>validarConfirmacao(invalid),/formato válido/);
 const p=criarPresenca(async()=>{throw Error('indisponível')},async()=>{});
 await assert.rejects(p.salvarPresencaPassageiro('3',2,'LIMPAR'),PresencaIndeterminadaError);
});

test('transições conflitantes compartilham a trava de turma, sem bloquear leitura',async()=>{
 let state=active,release;const writes=[];
 const v=criarViagens(async()=>state,async(path)=>{writes.push(path);await new Promise(r=>release=r);state=done;});
 const end=v.encerrarViagemConferida(2,9);
 await assert.rejects(v.cancelarViagemConferida(2,9),/andamento/);
 await assert.rejects(v.reiniciarViagem(2,'IDA',9),/andamento/);
 await assert.rejects(v.iniciarViagem(2,'IDA'),/andamento/);
 assert.equal((await v.consultarEstadoViagem(2)).viagemId,9);
 release();await end;assert.equal(writes.length,1);
});
test('troca de sessão durante encerramento não consulta nem inicia com a nova conta',async()=>{
 let scope={},state=active,release;const writes=[],finished=[];
 const v=criarViagens(async path=>path.startsWith('/operacoes')?{contadores:{naVan:0}}:state,async path=>{writes.push(path);await new Promise(r=>release=r);state=done;},id=>finished.push(id),()=>scope);
 const pending=v.reiniciarViagem(2,'IDA',9);
 while(!release)await new Promise(r=>setImmediate(r));
 scope={};release();await assert.rejects(pending,/substituição|sessão/);
 assert.equal(writes.length,1);assert.deepEqual(finished,[]);
});
test('outra execução surgindo antes da nova partida bloqueia o POST',async()=>{
 let state=active;const writes=[];
 const v=criarViagens(async path=>path.startsWith('/operacoes')?{contadores:{naVan:0}}:state,async path=>{writes.push(path);state=done;},()=>{state={...active,viagemId:10};});
 await assert.rejects(v.reiniciarViagem(2,'IDA',9),e=>e.anteriorEncerrada===true&&e.estado.viagemId===10);
 assert.equal(writes.length,1);
});
test('substituição não reaproveita publicação pública como viagem privada',async()=>{
 let writes=0;const v=criarViagens(async()=>({...active,modalidade:'PUBLICA'}),async()=>{writes++});
 await assert.rejects(v.reiniciarViagem(2,'IDA',9));assert.equal(writes,0);
});
