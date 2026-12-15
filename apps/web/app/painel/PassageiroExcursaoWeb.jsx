'use client';
import {useEffect,useRef,useState} from 'react';
import {criarExcursoesPassageiro,criarOperacaoExcursaoPassageiro,destinosIndividuais} from '../../../../packages/operations/excursoes/passageiro.ts';
const rotulos={AGUARDANDO:'Aguardando',EMBARCADO:'Embarcado',NAO_EMBARCOU:'Não embarcou',DESEMBARCADO:'Desembarcado'};
function Operacao({api,id}){
 const service=criarOperacaoExcursaoPassageiro(api,id);
 const [lista,setLista]=useState(null),[item,setItem]=useState(null),[registro,setRegistro]=useState(null),[historico,setHistorico]=useState(null),[busy,setBusy]=useState(false),[aviso,setAviso]=useState('');
 const pending=useRef(null),vivo=useRef(true);
 useEffect(()=>{vivo.current=true;return()=>{vivo.current=false;pending.current?.abort();pending.current=null;};},[api,id]);
 async function executar(fn){
  if(pending.current)return;
  const c=new AbortController();pending.current=c;setBusy(true);setAviso('');
  const vigente=()=>vivo.current&&!c.signal.aborted&&pending.current===c;
  try{await fn(c.signal,vigente);}catch{if(vigente())setAviso('Consulta ou alteração não confirmada. Atualize antes de repetir.');}
  finally{if(vigente()){pending.current=null;setBusy(false);}}
 }
 function listar(){void executar(async(s,ok)=>{setLista(null);setItem(null);setRegistro(null);setHistorico(null);const l=await service.listar(s);if(ok())setLista(l);});}
 function consultar(x){void executar(async(s,ok)=>{setItem(null);setRegistro(null);setHistorico(null);const r=await service.consultar(x.execucaoId,s);if(ok()){setItem(x);setRegistro(r);}});}
 function historia(){if(!item)return;void executar(async(s,ok)=>{setHistorico(null);const r=await service.historico(item.execucaoId,s);if(ok())setHistorico(r);});}
 function alterar(estado){
  if(!item||!registro||item.estado!=='EM_ANDAMENTO'||!window.confirm('Confirmar '+rotulos[estado]+'?'))return;
  const r=registro,x=item;
  void executar(async(s,ok)=>{setRegistro(null);setHistorico(null);const novo=await service.alterar(x.execucaoId,r,estado,s);if(ok()){setRegistro(novo);setAviso('Alteração confirmada pelo servidor.');}});
 }
 return <section className="be-card">
  <h3>Meu embarque e histórico</h3>
  <button type="button" className="be-btn" disabled={busy} onClick={listar}>Consultar minhas execuções</button>
  {lista?.length===0&&<p>Nenhuma execução disponível para esta inscrição.</p>}
  {lista?.map(x=><button key={x.execucaoId} type="button" className="be-btn" disabled={busy} onClick={()=>consultar(x)}>{x.sentido==='IDA'?'Ida':'Volta'} · {x.estado}</button>)}
  {item&&<><button type="button" className="be-btn" disabled={busy} onClick={()=>consultar(item)}>Atualizar meu estado</button>
   {registro&&<><p>Meu estado: {rotulos[registro.estado]}</p>
    {item.estado==='EM_ANDAMENTO'&&destinosIndividuais(registro.estado).map(e=><button key={e} type="button" className="be-btn" disabled={busy} onClick={()=>alterar(e)}>Confirmar: {rotulos[e]}</button>)}
    <button type="button" className="be-btn" disabled={busy} onClick={historia}>Meu histórico</button></>}
  </>}
  {historico&&(!historico.length?<p>Nenhum evento registrado.</p>:<ol>{historico.map(e=><li key={e.id}>{rotulos[e.novo]} · {new Date(e.criadoEm).toLocaleString('pt-BR')}{e.correcao?' · Correção auditada':''}</li>)}</ol>)}
  {aviso&&<p role="status">{aviso}</p>}
 </section>;
}
export default function PassageiroExcursaoWeb({api}){
 const [pagina,setPagina]=useState(0),[resultado,setResultado]=useState(null),[selecao,setSelecao]=useState(null),[rev,setRev]=useState(0);
 const [form,setForm]=useState(null),[status,setStatus]=useState(null);
 const pedido=useRef(null);
 const credencial=form?.api===api?form.valor:'';
 const mensagem=status?.api===api?status.texto:'';
 const vinculando=status?.api===api&&status.busy===true;
 useEffect(()=>()=>{pedido.current?.abort();pedido.current=null;},[api]);
 async function vincular(e){
  e.preventDefault();if(pedido.current||!credencial.trim())return;
  const c=new AbortController();pedido.current=c;setStatus({api,busy:true,texto:''});
  try{await criarExcursoesPassageiro(api).vincular(credencial,c.signal);
   if(!c.signal.aborted&&pedido.current===c){setForm({api,valor:''});setStatus({api,busy:false,texto:'Vínculo registrado. Consulte a lista atualizada.'});setRev(v=>v+1);}
  }catch{if(!c.signal.aborted&&pedido.current===c){setStatus({api,busy:false,texto:'Vínculo não confirmado. Consulte a lista antes de repetir.'});setRev(v=>v+1);}}
  finally{if(pedido.current===c)pedido.current=null;}
 }
 const atual=resultado?.api===api&&resultado?.pagina===pagina&&resultado?.rev===rev?resultado:null;
 const dados=atual?.dados??null,erro=atual?.erro??'',id=selecao?.resultado===atual?selecao.id:null;
 useEffect(()=>{const c=new AbortController();
 criarExcursoesPassageiro(api).listar(pagina,c.signal).then(r=>{if(!c.signal.aborted)setResultado({api,pagina,rev,dados:r});}).catch(()=>{if(!c.signal.aborted)setResultado({api,pagina,rev,erro:'Não foi possível consultar as inscrições vinculadas.'});});
 return()=>c.abort();},[api,pagina,rev]);
 return <section className="be-section"><h3>Minhas excursões vinculadas</h3>
  <form className="be-form" onSubmit={vincular}>
   <label>Credencial individual<input type="password" autoComplete="off" maxLength={512} value={credencial} disabled={vinculando} onChange={e=>setForm({api,valor:e.target.value})}/></label>
   <button type="submit" className="be-btn" disabled={vinculando||!credencial.trim()}>Vincular inscrição</button>
  </form>
  {mensagem&&<p role="status">{mensagem}</p>}
  <button type="button" className="be-btn" onClick={()=>setRev(v=>v+1)}>Atualizar inscrições</button>
  {erro&&<p role="alert">{erro}</p>}
  {dados?.itens.length===0&&<p>Nenhuma inscrição vinculada.</p>}
  {dados?.itens.map(i=><div key={i.inscricaoId}><p>{i.titulo} · {i.estadoInscricao}</p>{i.estadoInscricao==='CONFIRMADA'&&i.estadoExcursao!=='CANCELADA'&&<button type="button" className="be-btn" onClick={()=>setSelecao({resultado:atual,id:i.inscricaoId})}>Consultar operação</button>}</div>)}
  {pagina>0&&<button type="button" className="be-btn" onClick={()=>setPagina(p=>p-1)}>Anterior</button>}
  {dados&&pagina+1<dados.totalPaginas&&<button type="button" className="be-btn" onClick={()=>setPagina(p=>p+1)}>Próxima</button>}
  {id!==null&&dados?.itens.some(i=>i.inscricaoId===id)&&<Operacao key={id} api={api} id={id}/>}
 </section>;
}
