'use client';
import AlteracaoViagemWeb from './AlteracaoViagemWeb';
import HistoricoWeb from './HistoricoWeb';
import FavoritosWeb from './FavoritosWeb';
import {useEffect,useRef,useState,useMemo} from 'react';
import {criarViagens} from '../../../../packages/operations/viagens/index.ts';
import {criarPresenca} from '../../../../packages/operations/presenca/index.ts';
import MapaWeb,{normalizarPontos} from './MapaWeb';
import {gpsRecente,caminhoPosicao} from '../lib/mapa-web.mjs';
import {criarOrientacaoWeb} from '../lib/orientacao-web.mjs';
import {calcularDirecoesExcursao,buscarProgressoExcursao,concluirParadaExcursao,seloProgresso} from '../../../../packages/operations/excursoes/navegacao.ts';
import {lerSnapshotWeb,assinaturaSnapshotWeb,calcularGatewayWeb,reconciliarPercursoWeb,percursoCompativelWeb} from '../lib/gateway-web.mjs';
import {assinaturaRoteiroWeb,conferirContextoRoteiro} from '../lib/roteiro-operacional-web.mjs';
import {estadoViagemValido,idSeguro} from '../../../../packages/types/validation.ts';
import {fixRoteavel} from '../../../../packages/navigation/index.ts';
import {createPositionSender,amostraFisicaPublicavel,criarAmostraPosicao} from '../../../../packages/tracking/index.ts';

const err=e=>e instanceof Error?e.message:'Não foi possível concluir a operação.';
const id=idSeguro;
const json=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function Painel({titulo,children}){return <section className="be-card be-live-card"><h2>{titulo}</h2>{children}</section>;}
function Aviso({error}){return error?<p role="alert" className="be-error">{error}</p>:null;}
function formatPonto(value){return value.latitude.toFixed(5)+', '+value.longitude.toFixed(5);}
const montarJanela=(percurso,selo,snapshot)=>({inicio:percurso.inicioAtual,limite:percurso.limiteAtual,manobras:percurso.manobras,duracao:percurso.duracaoAtual,selo,snapshot,percurso});
export default function ViagensWeb({api,apiDirections,uid,profile,driver}){
 const viagens=useMemo(()=>criarViagens(api),[api]);
 const presencas=useMemo(()=>criarPresenca(api),[api]);
 const escritaPendente=useRef(false);
 const [turmas,setTurmas]=useState([]),[turmaId,setTurmaId]=useState('');
 const [tipo,setTipo]=useState('VIAGEM'),[excursaoId,setExcursaoId]=useState(''),[excursoes,setExcursoes]=useState([]),[execucaoId,setExecucaoId]=useState('');
 const [estado,setEstado]=useState(null),[pontos,setPontos]=useState([]),[posicao,setPosicao]=useState(null),[trace,setTrace]=useState(null),[instrucoes,setInstrucoes]=useState([]),[manobra,setManobra]=useState(0);
 const [progressoExcursao,setProgressoExcursao]=useState(null),progressoRef=useRef(null);
 const [passageiros,setPassageiros]=useState([]),[enderecos,setEnderecos]=useState([]),[confirmacao,setConfirmacao]=useState(null),[coletaIda,setColetaIda]=useState(null),[coletaVolta,setColetaVolta]=useState(null);
 const [sentido,setSentido]=useState('IDA'),[presenca,setPresenca]=useState(''),[ida,setIda]=useState(''),[volta,setVolta]=useState('');
 const [erro,setErro]=useState(''),[feedback,setFeedback]=useState(''),[busy,setBusy]=useState(false),[sharing,setSharing]=useState(false);
 const [load,setLoad]=useState(false);
 const [orientacao,setOrientacao]=useState(null);
 const [snapshot,setSnapshot]=useState(null),[janelaGateway,setJanelaGateway]=useState(null);
 const consultaAbort=useRef(null);
 const navConfig=useRef(null),gpsOperacional=useRef(null),gpsPublicado=useRef(null),consultaGps=useRef(null),retentativa=useRef({});
 const [roteiroCompleto,setRoteiroCompleto]=useState([]),[roteiroSelo,setRoteiroSelo]=useState('');
 const watch=useRef(null);
 const consultaPercurso=useRef(0),recalculoSessao=useRef({ultimo:-Infinity,evento:null,bloqueio:null});
 const mounted=useRef(true),refreshRef=useRef(null),refreshRequest=useRef(0);
 const chosenTurma=turmas.find(t=>String(t.id)===turmaId);
 const active=estado?.status==='ATIVA'?(tipo==='VIAGEM'?estado.viagemId:execucaoId):null;
 const activeType=tipo;
 const escopoGps=JSON.stringify([uid,profile.id,driver,turmaId,excursaoId,activeType,active]);
 const contextoGps=JSON.stringify([escopoGps,roteiroSelo,snapshot?.revisao??null,snapshot?.concluidas?.length??null,progressoExcursao?seloProgresso(progressoExcursao):null]);
 const janelaAtual=tipo==='EXCURSAO'?(janelaGateway?.progresso=== (progressoExcursao?seloProgresso(progressoExcursao):null)?janelaGateway:null):janelaGateway?.selo===roteiroSelo&&janelaGateway?.snapshot===snapshot?janelaGateway:null;
 useEffect(()=>{navConfig.current={escopo:escopoGps,contexto:contextoGps,trace,janela:janelaAtual,snapshot};},[escopoGps,contextoGps,trace,janelaAtual,snapshot]);
 useEffect(()=>()=>{consultaPercurso.current++;consultaAbort.current?.abort();consultaAbort.current=null;gpsOperacional.current=null;gpsPublicado.current=null;retentativa.current={};recalculoSessao.current={ultimo:-Infinity,evento:null,bloqueio:null};},[escopoGps]);
 const orientacaoAtual=sharing&&orientacao?.contexto===contextoGps&&orientacao?.trace===trace?orientacao.valor:null;
 const clearLocation=()=>{progressoRef.current=null;setProgressoExcursao(null);gpsOperacional.current=null;gpsPublicado.current=null;setOrientacao(null);setJanelaGateway(null);setSnapshot(null);consultaAbort.current?.abort();consultaAbort.current=null;consultaPercurso.current++;setPosicao(null);setTrace(null);setInstrucoes([]);setManobra(0);};
 useEffect(()=>{
  if(tipo!=='EXCURSAO'||!driver||!active||!estado?.execucao)return;
  let live=true,busyRead=false;const c=new AbortController();
  progressoRef.current=null;
  const read=async()=>{
   if(!live||busyRead||document.visibilityState!=='visible'||navigator.onLine===false)return;
   busyRead=true;
   try{
    const p=await buscarProgressoExcursao(estado.execucao,api,c.signal);
    if(!live)return;
    if(!progressoRef.current||seloProgresso(progressoRef.current)!==seloProgresso(p)){
     consultaAbort.current?.abort();consultaAbort.current=null;consultaPercurso.current++;
     setTrace(null);setJanelaGateway(null);setInstrucoes([]);setOrientacao(null);progressoRef.current=p;setProgressoExcursao(p);
    }
   }catch{if(live){progressoRef.current=null;setProgressoExcursao(null);consultaAbort.current?.abort();setTrace(null);setJanelaGateway(null);setInstrucoes([]);}}
   finally{busyRead=false;}
  };
  void read();const timer=setInterval(read,5000);
  return()=>{live=false;c.abort();clearInterval(timer);progressoRef.current=null;};
 },[tipo,driver,active,estado?.execucao,api]);
 async function concluirExcursao(){
  if(!progressoRef.current||!estado?.execucao||!driver||tipo!=='EXCURSAO'||!active||busy)return;
  const p=progressoRef.current,c=new AbortController();
  consultaAbort.current?.abort();consultaAbort.current=c;const numero=++consultaPercurso.current;
  setTrace(null);setJanelaGateway(null);setInstrucoes([]);setBusy(true);setErro('');
  try{const r=await concluirParadaExcursao(estado.execucao,p,api,c.signal);if(!c.signal.aborted&&numero===consultaPercurso.current){progressoRef.current=r;setProgressoExcursao(r);}}
  catch(e){if(!c.signal.aborted)setErro(err(e));}
  finally{if(consultaAbort.current===c)consultaAbort.current=null;setBusy(false);}
 }
 const excursionRetry=useRef({ultimo:-Infinity,ate:0,bloqueio:false,escopo:''});
 const directionsRef=useRef(null);
 useEffect(()=>{
  if(tipo!=='EXCURSAO'||!driver||!active||!sharing||!estado?.execucao||busy||load)return;
  const politica=excursionRetry.current;
  if(politica.escopo!==escopoGps)Object.assign(politica,{ultimo:-Infinity,ate:0,bloqueio:false,escopo:escopoGps});
  let live=true;
  const cycle=()=>{
   if(!live||document.visibilityState!=='visible'||navigator.onLine===false||consultaAbort.current||!progressoRef.current?.indicesPendentes.length)return;
   const g=gpsOperacional.current,p=gpsPublicado.current,now=Date.now();
   if(!g||!p||g.escopo!==escopoGps||p.escopo!==escopoGps||!fixRoteavel(g.fix,now)||now-p.instante>15000)return;
   if(politica.bloqueio||now<politica.ate||now-politica.ultimo<20000)return;
   if(!navConfig.current?.janela||g.recalculo){g.registrarEnvio?.();void directionsRef.current?.();}
  };
  const timer=setInterval(cycle,1000);return()=>{live=false;clearInterval(timer);};
 },[tipo,driver,active,sharing,busy,load,escopoGps,estado?.execucao]);
 const refresh=async()=>{
  if(!turmaId&&tipo==='VIAGEM')return;
  const request=++refreshRequest.current;
  setLoad(true);setErro('');setRoteiroCompleto([]);setRoteiroSelo('');setPontos([]);clearLocation();
  try{
   if(tipo==='VIAGEM'){
    const turma=id(turmaId),status=await api('/rota/status-atual?turmaId='+turma);
    if(request!==refreshRequest.current)return;
    if(!estadoViagemValido(status))throw Error('O servidor não confirmou a situação da turma.');
    if(status.status!=='ATIVA')setSharing(false);
    if(driver){
     const list=await api('/turmas/'+turma+'/passageiros');
     if(request!==refreshRequest.current)return;
     if(!Array.isArray(list))throw Error('Lista de passageiros inválida.');
     setPassageiros(list);
     if(status.status==='ATIVA'&&id(status.viagemId)){
      const viagemId=id(status.viagemId);
      const dados=await api('/operacoes/VIAGEM/'+viagemId+'/snapshot');
      if(request!==refreshRequest.current)return;
      const oficial=lerSnapshotWeb(dados,viagemId,status.sentido),completo=oficial.pontos;
      setSnapshot(oficial);
      setRoteiroCompleto(completo);
      setRoteiroSelo(assinaturaRoteiroWeb({usuarioId:id(profile.id),turmaId:turma,viagemId,sentido:status.sentido},completo));
      setPontos(normalizarPontos(completo));
     }else setPontos(normalizarPontos([
      {nome:chosenTurma?.origemNome||'Origem',latitude:chosenTurma?.origemLatitude,longitude:chosenTurma?.origemLongitude},
      {nome:chosenTurma?.destinoNome||'Destino',latitude:chosenTurma?.destinoLatitude,longitude:chosenTurma?.destinoLongitude}
     ]));
    }else{
     const [mine,addresses,idaConfig,voltaConfig]=await Promise.all([
      api('/rota/minha-confirmacao?usuarioId='+id(profile.id)+'&turmaId='+turma),
      api('/enderecos/usuario/'+id(profile.id)),
      api('/turmas/'+turma+'/coleta/IDA'),
      api('/turmas/'+turma+'/coleta/VOLTA')
     ]);
     if(request!==refreshRequest.current)return;
     setColetaIda(idaConfig);setColetaVolta(voltaConfig);
     setConfirmacao(mine);setPresenca(mine?.status||'');setIda(String(mine?.enderecoIda?.id||''));setVolta(String(mine?.enderecoVolta?.id||''));
     setEnderecos(Array.isArray(addresses)?addresses:[]);
     // Passageiros não recebem o roteiro completo nem os endereços de terceiros.
     setPontos([]);
    }
    setEstado(status);
   }else if(excursaoId){
    const data=await api('/excursoes/'+id(excursaoId)+'/execucoes');
    if(request!==refreshRequest.current)return;
    if(!Array.isArray(data))throw Error('Lista de execuções inválida.');
    const running=data.find(x=>x.estado==='EM_ANDAMENTO');
    const selected=data.find(x=>String(x.id)===execucaoId);
    const current=selected||running||null;
    setExecucaoId(current?String(current.id):'');
    setEstado(current?{status:current.estado==='EM_ANDAMENTO'?'ATIVA':'INATIVA',sentido:current.sentido,viagemId:current.id,execucao:current}:null);
    setPontos(current?normalizarPontos(current.pontos):[]);
   }
  }catch(e){if(request===refreshRequest.current){setEstado(null);setPontos([]);setRoteiroCompleto([]);setRoteiroSelo('');setErro(err(e));}}finally{if(request===refreshRequest.current)setLoad(false);}
 };
 useEffect(()=>{refreshRef.current=refresh;});
 useEffect(()=>{mounted.current=true;const controller=new AbortController();
  Promise.all([
   api(driver?'/turmas/motorista/'+id(profile.id):'/turmas/usuario/'+id(profile.id)+'/todas',{signal:controller.signal}),
   driver?api('/excursoes?pagina=0&tamanho=50',{signal:controller.signal}):Promise.resolve(null)
  ]).then(([a,b])=>{if(!mounted.current||controller.signal.aborted)return;
   setTurmas(Array.isArray(a)?a:[]);setExcursoes(Array.isArray(b?.itens)?b.itens:[]);
  }).catch(e=>{if(!controller.signal.aborted)setErro(err(e));});
  return()=>{mounted.current=false;controller.abort();};
 },[api,driver,profile.id]);
 function resetSelection(){
  setLoad(false);setFeedback('');setExecucaoId('');setPassageiros([]);setEnderecos([]);
  setConfirmacao(null);setColetaIda(null);setColetaVolta(null);setPresenca('');setIda('');setVolta('');
  refreshRequest.current++;setEstado(null);setPontos([]);setRoteiroCompleto([]);setRoteiroSelo('');clearLocation();setErro('');setSharing(false);}
 useEffect(()=>{if(turmaId||tipo==='EXCURSAO'&&excursaoId)Promise.resolve().then(()=>refreshRef.current?.());},[turmaId,tipo,excursaoId]);
 useEffect(()=>{
  if(!active)return;
  let live=true;let task;let pendente=false;const controller=new AbortController();
  const read=async()=>{
   if(!live||pendente||document.visibilityState!=='visible'||navigator.onLine===false)return;
   pendente=true;
   try{
    const p=await api(caminhoPosicao(activeType,active),{signal:controller.signal});
    if(live){setPosicao(gpsRecente(p));if(p?.estado==='FINALIZADA'){setSharing(false);setFeedback('Execução finalizada. Compartilhamento encerrado.');}}
   }catch(e){if(live){setPosicao(null);setErro(err(e));}}finally{pendente=false;}
  };
  read();task=setInterval(read,10000);
  return()=>{live=false;controller.abort();clearInterval(task);setPosicao(null);};
 },[api,active,activeType]);
 useEffect(()=>{
  if(!sharing||!driver||!active||!navigator.geolocation){return;}
  let live=true;
  const sender=createPositionSender(uid,()=>({userId:uid,viagemId:Number(active),online:navigator.onLine!==false,active:live&&document.visibilityState==='visible',mounted:live}),async(ref,latitude,longitude,signal,amostra)=>{
   const payload=criarAmostraPosicao({latitude,longitude,...amostra},crypto.randomUUID());
   await api(caminhoPosicao(activeType,ref),{...json('PUT',payload),signal,timeoutMs:8000});
  });
  let orientador=null,configAnterior=null;
  const apagarOrientacao=()=>{orientador?.perderSinal();gpsOperacional.current=null;gpsPublicado.current=null;consultaGps.current?.abort();setOrientacao(null);};
  const expirar=setInterval(()=>{if(live&&orientador&&!orientador.atual()){gpsOperacional.current=null;consultaGps.current?.abort();setOrientacao(null);}},1000);
  const successful=async position=>{
   if(!live||!sharing||document.visibilityState!=='visible')return;
   const config=navConfig.current;
   let fixDoEnvio=null;
   if(config?.escopo===escopoGps){
    if(configAnterior!==config){orientador?.perderSinal();orientador=criarOrientacaoWeb({geometria:config.trace,inicio:config.janela?.inicio??0,limite:config.janela?.limite,manobras:config.janela?.manobras,duracaoAtual:config.janela?.duracao});configAnterior=config;}
    const valor=orientador.processar(position);
    gpsOperacional.current=valor?.fix?{escopo:escopoGps,contexto:config.contexto,fix:valor.fix,recalculo:valor.recalculoSugerido,evento:valor.eventoDesde,registrarEnvio:()=>orientador?.registrarEnvio()}:null;
    if(!valor?.fix)consultaGps.current?.abort();
    if(valor?.fix?.instante===position.timestamp)fixDoEnvio=valor.fix;
    setOrientacao(valor?{contexto:config.contexto,trace:config.trace,valor}:null);
   }
   if(!amostraFisicaPublicavel(fixDoEnvio))return;
   const {latitude,longitude}=fixDoEnvio.ponto;
   try{
    const enviado=await sender.send({latitude,longitude,precisao:fixDoEnvio.precisao,observadoEm:new Date(fixDoEnvio.instante).toISOString(),velocidade:fixDoEnvio.velocidade??undefined});
    if(live&&enviado){gpsPublicado.current={escopo:escopoGps,instante:fixDoEnvio.instante};setPosicao({latitude,longitude});}
   }catch(e){if(live){setErro('Envio GPS: '+err(e));if(e?.status===401||e?.status===403||e?.status===409){apagarOrientacao();setSharing(false);}}}
  };
  watch.current=navigator.geolocation.watchPosition(successful,e=>{
   if(live){apagarOrientacao();setErro('Localização indisponível: '+e.message);setSharing(false);}
  },{enableHighAccuracy:true,maximumAge:0,timeout:15000});
  const visibility=()=>{if(document.visibilityState!=='visible'){apagarOrientacao();setSharing(false);setFeedback('Compartilhamento pausado ao sair desta aba.');}};
  document.addEventListener('visibilitychange',visibility);
  return()=>{live=false;sender.cancel();clearInterval(expirar);gpsOperacional.current=null;gpsPublicado.current=null;orientador?.perderSinal();document.removeEventListener('visibilitychange',visibility);if(watch.current!==null){navigator.geolocation.clearWatch(watch.current);watch.current=null;}};
 },[sharing,driver,active,activeType,api,escopoGps,uid]);

 // O relógio do ciclo não é o relógio do GPS: uma posição nunca dispara
 // diretamente uma consulta Directions. Só o snapshot autorizado muda a fila.
 useEffect(()=>{
  if(!sharing||!driver||!active||tipo!=='VIAGEM'||load||busy||!uid||typeof apiDirections!=='function')return;
  const contexto={usuarioId:id(profile.id),turmaId:id(turmaId),viagemId:id(active),sentido:estado?.sentido};
  let live=true,controller=null;const politica=recalculoSessao.current;
  const caminho='/operacoes/VIAGEM/'+contexto.viagemId+'/snapshot';
  const visivel=()=>live&&document.visibilityState==='visible'&&navigator.onLine!==false&&navConfig.current?.escopo===escopoGps;
  const fixVigente=()=>{
   const g=gpsOperacional.current,p=gpsPublicado.current,agora=Date.now();
   return g?.escopo===escopoGps&&p?.escopo===escopoGps&&fixRoteavel(g.fix,agora)&&agora>=p.instante&&agora-p.instante<=15000?g:null;
  };
  const limparPercurso=()=>{setTrace(null);setJanelaGateway(null);setInstrucoes([]);setManobra(0);setOrientacao(null);};
  const publicarSnapshot=(atual,selo)=>{
   setSnapshot(atual);setRoteiroCompleto(atual.pontos);setRoteiroSelo(selo);setPontos(normalizarPontos(atual.pontos));
  };
  const publicarPercurso=(percurso,selo,atual)=>{
   setTrace(percurso.geometria);setInstrucoes(percurso.instrucoes);setManobra(0);
   setJanelaGateway(montarJanela(percurso,selo,atual));
   setFeedback('Percurso viário autorizado: '+percurso.pendentes+' paradas pendentes. '+(percurso.restantesAposJanela>0?'Janela atual: '+percurso.destinosJanela+' destinos; '+percurso.restantesAposJanela+' aguardam conclusões oficiais. ':'')+'Distância do traçado: '+(percurso.distancia/1000).toFixed(1)+' km.');
  };
  const ciclo=async()=>{
   if(!visivel()||consultaAbort.current)return;
   const config=navConfig.current;
   const anterior=config.snapshot;
   if(!anterior)return; // refresh inicial ainda não validou a operação.
   controller=new AbortController();const consulta=controller;
   consultaAbort.current=consulta;const numero=++consultaPercurso.current;
   const vigente=()=>visivel()&&!consulta.signal.aborted&&consultaAbort.current===consulta&&consultaPercurso.current===numero;
   let seloEmConsulta=assinaturaSnapshotWeb(contexto,anterior);
   const statusVigente=status=>status?.status==='ATIVA'&&status.viagemId===contexto.viagemId&&status.sentido===contexto.sentido;
   const encerrar=()=>{limparPercurso();setSharing(false);setEstado(null);setSnapshot(null);setFeedback('A execução oficial mudou. Atualize o estado antes de navegar.');};
   try{
    const status=await api('/rota/status-atual?turmaId='+contexto.turmaId,{signal:consulta.signal});
    if(!vigente())return;
    if(!statusVigente(status)){encerrar();return;}
    const atual=lerSnapshotWeb(await api(caminho,{signal:consulta.signal}),contexto.viagemId,contexto.sentido);
    if(!vigente())return;
    const selo=assinaturaRoteiroWeb(contexto,atual.pontos),seloAtual=assinaturaSnapshotWeb(contexto,atual);
    const mudou=seloAtual!==seloEmConsulta;seloEmConsulta=seloAtual;
    let percurso=config.janela?.percurso??null;
    const gps=fixVigente();
    if(mudou){
     percurso=reconciliarPercursoWeb(contexto,percurso,anterior,atual,gps?.fix);
     publicarSnapshot(atual,selo);
     if(percurso)publicarPercurso(percurso,selo,atual);else limparPercurso();
     politica.evento=null;
     if(politica.bloqueio?.selo!==seloAtual&&!['Orcamento','SemAcesso','Desativado'].includes(politica.bloqueio?.codigo))politica.bloqueio=null;
    }
    if(atual.concluidas.length===atual.pontos.length-1){limparPercurso();setFeedback('Todas as paradas foram concluídas oficialmente.');return;}
    if(!gps||politica.bloqueio)return;
    const agora=Date.now();
    const recalcular=!!percurso&&!mudou&&gps.contexto===config.contexto&&gps.recalculo&&
      agora-politica.ultimo>=20000&&(gps.evento===null||gps.evento!==politica.evento);
    if(percurso&&!recalcular)return;
    consultaGps.current=consulta;
    const resultado=await calcularGatewayWeb({snapshot:atual,contexto,uid,requisitar:apiDirections,signal:consulta.signal,retentativa:retentativa.current,vigente:()=>vigente()&&!!fixVigente(),aoEnviar:()=>{if(recalcular){gps.registrarEnvio();politica.ultimo=Date.now();}}});
    if(!vigente()||!fixVigente())return;
    const final=lerSnapshotWeb(await api(caminho,{signal:consulta.signal}),contexto.viagemId,contexto.sentido);
    if(!vigente()||!fixVigente())return;
    if(assinaturaSnapshotWeb(contexto,final)!==seloAtual){
     publicarSnapshot(final,assinaturaRoteiroWeb(contexto,final.pontos));limparPercurso();return;
    }
    const estadoFinal=await api('/rota/status-atual?turmaId='+contexto.turmaId,{signal:consulta.signal});
    if(!vigente()||!fixVigente())return;
    if(!statusVigente(estadoFinal)){encerrar();return;}
    if(!percursoCompativelWeb(resultado,gps.fix,fixVigente()?.fix)){limparPercurso();return;}
    publicarPercurso(resultado,selo,atual);
    // A identidade do snapshot usado pela janela precisa ser a mesma do estado.
    publicarSnapshot(atual,selo);
    if(recalcular){politica.ultimo=Date.now();politica.evento=gps.evento;}
    setErro('');
   }catch(e){
    if(!vigente())return;
    if(['Orcamento','SemAcesso','Desativado','InvalidInput','TrechoLocal','RequestIdConflitante','ReplayIndisponivel','NoRoute','NoSegment'].includes(e?.codigo))
      politica.bloqueio={codigo:e.codigo,selo:seloEmConsulta};
    if([401,403,409].includes(e?.status)&&!e?.codigo){limparPercurso();setSharing(false);}
    if(e?.codigo!=='EmCurso')setErro(err(e));
   }finally{if(consultaGps.current===consulta)consultaGps.current=null;if(consultaAbort.current===consulta)consultaAbort.current=null;if(controller===consulta)controller=null;}
  };
  void ciclo();const timer=setInterval(ciclo,5000);
  const ocultar=()=>{if(document.visibilityState!=='visible')controller?.abort();};
  document.addEventListener('visibilitychange',ocultar);
  return()=>{live=false;clearInterval(timer);controller?.abort();document.removeEventListener('visibilitychange',ocultar);};
 },[sharing,driver,active,tipo,load,busy,uid,api,apiDirections,escopoGps,profile.id,turmaId,estado?.sentido]);
 async function write(work,success){
  if(escritaPendente.current)return;escritaPendente.current=true;setBusy(true);setErro('');setFeedback('');
  try{await work();if(mounted.current){setFeedback(success);await refresh();}}
  catch(e){if(mounted.current){await refresh();if(mounted.current)setErro(err(e));}}finally{escritaPendente.current=false;if(mounted.current)setBusy(false);}
 }
 async function start(){
  if(!chosenTurma)return;
  if(!window.confirm('Iniciar a viagem '+sentido+'? Os passageiros vinculados poderão acompanhar a localização quando você compartilhar o GPS.'))return;
  await write(async()=>{
   await viagens.iniciarViagem(id(turmaId),sentido);
  },'Viagem iniciada.');
 }
 async function finish(){
  if(!window.confirm('Encerrar a viagem ativa? Confira antes os embarques e desembarques pendentes.'))return;
  setSharing(false);
  await write(async()=>{
   await viagens.encerrarViagemConferida(id(turmaId),id(active),true);
  },'Viagem encerrada.');
 }
 async function cancelTrip(){
  if(!window.confirm('Cancelar a viagem ativa? A operação é registrada no servidor.'))return;
  await write(async()=>{await viagens.cancelarViagemConferida(id(turmaId),id(active));if(mounted.current)setSharing(false);},'Viagem cancelada.');
 }
 async function replaceTrip(){
  if(estado?.modalidade!=='PRIVADA'||!window.confirm('Encerrar a execução atual e iniciar uma nova viagem '+sentido+'? Nenhum passageiro pode estar embarcado.'))return;
  await write(async()=>{await viagens.reiniciarViagem(id(turmaId),sentido,id(active),()=>{if(mounted.current){setSharing(false);setEstado(null);setSnapshot(null);}});},'Nova viagem confirmada.');
 }
 async function confirmPresence(){
  if(presenca!=='NAO_VOU'&&presenca!=='LIMPAR'){
   if(['IDA','AMBOS'].includes(presenca)){
    if(coletaIda?.modo==='PARADAS_DEFINIDAS'&&!coletaIda.escolhidaId)return setErro('Escolha sua parada de ida na área Coleta privada.');
    if(coletaIda?.modo!=='PARADAS_DEFINIDAS'&&!ida)return setErro('Selecione o endereço da ida.');
   }
   if(['VOLTA','AMBOS'].includes(presenca)){
    if(coletaVolta?.modo==='PARADAS_DEFINIDAS'&&!coletaVolta.escolhidaId)return setErro('Escolha sua parada de volta na área Coleta privada.');
    if(coletaVolta?.modo!=='PARADAS_DEFINIDAS'&&!volta)return setErro('Selecione o endereço da volta.');
   }
  }
  const enderecoIda=['IDA','AMBOS'].includes(presenca)&&coletaIda?.modo!=='PARADAS_DEFINIDAS'&&ida?id(ida):undefined;
  const enderecoVolta=['VOLTA','AMBOS'].includes(presenca)&&coletaVolta?.modo!=='PARADAS_DEFINIDAS'&&volta?id(volta):undefined;
  await write(()=>presencas.salvarPresencaPassageiro(String(id(profile.id)),id(turmaId),presenca,enderecoIda,enderecoVolta),'Confirmação atualizada.');
 }
 async function directions(){
  if(consultaAbort.current)return;
  if(tipo==='EXCURSAO'){
   const p=excursionRetry.current,now=Date.now();
   if(p.escopo!==escopoGps)Object.assign(p,{ultimo:-Infinity,ate:0,bloqueio:false,escopo:escopoGps});
   if(p.bloqueio||now<p.ate||now-p.ultimo<20000)return;
   p.ultimo=now;
  }
  const requisicao=++consultaPercurso.current;
  setErro('');setFeedback('');setTrace(null);setJanelaGateway(null);setInstrucoes([]);setManobra(0);
  if(!active||!driver)return setErro('Navegação operacional disponível apenas para execução ativa do motorista.');
  if(pontos.length<2)return setErro('Roteiro com menos de dois pontos.');
  const controller=new AbortController();consultaAbort.current=controller;
  if(tipo==='EXCURSAO'&&sharing)consultaGps.current=controller;
  const vigente=()=>!controller.signal.aborted&&requisicao===consultaPercurso.current;
  try{
   if(tipo==='VIAGEM'){
    const contexto={usuarioId:id(profile.id),turmaId:id(turmaId),viagemId:id(active),sentido:estado?.sentido};
    if(!snapshot||!roteiroCompleto.length||!conferirContextoRoteiro(roteiroSelo,contexto,roteiroCompleto)||
       pontos.length!==roteiroCompleto.length||pontos.some((p,i)=>p.latitude!==roteiroCompleto[i].latitude||p.longitude!==roteiroCompleto[i].longitude))
      throw Error('Snapshot da viagem mudou. Atualize o roteiro antes de navegar.');
    const caminho='/operacoes/VIAGEM/'+id(active)+'/snapshot';
    const selo=assinaturaSnapshotWeb(contexto,snapshot);
    const conferirAtiva=async()=>{const s=await api('/rota/status-atual?turmaId='+contexto.turmaId,{signal:controller.signal});if(!vigente()||s?.status!=='ATIVA'||s.viagemId!==contexto.viagemId||s.sentido!==contexto.sentido)throw Error('A execução oficial mudou. Atualize o estado antes de navegar.');};
    await conferirAtiva();
    const atual=lerSnapshotWeb(await api(caminho,{signal:controller.signal}),contexto.viagemId,contexto.sentido);
    if(!vigente())return;
    if(assinaturaSnapshotWeb(contexto,atual)!==selo)throw Error('Snapshot da viagem mudou. Atualize o roteiro antes de navegar.');
    const percurso=await calcularGatewayWeb({snapshot:atual,contexto,uid,requisitar:apiDirections,signal:controller.signal,retentativa:retentativa.current,vigente});
    if(!vigente())return;
    const final=lerSnapshotWeb(await api(caminho,{signal:controller.signal}),contexto.viagemId,contexto.sentido);
    if(!vigente())return;
    if(assinaturaSnapshotWeb(contexto,final)!==selo)throw Error('Snapshot da viagem mudou. Atualize o roteiro antes de navegar.');
    await conferirAtiva();if(!vigente())return;
    setTrace(percurso.geometria);setInstrucoes(percurso.instrucoes);setManobra(0);
    setJanelaGateway(montarJanela(percurso,roteiroSelo,snapshot));
    setFeedback('Percurso viário autorizado: '+percurso.pendentes+' paradas pendentes. '+(percurso.restantesAposJanela>0?'Janela atual: '+percurso.destinosJanela+' destinos; '+percurso.restantesAposJanela+' aguardam conclusões oficiais. ':'')+'Distância do traçado: '+(percurso.distancia/1000).toFixed(1)+' km.');
   }else{
    const percurso=await calcularDirecoesExcursao(estado?.execucao,null,api,apiDirections,controller.signal,vigente);
    if(!vigente())return;
    setTrace(percurso.direcoes.coordenadas);setInstrucoes(percurso.direcoes.manobras.map(m=>({instruction:m.instrucao})));setManobra(0);
     progressoRef.current=percurso.progresso;setProgressoExcursao(percurso.progresso);
     setJanelaGateway({progresso:seloProgresso(percurso.progresso),inicio:0,limite:percurso.direcoes.indicesWaypoints[1],manobras:percurso.direcoes.manobras,duracao:percurso.direcoes.duracoes[0]});
    setFeedback('Trecho autorizado: paradas '+percurso.inicio+' a '+percurso.fim+'. Sem confirmar embarque ou progresso automaticamente.');
   }
  }catch(e){if(vigente()){if(tipo==='EXCURSAO'){const p=excursionRetry.current;p.ate=Date.now()+Math.max(20000,e?.tentarAposMs||0);p.bloqueio=['Orcamento','SemAcesso','Desativado','InvalidInput','TrechoLocal'].includes(e?.codigo);}setTrace(null);setJanelaGateway(null);setInstrucoes([]);setManobra(0);setErro(err(e));}}
  finally{if(consultaGps.current===controller)consultaGps.current=null;if(consultaAbort.current===controller)consultaAbort.current=null;}
 }

 useEffect(()=>{directionsRef.current=directions;});
 return <section className="be-section be-live">
  <div className="be-row"><h2>Mapa e viagens</h2><button type="button" className="be-btn" disabled={busy||load} onClick={refresh}>Atualizar estado</button></div>
  <p className="be-muted">Viagens, presença, embarques e GPS autorizados pelo backend. Localização no navegador exige HTTPS e permissão explícita.</p>
  <Aviso error={erro}/>{feedback&&<p className="be-alert" role="status">{feedback}</p>}
  <div className="be-fieldset">
   {driver&&<label>Modalidade<select disabled={busy} value={tipo} onChange={e=>{resetSelection();setTipo(e.target.value);}}><option value="VIAGEM">Turma fixa / viagem</option><option value="EXCURSAO">Excursão</option></select></label>}
   {tipo==='VIAGEM'?<label>Turma<select disabled={busy} value={turmaId} onChange={e=>{resetSelection();setTurmaId(e.target.value);}}><option value="">Selecione uma turma</option>{turmas.map(t=><option key={t.id} value={t.id}>{t.nome}</option>)}</select></label>:
   <label>Excursão<select disabled={busy} value={excursaoId} onChange={e=>{resetSelection();setExcursaoId(e.target.value);}}><option value="">Selecione uma excursão</option>{excursoes.map(e=><option value={e.id} key={e.id}>{e.titulo}</option>)}</select></label>}
   {driver&&tipo==='VIAGEM'&&<label>Sentido<select value={sentido} onChange={e=>setSentido(e.target.value)}><option value="IDA">Ida</option><option value="VOLTA">Volta</option></select></label>}
  </div>
  {tipo==='VIAGEM'&&turmaId||tipo==='EXCURSAO'&&excursaoId?<div className="be-live-stack">
   <Painel titulo="Execução atual">
    <p><strong>{load?'Consultando execução…':estado?.status==='ATIVA'?'Viagem ativa':estado?.status==='INATIVA'?'Sem viagem ativa':'Execução não confirmada'}</strong>{estado?.sentido?' · '+estado.sentido:''}{active?' · #'+active:''}</p>
    <div className="be-actions">
     {driver&&tipo==='VIAGEM'&&estado?.status==='INATIVA'&&!load&&<button className="be-btn primary" disabled={busy} onClick={start}>Iniciar {sentido==='IDA'?'ida':'volta'}</button>}
     {driver&&tipo==='VIAGEM'&&estado?.status==='ATIVA'&&<><button className="be-btn danger" disabled={busy} onClick={finish}>Encerrar viagem</button><button className="be-btn danger" disabled={busy} onClick={cancelTrip}>Cancelar viagem</button>{estado.modalidade==='PRIVADA'&&<button className="be-btn" disabled={busy} onClick={replaceTrip}>Substituir viagem privada</button>}</>}
     {driver&&active&&<button className={'be-btn '+(sharing?'danger':'primary')} onClick={()=>{setErro('');if(!navigator.geolocation){setErro('Geolocalização não disponível neste navegador.');return;}setOrientacao(null);setSharing(x=>!x);}}>{sharing?'Parar compartilhamento GPS':'Compartilhar GPS nesta aba'}</button>}
     {driver&&active&&pontos.length>=2&&<button type="button" className="be-btn" onClick={directions}>Traçar percurso rodoviário</button>}
    </div>
    <p className="be-muted">GPS: {posicao?'posição recente ('+formatPonto(posicao)+')':'sem localização atual (aguardando ou expirada)'}. Consulta a cada 10 segundos com a aba visível.</p>
    {driver&&sharing&&<p className="be-alert">Seu GPS está sendo enviado durante esta viagem. A transmissão para ao fechar, ocultar a aba ou clicar em parar. O navegador não fornece rastreamento confiável em segundo plano.</p>}
    {driver&&sharing&&orientacaoAtual&&<p className="be-muted" role="status">Orientação GPS: {orientacaoAtual.estado}{orientacaoAtual.restante!==null?' · '+Math.round(orientacaoAtual.restante)+' m restantes até a próxima parada no traçado visual':''}{orientacaoAtual.desvio?' · desvio detectado':''}{orientacaoAtual.recalculoSugerido?' · recálculo recomendado':''}{orientacaoAtual.etaMinutos!==null?' · ETA próxima parada: '+orientacaoAtual.etaMinutos+' min':''}{orientacaoAtual.manobra?' · '+orientacaoAtual.manobra+' em '+Math.round(orientacaoAtual.distanciaManobra)+' m':''}. Indicador local; as conclusões oficiais são reconhecidas pelo servidor.</p>}
     {driver&&tipo==='EXCURSAO'&&active&&<p role="status">Próxima parada oficial: {progressoExcursao?(estado?.execucao?.pontos[progressoExcursao.indicesPendentes[0]]?.nome??'Todas concluídas'):'Aguardando servidor'} {!!progressoExcursao?.indicesPendentes.length&&<button className="be-btn" disabled={busy} onClick={concluirExcursao}>Confirmar parada após resolver passageiros</button>}</p>}
     {driver&&tipo==='VIAGEM'&&snapshot&&<p role="status">Próxima parada oficial: {snapshot.pontos[snapshot.concluidas.length+1]?.nome??'Todas concluídas'}</p>}
     {driver&&instrucoes.length>0&&(!sharing||tipo==='EXCURSAO')&&<section className="be-item" aria-label="Instruções do trajeto"><h3>Navegação por etapas</h3><p className="be-muted">Guia manual de manobras do percurso. A etapa não avança automaticamente com o GPS. Respeite a sinalização e não opere a interface dirigindo.</p><p role="status" aria-live="polite"><strong>{manobra+1}/{instrucoes.length}: {instrucoes[manobra]?.instruction}</strong></p>{Number.isFinite(instrucoes[manobra]?.distance)&&<p className="be-muted">{Math.round(instrucoes[manobra].distance)} metros previstos nesta etapa</p>}<div className="be-actions"><button type="button" className="be-btn" disabled={manobra===0} onClick={()=>setManobra(i=>Math.max(0,i-1))}>Etapa anterior</button><button type="button" className="be-btn primary" disabled={manobra>=instrucoes.length-1} onClick={()=>setManobra(i=>Math.min(instrucoes.length-1,i+1))}>Próxima etapa</button></div></section>}
   </Painel>
   <Painel titulo="Mapa da operação">
    <MapaWeb pontos={pontos} posicao={posicao} rota={trace}/>
    {driver&&pontos.length>0&&<ol className="be-map-stops">{pontos.map((p,i)=><li key={i}><strong>{p.nome}</strong> ({p.tipo})</li>)}</ol>}
   </Painel>
   {!driver&&tipo==='VIAGEM'&&<Painel titulo="Minha presença de hoje">
    <p className="be-muted">Status atual: <strong>{confirmacao?.status||'Sem resposta'}</strong>. Confirme seus endereços cadastrados. A API valida se a turma utiliza coleta por paradas.</p>
    <div className="be-fieldset">
     <label>Resposta<select value={presenca} onChange={e=>setPresenca(e.target.value)}><option value="">Selecione</option><option value="AMBOS">Vou e volto</option><option value="IDA">Só ida</option><option value="VOLTA">Só volta</option><option value="NAO_VOU">Não vou</option><option value="LIMPAR">Limpar resposta</option></select></label>
     {['IDA','AMBOS'].includes(presenca)&&coletaIda?.modo==='PARADAS_DEFINIDAS'&&<p className="be-muted">Parada da ida: {coletaIda.paradas?.find(p=>p.id===coletaIda.escolhidaId)?.nome||'Selecione em Coleta privada'}</p>}
     {['IDA','AMBOS'].includes(presenca)&&coletaIda?.modo!=='PARADAS_DEFINIDAS'&&<label>Endereço da ida<select value={ida} onChange={e=>setIda(e.target.value)}><option value="">Selecione</option>{enderecos.map(e=><option key={e.id} value={e.id}>{e.apelido||e.rua}</option>)}</select></label>}
     {['VOLTA','AMBOS'].includes(presenca)&&coletaVolta?.modo==='PARADAS_DEFINIDAS'&&<p className="be-muted">Parada da volta: {coletaVolta.paradas?.find(p=>p.id===coletaVolta.escolhidaId)?.nome||'Selecione em Coleta privada'}</p>}
     {['VOLTA','AMBOS'].includes(presenca)&&coletaVolta?.modo!=='PARADAS_DEFINIDAS'&&<label>Endereço da volta<select value={volta} onChange={e=>setVolta(e.target.value)}><option value="">Selecione</option>{enderecos.map(e=><option key={e.id} value={e.id}>{e.apelido||e.rua}</option>)}</select></label>}
    </div>
    {estado?.status==='INATIVA'&&<FavoritosWeb key={JSON.stringify([uid,profile.id,driver,turmaId])} owner={profile.id} turmaId={turmaId} addresses={enderecos} coletaIda={coletaIda} coletaVolta={coletaVolta} ida={ida} volta={volta} setIda={setIda} setVolta={setVolta} busy={busy||load}/>}
    <button type="button" className="be-btn primary" disabled={busy||load||estado?.status!=='INATIVA'||!presenca} onClick={confirmPresence}>Salvar presença</button>
   </Painel>}
   {tipo==='VIAGEM'&&active&&<AlteracaoViagemWeb key={JSON.stringify([uid,profile.id,driver,turmaId,active])} api={api} viagemId={Number(active)} driver={driver} addresses={enderecos} disabled={busy||load} onChanged={refresh}/>}
   {tipo==='VIAGEM'&&<HistoricoWeb key={JSON.stringify([uid,profile.id,driver,turmaId])} api={api} turmaId={Number(turmaId)} driver={driver}/>}
   {driver&&tipo==='VIAGEM'&&estado&&!load&&<Painel titulo="Passageiros e confirmação"><p>{passageiros.length} passageiro(s) vinculados</p><div className="be-list">{passageiros.map(p=><div className="be-item" key={p.id}><strong>{p.nome}</strong> · {p.status||'Sem resposta'}</div>)}</div></Painel>}
  </div>:<p className="be-muted">Selecione uma turma ou excursão para consultar a operação.</p>}
 </section>;
}
