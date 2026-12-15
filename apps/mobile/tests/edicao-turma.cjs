const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness,nodes,find}=require('./helpers/excursoes.cjs');
const turma={id:14,nome:'Turma atual',turno:'Noite',capacidade:18,origemNome:'Garagem',origemLatitude:-8.2,origemLongitude:-35.8,destinoNome:'Campus',destinoLatitude:-8.3,destinoLongitude:-35.9};
const vagas=t=>({capacidade:t.capacidade,ocupados:16,disponiveis:t.capacidade-16,configurada:true});
function service({fail=false,change=false}={}){
 let atual={...turma},writes=[];
 const h=harness('src/services/edicaoTurma.ts',{extras:{'../config/api':{apiRequest:async(path,options)=>{
  writes.push({path,method:options.method,body:JSON.parse(options.body)});atual={...atual,...JSON.parse(options.body)};if(fail)throw Error('Resposta perdida');
 }},'./turmas':{buscarTurmaMotorista:async()=>change?{...atual,nome:'Outro aparelho'}:atual,consultarVagasTurma:async()=>vagas(atual),lerAssentos:s=>{if(!/^[1-9]\d*$/.test(s))throw Error('Assentos inválidos');return Number(s);}}}});
 return {...h.mod,writes};
}
test('edição inicia com os dados existentes e salva dados e pontos em um único PUT',async()=>{
 const s=service();const d=s.dadosEdicaoTurma(turma);
 assert.equal(d.nome,turma.nome);assert.equal(d.origem.nome,'Garagem');assert.equal(d.destino.latitude,-8.3);
 d.nome='Turma nova';d.destino={nome:'Campus novo',latitude:-8.31,longitude:-35.91};
 const result=await s.salvarEdicaoTurma('1','14',turma,d,()=>{});
 assert.equal(result.nome,'Turma nova');assert.equal(s.writes.length,1);
 assert.deepEqual(s.writes[0],{path:'/turmas/14',method:'PUT',body:{nome:'Turma nova',destinoNome:'Campus novo',destinoLatitude:-8.31,destinoLongitude:-35.91}});
});
test('edição sem alterações não grava; resposta perdida é reconciliada sem repetir PUT',async()=>{
 const s=service({fail:true}),d=s.dadosEdicaoTurma(turma);
 await s.salvarEdicaoTurma('1','14',turma,d,()=>{});assert.equal(s.writes.length,0);
 d.nome='Novo';await s.salvarEdicaoTurma('1','14',turma,d,()=>{});
 await s.salvarEdicaoTurma('1','14',turma,d,()=>{});assert.equal(s.writes.length,1);
});
test('ocupação, coordenadas, sessão e alterações concorrentes são verificadas antes de gravar',async()=>{
 const s=service({change:true}),d=s.dadosEdicaoTurma(turma);
 await assert.rejects(s.salvarEdicaoTurma('1','14',turma,{...d,capacidade:'15'},()=>{}),/passageiros aprovados/);
 await assert.rejects(s.salvarEdicaoTurma('1','14',turma,{...d,destino:null},()=>{}),/destino/);
 await assert.rejects(s.salvarEdicaoTurma('1','14',turma,d,()=>{throw Error('Sessão mudou');}),/Sessão mudou/);
 await assert.rejects(s.salvarEdicaoTurma('1','14',turma,{...d,nome:'Novo'},()=>{}),/outro aparelho/);
 assert.equal(s.writes.length,0);
});
test('edição usa três etapas, preserva pontos ao cancelar mapa e salva apenas na revisão',async()=>{
 let writes=0,exit=0,finish;
 const s=service();
 const h=harness('src/components/turmas/EditarTurma.tsx',{extras:{
  '../../services/edicaoTurma':{...s,salvarEdicaoTurma:async()=>{writes++;await new Promise(r=>finish=r);return turma;}},
  '../excursoes/ViagemUI':{PaginaViagem:'Page',ProgressoViagem:'Progress',CabecalhoViagem:'Heading',BlocoViagem:'Section',AtalhoViagem:'Shortcut',ActionButton:'Button',trip:{}},
  '../ui/Primitives':require('./helpers/ui.cjs'),
 }});
 const props={userId:'1',turma,ocupados:16,offline:false,alert:{alert(){}},onExit(){exit++;}};
 const tree=()=>h.render('FormularioEdicaoTurma',props);
 assert.equal(nodes(tree()).find(n=>n.props.label==='Nome da turma').props.value,'Turma atual');
 find(tree(),'Continuar').props.onPress();assert.equal(nodes(tree()).find(n=>n.type==='Progress').props.current,1);
 find(tree(),'Garagem').props.onPress();assert.ok(nodes(tree()).some(n=>n.type==='MapPicker'));nodes(tree()).find(n=>n.type==='Page').props.onBack();
 assert.ok(find(tree(),'Garagem'));assert.equal(writes,0);
 find(tree(),'Campus').props.onPress();nodes(tree()).find(n=>n.type==='MapPicker').props.onChange({nome:'Campus novo',latitude:-8.31,longitude:-35.91});find(tree(),'Usar este ponto').props.onPress();
 assert.ok(find(tree(),'Campus novo'));find(tree(),'Continuar').props.onPress();assert.equal(nodes(tree()).find(n=>n.type==='Progress').props.current,2);assert.equal(writes,0);
 const click=find(tree(),'Salvar alterações').props.onPress;click();click();await new Promise(setImmediate);assert.equal(writes,1);finish();await new Promise(setImmediate);assert.equal(exit,1);h.unmount();
});
