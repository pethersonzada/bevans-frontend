'use client';
import {useEffect,useState} from 'react';
import {consultarHistoricoTurma,dataRegistroHistorico,rotuloHistoricoPassageiro,TAMANHO_HISTORICO} from '../../../../packages/operations/historico/index.ts';
export default function HistoricoWeb({api,turmaId,driver}){
 const [open,setOpen]=useState(false),[cursors,setCursors]=useState([null]),[data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[refresh,setRefresh]=useState(0);
 const cursor=cursors.at(-1)??null;
 useEffect(()=>{
  if(!open)return;
  const c=new AbortController();setData(null);setError('');setLoading(true);
  consultarHistoricoTurma(api,turmaId,cursor,c.signal).then(r=>{if(!c.signal.aborted)setData(r);}).catch(e=>{if(!c.signal.aborted)setError(e.message);}).finally(()=>{if(!c.signal.aborted)setLoading(false);});
  return()=>c.abort();
 },[api,turmaId,cursor,open,refresh]);
 return <section className="be-card"><h2>{driver?'Histórico de viagens':'Minhas viagens'}</h2>
 <button type="button" className="be-btn" aria-expanded={open} onClick={()=>{setData(null);setCursors([null]);setOpen(!open);}}>{open?'Fechar histórico':'Consultar histórico'}</button>
 {open&&<>{loading?<p role="status">Consultando viagens…</p>:error?<p role="alert">{error}</p>:data?.indisponivel?<p>Histórico indisponível para esta conta.</p>:data?.registros.length===0?<p>Nenhuma viagem nesta página.</p>:data?.registros.map(r=><div className="be-item" key={r.viagemId}><strong>{r.sentido==='IDA'?'Ida':'Volta'} · {r.modalidade==='PRIVADA'?'Privada':'Pública'}</strong><p>{dataRegistroHistorico(r.dataCriacao)}</p><p>{driver?'Viagem concluída':rotuloHistoricoPassageiro(r.estadoPassageiro)}</p></div>)}
 <div className="be-actions"><button type="button" className="be-btn" disabled={loading} onClick={()=>setRefresh(r=>r+1)}>Atualizar histórico</button>{cursors.length>1&&<button type="button" className="be-btn" disabled={loading} onClick={()=>setCursors(c=>c.slice(0,-1))}>Anterior</button>}{data?.registros.length===TAMANHO_HISTORICO&&!error&&<button type="button" className="be-btn" disabled={loading} onClick={()=>setCursors(c=>[...c,data.registros.at(-1).viagemId])}>Mais antigas</button>}</div></>}
 </section>;
}
