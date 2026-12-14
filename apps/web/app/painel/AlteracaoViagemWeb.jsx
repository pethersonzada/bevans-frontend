'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {criarAlteracoesViagem} from '../../../../packages/operations/presenca/alteracao.ts';
export default function AlteracaoViagemWeb({api,viagemId,driver,addresses,disabled,onChanged}){
 const service=useMemo(()=>criarAlteracoesViagem(api),[api]);
 const [open,setOpen]=useState(false),[data,setData]=useState(undefined),[busy,setBusy]=useState(false),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[address,setAddress]=useState('');
 const current=useRef(null),locked=useRef(false),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;current.current?.abort();};},[]);
 async function reload(){
  current.current?.abort();const c=new AbortController();current.current=c;
  setBusy(true);setError('');setData(undefined);
  try{const result=await (driver?service.listarAlteracoes(viagemId,c.signal):service.consultarMinhaAlteracao(viagemId,c.signal));if(mounted.current&&!c.signal.aborted)setData(result);}
  catch(e){if(mounted.current&&!c.signal.aborted)setError(e.message||'Não foi possível consultar a viagem.');}
  finally{if(mounted.current&&!c.signal.aborted)setBusy(false);}
 }
 async function write(action){
  if(locked.current||busy||disabled||error)return;
  locked.current=true;setBusy(true);setFeedback('');setError('');
  let message='';
  try{await action();message='Solicitação registrada. Estado consultado novamente.';}
  catch(e){message=(e.message||'Resultado não confirmado.')+' Confira o estado antes de repetir.';}
  finally{locked.current=false;if(mounted.current){setFeedback(message);await reload();if(driver&&mounted.current)onChanged?.();}}
 }
 const blocked=disabled||busy||!!error||data===undefined;
 const selected=addresses.some(a=>String(a.id)===address)?Number(address):null;
 const pedido=driver?null:data?.solicitacao;
 return <section className="be-card">
  <h3>{driver?'Pedidos de alteração da viagem':'Alteração de presença na viagem ativa'}</h3>
  <button type="button" className="be-btn" disabled={disabled||busy} onClick={()=>{if(open){current.current?.abort();setOpen(false);}else{setOpen(true);void reload();}}}>{open?'Fechar':driver?'Consultar pedidos de alteração':'Alterar presença'}</button>
  {open&&<>
   <button type="button" className="be-btn" disabled={disabled||busy} onClick={()=>void reload()}>Atualizar pedidos</button>
   {busy&&<p role="status">Consultando servidor…</p>}{error&&<p role="alert">{error}</p>}{feedback&&<p role="status">{feedback}</p>}
   {driver&&Array.isArray(data)&&<>{data.length===0&&<p>Nenhum pedido pendente.</p>}{data.map(p=><div key={p.id} className="be-item"><strong>{p.nome}</strong><p>{p.cancelamento?'Cancelamento de presença':p.novoPassageiro?'Solicitação de presença':'Mudança de endereço'} · {p.enderecoNome}</p><button type="button" className="be-btn" disabled={blocked} onClick={()=>{if(window.confirm(p.cancelamento?'Confirma que o passageiro não está na van?':'Confirma que pode atender este endereço?'))void write(()=>service.decidirAlteracao(viagemId,p.id,true,p.cancelamento===true));}}>Aprovar</button><button type="button" className="be-btn" disabled={blocked} onClick={()=>{if(window.confirm('Recusar este pedido?'))void write(()=>service.decidirAlteracao(viagemId,p.id,false));}}>Recusar</button></div>)}</>}
   {!driver&&data===null&&<p>Alteração indisponível nesta viagem.</p>}
   {!driver&&data&&<>
    {pedido&&<p>Pedido: {pedido.estado} · {pedido.cancelamento?'Cancelamento de presença':pedido.enderecoNome}</p>}
    {pedido?.estado==='PENDENTE'&&<button type="button" className="be-btn" disabled={blocked} onClick={()=>void write(()=>service.cancelarAlteracao(viagemId,pedido.id))}>Retirar pedido</button>}
    {(data.habilitada||data.podePlanejarVolta)&&<label>Endereço cadastrado<select value={address} onChange={e=>setAddress(e.target.value)} disabled={blocked}><option value="">Selecione</option>{addresses.map(a=><option key={a.id} value={String(a.id)}>{a.apelido||a.rua}</option>)}</select></label>}
    {data.habilitada&&pedido?.estado!=='PENDENTE'&&<button type="button" className="be-btn" disabled={blocked||selected===null} onClick={()=>void write(()=>service.solicitarAlteracao(viagemId,selected))}>Solicitar presença ou endereço</button>}
    {data.podePlanejarVolta&&<button type="button" className="be-btn" disabled={blocked||selected===null} onClick={()=>void write(()=>service.planejarVoltaDuranteIda(viagemId,selected))}>Planejar endereço da volta</button>}
    {data.podeCancelarPresenca&&pedido?.estado!=='PENDENTE'&&<button type="button" className="be-btn danger" disabled={blocked} onClick={()=>{if(window.confirm('Solicitar cancelamento de presença nesta viagem?'))void write(()=>service.solicitarCancelamentoPresenca(viagemId));}}>Solicitar cancelamento de presença</button>}
    {data.motivo&&<p>{data.motivo}</p>}
   </>}
  </>}
 </section>;
}
