'use client';
import {useEffect,useState} from 'react';
import {consultarHistoricoTurma,dataRegistroHistorico,rotuloHistoricoPassageiro,TAMANHO_HISTORICO} from '../../../../packages/operations/historico/index.ts';
export default function HistoricoWeb({api,turmaId,driver}){
 const [open,setOpen]=useState(false),[cursors,setCursors]=useState([null]),[result,setResult]=useState(null),[refresh,setRefresh]=useState(0);
 const cursor=cursors.at(-1)??null;
 const key=JSON.stringify([turmaId,cursor,refresh]);
 const data=result?.key===key?result.data:null,error=result?.key===key?result.error:'',loading=open&&result?.key!==key;
 useEffect(()=>{
  if(!open)return;
  const c=new AbortController();
  consultarHistoricoTurma(api,turmaId,cursor,c.signal).then(data=>{if(!c.signal.aborted)setResult({key,data,error:''});}).catch(e=>{if(!c.signal.aborted)setResult({key,data:null,error:e.message||'Falha na consulta.'});});
  return()=>c.abort();
 },[api,turmaId,cursor,open,key]);
 return <section className="be-card"><h2>{driver?'Histórico de viagens':'Minhas viagens'}</h2>
 <button type="button" className="be-btn" aria-expanded={open} onClick={()=>{setResult(null);setCursors([null]);setOpen(!open);}}>{open?'Fechar histórico':'Consultar histórico'}</button>
 {open&&<>{loading?<p role="status">Consultando viagens…</p>:error?<p role="alert">{error}</p>:data?.indisponivel?<p>Histórico indisponível para esta conta.</p>:data?.registros.length===0?<p>Nenhuma viagem nesta página.</p>:data?.registros.map(r=><div className="be-item" key={r.viagemId}><strong>{r.sentido==='IDA'?'Ida':'Volta'} · {r.modalidade==='PRIVADA'?'Privada':'Pública'}</strong><p>{dataRegistroHistorico(r.dataCriacao)}</p><p>{driver?'Viagem concluída':rotuloHistoricoPassageiro(r.estadoPassageiro)}</p></div>)}
 <div className="be-actions"><button type="button" className="be-btn" disabled={loading} onClick={()=>setRefresh(r=>r+1)}>Atualizar histórico</button>{cursors.length>1&&<button type="button" className="be-btn" disabled={loading} onClick={()=>setCursors(c=>c.slice(0,-1))}>Anterior</button>}{data?.registros.length===TAMANHO_HISTORICO&&!error&&<button type="button" className="be-btn" disabled={loading} onClick={()=>setCursors(c=>[...c,data.registros.at(-1).viagemId])}>Mais antigas</button>}</div></>}
 </section>;
}
