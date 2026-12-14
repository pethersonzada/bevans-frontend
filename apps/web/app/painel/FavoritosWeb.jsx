'use client';
import {useEffect,useRef,useState} from 'react';
import {criarFavoritosPresenca,favoritosDisponiveis,favoritosVazios} from '../../../../packages/operations/enderecos/favoritos.ts';
const storage=criarFavoritosPresenca({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)});
export default function FavoritosWeb({owner,turmaId,addresses,coletaIda,coletaVolta,ida,volta,setIda,setVolta,busy}){
 const [saved,setSaved]=useState(null),[error,setError]=useState(''),[pending,setPending]=useState(false);
 const lock=useRef(false),live=useRef(true);
 useEffect(()=>{live.current=true;storage.lerFavoritosPresenca(String(owner),Number(turmaId)).then(v=>{if(live.current)setSaved(v);}).catch(()=>{if(live.current)setError('Preferência indisponível.');});return()=>{live.current=false;};},[owner,turmaId]);
 if(!saved||!coletaIda||!coletaVolta)return error?<p role="alert">{error}</p>:null;
 const f=favoritosDisponiveis(saved,addresses,coletaIda.modo==='PARADAS_DEFINIDAS',coletaVolta.modo==='PARADAS_DEFINIDAS');
 async function save(sentido,id){if(lock.current||busy)return;lock.current=true;setPending(true);setError('');try{const next={...saved,[sentido]:id};await storage.salvarFavoritosPresenca(String(owner),Number(turmaId),next);if(live.current)setSaved(next);}catch{if(live.current)setError('Não foi possível salvar o favorito.');}finally{lock.current=false;if(live.current)setPending(false);}}
 return <section className="be-item"><h3>Endereços favoritos</h3><p className="be-muted">Preferências neste navegador, por conta e turma. Não confirmam presença.</p>{error&&<p role="alert">{error}</p>}
 {['ida','volta'].map(sentido=>{const config=sentido==='ida'?coletaIda:coletaVolta,selected=Number(sentido==='ida'?ida:volta),set=sentido==='ida'?setIda:setVolta;if(config.modo==='PARADAS_DEFINIDAS')return null;const exists=addresses.some(a=>a.id===selected);return <div className="be-actions" key={sentido}>{f[sentido]!==null&&<button type="button" className="be-btn" disabled={busy||pending} onClick={()=>set(String(f[sentido]))}>Usar favorito da {sentido}</button>}{exists&&<button type="button" className="be-btn" disabled={busy||pending} onClick={()=>void save(sentido,f[sentido]===selected?null:selected)}>{f[sentido]===selected?'Remover favorito da ':'Salvar favorito da '}{sentido}</button>}</div>;})}</section>;
}
