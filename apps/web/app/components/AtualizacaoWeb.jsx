'use client';
import {useEffect,useState} from 'react';
import {webVersionChanged} from '../../../../packages/updates/index.ts';
const installed=process.env.NEXT_PUBLIC_BEVANS_BUILD_SHA||'';
export default function AtualizacaoWeb(){
 const [changed,setChanged]=useState(false);
 useEffect(()=>{
  if(!/^[a-f0-9]{40}$/.test(installed))return;
  let live=true,controller=null;
  const check=async()=>{
   if(document.visibilityState!=='visible'||controller)return;
   const c=new AbortController();controller=c;
   try{const r=await fetch('/api/build-info',{cache:'no-store',redirect:'error',credentials:'omit',signal:c.signal});
    if(!r.ok)return;const data=await r.json();
    if(live&&!c.signal.aborted&&data.environment==='production'&&webVersionChanged(installed,data.commit))setChanged(true);
   }catch{}finally{if(controller===c)controller=null;}
  };
  const timer=setInterval(check,300000);document.addEventListener('visibilitychange',check);void check();
  return()=>{live=false;clearInterval(timer);controller?.abort();document.removeEventListener('visibilitychange',check);};
 },[]);
 return changed?<aside role="status" className="be-alert" style={{padding:'8px 16px',margin:0}}>Nova versão web disponível. Conclua suas operações antes de abrir uma nova sessão. Nenhuma página será recarregada automaticamente.</aside>:null;
}
