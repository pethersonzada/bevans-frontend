import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { useAppAlert } from '../../contexts/AppAlertContext';
import { apiRequest } from '../../config/api';
import { auth } from '../../config/firebase';
import { useRemoteResource } from '../../hooks/useRemoteResource';
import { criarOperacaoExcursaoPassageiro, destinosIndividuais } from '../../../../../packages/operations/excursoes/passageiro.ts';
import type { EstadoOperacional } from '../../../../../packages/types/index.ts';
import { ActionButton, Section } from '../ui/Primitives';
import { trip } from './ViagemUI';

const rotulos={AGUARDANDO:'Aguardando',EMBARCADO:'Embarcado',NAO_EMBARCOU:'Não embarcou',DESEMBARCADO:'Desembarcado'};
export function OperacaoPassageiroVinculado({inscricaoId,offline}:{inscricaoId:number;offline:boolean}){
 const [selecionada,setSelecionada]=useState<number|null>(null),[busy,setBusy]=useState(false),[aviso,setAviso]=useState('');
 const alerta=useAppAlert();
 const owner=useRef(auth.currentUser),vivo=useRef(true),lock=useRef(false);
 const service=criarOperacaoExcursaoPassageiro(apiRequest,inscricaoId);
 const lista=useRemoteResource('excursao-execucoes:'+inscricaoId,s=>service.listar(s));
 const execucao=lista.data?.find(x=>x.execucaoId===selecionada);
 const registro=useRemoteResource(execucao?'excursao-registro:'+inscricaoId+':'+execucao.execucaoId:false,s=>service.consultar(execucao!.execucaoId,s));
 const eventos=useRemoteResource(execucao&&registro.data?'excursao-historico:'+inscricaoId+':'+execucao.execucaoId:false,s=>service.historico(execucao!.execucaoId,s));
 const selecao=useRef(selecionada);selecao.current=selecionada;
 useEffect(()=>{vivo.current=true;return()=>{vivo.current=false;};},[]);
 function confirmar(estado:EstadoOperacional){
  if(!execucao||!registro.data||execucao.estado!=='EM_ANDAMENTO'||offline||lock.current)return;
  const id=execucao.execucaoId,atual=registro.data;
  alerta.alert('Confirmar estado',rotulos[estado]+'?',[
   {text:'Cancelar',style:'cancel'},
   {text:'Confirmar',onPress:()=>{void (async()=>{
    if(!vivo.current||!owner.current||auth.currentUser!==owner.current||selecao.current!==id||lock.current)return;
    lock.current=true;setBusy(true);setAviso('');
    try{await service.alterar(id,atual,estado);if(vivo.current&&auth.currentUser===owner.current)setAviso('Alteração confirmada. Consulte o registro atualizado.');}
    catch{if(vivo.current&&auth.currentUser===owner.current)setAviso('Não foi possível confirmar a alteração. Atualize antes de repetir.');}
    finally{lock.current=false;if(vivo.current&&auth.currentUser===owner.current){registro.reload();eventos.reload();lista.reload();setBusy(false);}}
   })();}}
  ]);
 }
 return <Section title="Minha operação">
  <ActionButton title="Atualizar execuções" disabled={busy||offline} onPress={lista.reload}/>
  {!!lista.error&&<Text style={trip.body}>{lista.error}</Text>}
  {lista.data?.length===0&&<Text style={trip.body}>Nenhuma execução disponível para esta inscrição.</Text>}
  {lista.data?.map(x=><ActionButton key={x.execucaoId} title={(x.sentido==='IDA'?'Ida':'Volta')+' · '+x.estado} disabled={busy} onPress={()=>{setSelecionada(x.execucaoId);setAviso('');}}/>)}
  {execucao&&<><ActionButton title="Atualizar meu estado e histórico" disabled={busy||offline} onPress={()=>{registro.reload();eventos.reload();}}/>
   {!!registro.error&&<Text style={trip.body}>{registro.error}</Text>}
   {registro.data&&<><Text style={trip.body}>Meu estado: {rotulos[registro.data.estado]}</Text>
    {execucao.estado==='EM_ANDAMENTO'&&destinosIndividuais(registro.data.estado).map(e=><ActionButton key={e} title={'Confirmar: '+rotulos[e]} disabled={busy||offline} onPress={()=>confirmar(e)}/>)}</>}
   {!!eventos.error&&<Text style={trip.body}>{eventos.error}</Text>}
   {eventos.data?.length===0&&<Text style={trip.body}>Nenhum evento registrado.</Text>}
   {eventos.data?.map(e=><Text key={e.id} style={trip.body}>{rotulos[e.novo]} · {new Date(e.criadoEm).toLocaleString('pt-BR')}{e.correcao?' · Correção auditada':''}</Text>)}
  </>}
  {!!aviso&&<Text style={trip.body}>{aviso}</Text>}
 </Section>;
}
