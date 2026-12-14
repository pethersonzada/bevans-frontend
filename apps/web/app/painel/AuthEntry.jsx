'use client';
import {criarServicosTurmas,lerAssentos,corpoDadosTurma} from '../../../../packages/operations/turmas/index.ts';
import {criarExcursoesPassageiro} from '../../../../packages/operations/excursoes/passageiro.ts';
import {criarCatalogo} from '../../../../packages/operations/rotas/catalogo.ts';
import {criarServicosPassageiros} from '../../../../packages/operations/passageiros/index.ts';
import {useCallback,useEffect,useRef,useState} from 'react';
import {obterMenuPainel,abaAtivaNoMenu,tituloDaTela} from '../lib/painel-menu.mjs';
import {NavegacaoPrincipal,MaisFerramentas} from './PainelNavegacao';
import {filtrosCatalogoIniciais,normalizarFiltrosCatalogo,lerPaginaCatalogo} from '../lib/catalogo-rotas.mjs';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import {useIdentidade,entrar,sair,consultar,consultarDirections,contaAtual,obterToken} from '../lib/sessao-web.mjs';
import {firebasePasswordReset} from '../lib/bevans-auth.mjs';
import {array,pagina,ep,diaLocal,idSeguro} from '../lib/bevans-api.mjs';
import './painel.css';
import {carregarCentralNotificacoes} from '../lib/notificacoes-web.mjs';
import {tituloEvento,notificacaoTemDestino,resolverDestinoNotificacao,parseContagemNotificacoes} from '../../../../packages/notifications/index.ts';









import {validarCancelamentoEmbarque,mensagemErroEmbarque} from '../lib/embarque-web.mjs';

// O login não precisa carregar os módulos operacionais antes da autenticação.
const ViagensWeb=dynamic(()=>import('./ViagensWeb'),{loading:()=> <p role="status" className="be-muted">Carregando módulo…</p>});
const EnderecosWeb=dynamic(()=>import('./EnderecosWeb'),{loading:()=> <p role="status" className="be-muted">Carregando módulo…</p>});
const GestaoExcursaoWeb=dynamic(()=>import('./GestaoExcursaoWeb'),{loading:()=> <p role="status" className="be-muted">Carregando módulo…</p>});
const RotasEditorWeb=dynamic(()=>import('./RotasEditorWeb'),{loading:()=> <p role="status" className="be-muted">Carregando módulo…</p>});
const ColetaPrivadaWeb=dynamic(()=>import('./ColetaPrivadaWeb'),{loading:()=> <p role="status" className="be-muted">Carregando módulo…</p>});
const ConfiguracoesWeb=dynamic(()=>import('./ConfiguracoesWeb'),{loading:()=> <p role="status" className="be-muted">Carregando módulo…</p>});
const OperacoesWeb=dynamic(()=>import('./OperacoesWeb'),{loading:()=> <p role="status" className="be-muted">Carregando módulo…</p>});
const EmbarquePublicoWeb=dynamic(()=>import('./EmbarquePublicoWeb'),{loading:()=> <p role="status" className="be-muted">Carregando módulo…</p>});
const PlanejamentoEmbarquesWeb=dynamic(()=>import('./PlanejamentoEmbarquesWeb'),{loading:()=> <p role="status" className="be-muted">Carregando módulo…</p>});

const statuses={PENDENTE:'Pendente',APROVADO:'Aprovado',REJEITADO:'Recusado',EMBARCADO:'Embarcado',AGUARDANDO:'Aguardando',DESEMBARCADO:'Desembarcado',NAO_EMBARCOU:'Não embarcou'};
const display=v=>v==null?'Não informado':statuses[v]||String(v);
const dir=v=>v==='VOLTA'?'Volta':'Ida';
const stamp=v=>v?new Date(v).toLocaleString('pt-BR'):'Data não informada';
const date=v=>/^\d{4}-\d\d-\d\d$/.test(v)?v.split('-').reverse().join('/'):v;
function Alert({error}){return error?<div role="alert" className="be-error">{error}</div>:null;}
function Empty({children='Nenhum registro encontrado.'}){return <p className="be-muted">{children}</p>;}
function Button({children,onClick,primary=false,danger=false,disabled=false}){return <button type="button" disabled={disabled} onClick={onClick} className={`be-btn ${primary?'primary':''} ${danger?'danger':''}`}>{children}</button>;}
function Panel({title,children}){return <section className="be-card"><h2>{title}</h2>{children}</section>;}
function useAsync(load, deps=[]){
 const [state,setState]=useState({data:null,error:'',loading:true});
 const [version,setVersion]=useState(0);
 const reload=useCallback(()=>setVersion(v=>v+1),[]);
 const latestLoad=useRef(load);
 const dependencyKey=JSON.stringify(deps);
 useEffect(()=>{latestLoad.current=load;});
 useEffect(()=>{
  let live=true;
  const controller=new AbortController();
  Promise.resolve().then(()=>{
   if(!live)return;
   setState(s=>({...s,error:'',loading:true}));
   return latestLoad.current(controller.signal);
  }).then(data=>{
   if(live)setState({data,error:'',loading:false});
  }).catch(error=>{
   if(live)setState({data:null,error:error instanceof Error?error.message:String(error),loading:false});
  });
  return()=>{live=false;controller.abort();};
 },[dependencyKey,version]);
 return {...state,reload};
}

function useReconciliarAvisos(reload){
 useEffect(()=>{
  const atualiza=()=>{if(navigator.onLine!==false&&document.visibilityState==='visible')reload();};
  window.addEventListener('online',atualiza);document.addEventListener('visibilitychange',atualiza);
  const timer=setInterval(atualiza,30000);
  return()=>{clearInterval(timer);window.removeEventListener('online',atualiza);document.removeEventListener('visibilitychange',atualiza);};
 },[reload]);
}
export default function AuthEntry(){
 const user=useIdentidade();
 const router=useRouter(),path=usePathname();
 const [mensagem,setMensagem]=useState('');
 useEffect(()=>{
  if(user && path==='/login')router.replace('/painel');
 },[user,path,router]);
 if(user===undefined || (user && path==='/login'))return <main id="conteudo" className="be-shell"><p role="status">Restaurando acesso…</p></main>;
 return <AreaConta key={user?.uid||'visitante'} user={user} mensagem={mensagem} setMensagem={setMensagem}/>;
}

function AreaConta({user,mensagem,setMensagem}){
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [tab,setTab]=useState('inicio');
 const [avisoDestino,setAvisoDestino]=useState(null);
 const go=aba=>{setAvisoDestino(null);setTab(aba);};
 const [showPassword,setShowPassword]=useState(false),[recovering,setRecovering]=useState(false),[notice,setNotice]=useState('');
 const api=useCallback((path,options)=>consultar(user,path,options),[user]);
 const apiDirections=useCallback((path,options)=>consultarDirections(user,path,options),[user]);
 const acesso=useAsync(async signal=>{
  if(!user)return null;
  const person=await api(ep.perfil(user.uid),{signal});
  if(!person||!Number.isSafeInteger(person.id)||person.id<=0||
    person.firebaseUid!==user.uid||!['MOTORISTA','PASSAGEIRO','ALUNO'].includes(person.tipo))
    throw Error('Esta conta não tem um perfil operacional válido.');
  return {profile:person,session:{uid:user.uid,idToken:await obterToken(user)}};
 },[user?.uid]);
 const [atualizacao,setAtualizacao]=useState(null);
 const {profile,session}=atualizacao||acesso.data||{};
 const signOut=async()=>{try{await sair(user);}catch{setError('Não foi possível sair. Tente novamente.');}};
 const isOwnSession=(uid,id)=>contaAtual(user)&&uid===user.uid&&id===profile?.id;
 async function onSubmit(e){e.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');setMensagem('');
  try{await entrar(email.trim(),password);}catch(err){setError(err.message);}finally{setBusy(false);}
 }
 if(user&&!profile)return <main id="conteudo" className="be-shell"><section className="be-card">
  {acesso.loading?<p role="status">Carregando seu perfil…</p>:<><Alert error={acesso.error||error}/><Button onClick={acesso.reload}>Tentar novamente</Button><Button onClick={signOut}>Sair da conta</Button></>}
 </section></main>;
 async function resetPassword(){if(busy)return;setBusy(true);setError('');setNotice('');try{await firebasePasswordReset(email);setNotice('Se este e-mail estiver cadastrado e o serviço permitir, você receberá instruções para redefinir a senha. Confira também a pasta de spam.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 if(!profile||!session)return <main id="conteudo" className="be-auth-screen">
  <section className="be-auth-story" aria-label="BeVans">
   <Link href="/" className="be-story-brand" aria-label="BeVans, página inicial"><Image src="/images/bevans-logo-oficial-branco.png" alt="BeVans" width={180} height={75} priority className="be-official-wordmark" /></Link>
   <div className="be-story-main"><p className="be-story-kicker">BEVANS</p><h1>O transporte do dia a dia, em um só lugar.</h1><p>Turmas, rotas e viagens com as informações que você precisa.</p>

   </div>
   <span className="be-story-bottom">BeVans · Plataforma de transporte</span>
  </section>
  <section className="be-auth-area">
   <div className="be-auth-top"><Link href="/" className="be-auth-back">← Voltar para o site</Link></div>
   <div className="be-auth-content">
    <div className="be-mobile-wordmark"><Image src="/images/vetor-com-nome-tema-claro.png" alt="BeVans" width={164} height={55} className="be-brand-light"/><Image src="/images/bevans-logo-oficial-branco.png" alt="" width={164} height={55} className="be-brand-dark"/></div>
    <p className="be-auth-eyebrow">ACESSO AO PAINEL</p><h2>Acessar minha conta</h2><p className="be-auth-description">Tudo para acompanhar suas viagens ou organizar suas rotas, em um espaço só seu.</p>
    <Alert error={error}/>{(notice||mensagem)&&<p role="status" aria-live="polite" className="be-auth-feedback">{notice||mensagem}</p>}
    <form className="be-form be-login-form" onSubmit={onSubmit}>
     <label htmlFor="bev-email">E-mail<input id="bev-email" type="email" placeholder="nome@exemplo.com" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)} disabled={busy}/></label>
     <label htmlFor="bev-password">Senha</label><div className="be-password-wrap"><input id="bev-password" type={showPassword?'text':'password'} placeholder="Digite sua senha" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/><button type="button" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?'Ocultar senha':'Mostrar senha'} aria-pressed={showPassword} disabled={busy}>{showPassword?'Ocultar':'Mostrar'}</button></div>
     <div className="be-auth-support"><button type="button" className="be-link-button" disabled={busy||recovering} onClick={()=>{setRecovering(true);setError('');setNotice('');}}>Esqueci minha senha</button></div>
     {recovering&&<div className="be-recovery"><p>Enviaremos instruções para o e-mail informado acima, se ele estiver cadastrado.</p><div className="be-actions"><Button onClick={resetPassword} disabled={busy||!email.trim()} primary>{busy?'Enviando…':'Enviar instruções'}</Button><Button onClick={()=>setRecovering(false)} disabled={busy}>Cancelar</Button></div></div>}
     <button type="submit" className="be-btn primary be-login-submit" disabled={busy}>{busy?'Verificando acesso…':'Entrar'}</button>
    </form><p className="be-auth-help"><Link href="/contato">Precisa de ajuda para acessar?</Link></p>
   </div><div className="be-auth-bottom"><Link href="/privacidade">Política de privacidade</Link><span>© {new Date().getFullYear()} BeVans</span></div>
  </section>
 </main>;
 const driver=profile.tipo==='MOTORISTA';
 const menu=obterMenuPainel(driver);
 const abaPrincipal=abaAtivaNoMenu(driver,tab);
 const tituloAtual=tituloDaTela(driver,tab);
 const firstName=(profile.nome||'').trim().split(/\s+/)[0]||'Usuário';
 return <main className="be-app" id="conteudo">
  <aside className="be-sidebar" aria-label="Navegação da plataforma">
   <Link href="/" className="be-sidebar-brand" aria-label="BeVans, voltar ao site"><Image src="/images/vetor-com-nome-tema-claro.png" alt="BeVans" width={154} height={56} className="be-official-mark be-brand-light"/><Image src="/images/bevans-logo-oficial-branco.png" alt="" width={154} height={56} className="be-official-mark be-brand-dark"/></Link>
   <div className="be-sidebar-group"><p className="be-nav-label">{driver?'MENU DO MOTORISTA':'MENU DO PASSAGEIRO'}</p><NavegacaoPrincipal itens={menu.principal} ativa={abaPrincipal} aoSelecionar={go}/><p className="be-sidebar-hint">Acesse outras funções em <strong>Mais</strong>.</p></div>
   <div className="be-sidebar-footer"><div className="be-account"><span className="be-avatar" aria-hidden="true">{firstName[0].toUpperCase()}</span><div><strong>{profile.nome||'Minha conta'}</strong><small>{driver?'Motorista':'Passageiro'}</small></div></div><button type="button" className="be-signout" onClick={signOut}>Sair da conta</button><Link href="/" className="be-site-link">Voltar ao site</Link></div>
  </aside>
  <div className="be-main-column">
   <header className="be-app-top"><div className="be-app-top-left"><Image src="/images/bevans-simbolo-oficial.png" alt="" width={30} height={30} className="be-top-mark be-brand-light"/><Image src="/images/vetor-tema-escuro.png" alt="" width={30} height={30} className="be-top-mark be-brand-dark"/><span>{driver?'Painel do motorista':'Painel do passageiro'}</span></div><div className="be-app-user"><span className="be-user-name">{profile.nome||'Minha conta'}</span><button type="button" className="be-header-account" aria-label="Abrir configurações da conta" onClick={()=>setTab('configuracoes')}><span className="be-top-avatar" aria-hidden="true">{firstName[0].toUpperCase()}</span></button></div></header>
   <NavegacaoPrincipal itens={menu.principal} ativa={abaPrincipal} aoSelecionar={go} compacta/>
   <div className="be-main-content"><Alert error={error}/><header className={`be-page-heading ${tab==='inicio'?'be-welcome-heading':''}`}><div><p className="be-page-location">{driver?'Motorista':'Passageiro'} / {tituloAtual}</p><h1>{tab==='inicio'?`Olá, ${firstName}.`:tituloAtual}</h1><p>{tab==='inicio'?(driver?'Gerencie suas turmas, solicitações e viagens a partir deste painel.':'Acompanhe seus vínculos, pedidos e informações de viagem em um só lugar.'):(tab==='mais'?'Escolha uma área para continuar.':driver?'Consulte e gerencie as informações da sua operação.':'Consulte suas informações e solicitações com segurança.')}</p></div>{tab==='inicio'&&<div className="be-welcome-actions"><div className="be-heading-date">{new Date().toLocaleDateString('pt-BR',{day:'2-digit',month:'long',year:'numeric'})}</div><button className="be-welcome-primary" type="button" onClick={()=>setTab(driver?'viagens':'rotas')}>{driver?'Acompanhar viagens':'Encontrar minha rota'} <span aria-hidden="true">→</span></button></div>}</header>
    {tab==='inicio'&&<Overview api={api} profile={profile} driver={driver} onGo={go}/>}
    {tab==='mais'&&<MaisFerramentas grupos={menu.grupos} aoSelecionar={go} motorista={driver} aoSair={signOut}/>}
    {tab==='turmas'&&<Turmas api={api} profile={profile} driver={driver}/>}
    {tab==='rotas'&&<Rotas key={JSON.stringify([profile.id,driver,avisoDestino])} api={api} profile={profile} driver={driver} aviso={avisoDestino?.area==='rotas'?avisoDestino:null}/>}
    {tab==='solicitacoes'&&<Solicitacoes api={api} profile={profile} driver={driver}/>}
    {tab==='excursoes'&&<Excursoes api={api} driver={driver}/>}
    {tab==='notificacoes'&&<Notificacoes key={JSON.stringify([session.uid,profile.id,driver])} api={api} profile={profile} driver={driver} onGo={go} onDestino={destino=>{if(!isOwnSession(session.uid,profile.id))return;setAvisoDestino(destino);setTab(destino.area);}}/>}
    {tab==='operacao'&&<OperacoesWeb key={JSON.stringify([profile.id,driver,avisoDestino])} api={api} profile={profile} driver={driver} aviso={avisoDestino?.area==='operacao'?avisoDestino:null}/>}
    {tab==='viagens'&&<ViagensWeb api={api} apiDirections={apiDirections} uid={session.uid} profile={profile} driver={driver}/>}
    {tab==='enderecos'&&<EnderecosWeb api={api} profile={profile} driver={driver}/>}
    {tab==='gestao-excursoes'&&driver&&<GestaoExcursaoWeb key={JSON.stringify([profile.id,avisoDestino])} api={api} aviso={avisoDestino?.area==='gestao-excursoes'?avisoDestino:null}/>}
    {tab==='editor-rotas'&&driver&&<RotasEditorWeb api={api} profile={profile}/>}
    {tab==='coleta'&&<ColetaPrivadaWeb api={api} profile={profile} driver={driver}/>}
    {tab==='configuracoes'&&<ConfiguracoesWeb api={api} profile={profile} driver={driver} session={session}
     isCurrent={()=>isOwnSession(session.uid,profile.id)}
     onSessionRotated={(signed,own)=>{if(!isOwnSession(session.uid,profile.id)||signed.uid!==session.uid||own.id!==profile.id)return;setAtualizacao({session:signed,profile:own});}}
     onDeletionPending={()=>{if(!isOwnSession(session.uid,profile.id))return;signOut();setMensagem('Solicitação de exclusão recebida pelo servidor (HTTP 202). Sua sessão local foi encerrada. A exclusão no Firebase continua pendente de processamento autorizado.');}}
    />}
   </div>
  </div>
 </main>;
}
function Overview({api,profile,driver,onGo}){
 const state=useAsync(async signal=>{
  const [turmas,notificacoes,naoLidas]=await Promise.allSettled([
   api(driver?ep.turmasMotorista(profile.id):ep.turmasPassageiro(profile.id),{signal}),
   api(ep.notificacoes,{signal}),api(ep.notificacoesNaoLidas,{signal})
  ]);
  return {
   turmas:turmas.status==='fulfilled'?array(turmas.value):null,
   turmasError:turmas.status==='rejected'?turmas.reason.message:'',
   notices:notificacoes.status==='fulfilled'?(notificacoes.value?.content||notificacoes.value?.itens||[]):null,
   unread:naoLidas.status==='fulfilled'?parseContagemNotificacoes(naoLidas.value):null,
  };
 },[profile.id,driver]);
 useReconciliarAvisos(state.reload);
 const latest=state.data?.turmas?.slice(0,3);
 return <div className="be-overview">
   <div className="be-overview-primary">
    <section className="be-overview-section"><div className="be-section-title"><div><h2>Suas turmas</h2><p>{driver?'Grupos que você administra.':'Turmas vinculadas à sua conta.'}</p></div><button type="button" className="be-text-action" onClick={()=>onGo('turmas')}>Ver todas →</button></div>
     {state.loading?<Empty>Carregando turmas…</Empty>:state.data?.turmasError?<Alert error={state.data.turmasError}/>:!latest?.length?<div className="be-empty-line"><p>Nenhuma turma encontrada.</p><button type="button" className="be-text-action" onClick={()=>onGo('turmas')}>Abrir turmas →</button></div>:<div className="be-overview-list">{latest.map(t=><div className="be-overview-row" key={t.id}><div className="be-list-monogram" aria-hidden="true">{(t.nome||'T').trim()[0].toUpperCase()}</div><div><strong>{t.nome||`Turma ${t.id}`}</strong><small>{[t.turno,t.destinoNome].filter(Boolean).join(' · ')||'Informações da turma'}</small></div><span className="be-row-id">#{t.id}</span></div>)}</div>}
    </section>
    <section className="be-overview-section be-overview-actions"><div className="be-section-title"><div><h2>{driver?'Gerenciar operação':'Sua jornada'}</h2><p>{driver?'Atalhos para as tarefas do motorista.':'Atalhos para acompanhar suas viagens.'}</p></div></div><div className="be-shortcuts">
     {(driver?[["solicitacoes","Analisar solicitações","Vínculos e pedidos de embarque"],["viagens","Mapa e viagens","Operação e acompanhamento"],["editor-rotas","Editar rotas","Configurar itinerários"],["gestao-excursoes","Gerir excursões","Organizar saídas e participantes"]]:[["rotas","Encontrar rotas","Itinerários e horários disponíveis"],["solicitacoes","Minhas solicitações","Acompanhar pedidos e aprovações"],["viagens","Acompanhar viagens","Mapa e informações autorizadas"],["notificacoes","Ver notificações","Atualizações da sua conta"]]).map(([key,title,desc])=><button key={key} type="button" onClick={()=>onGo(key)}><span><strong>{title}</strong><small>{desc}</small></span><span aria-hidden="true">→</span></button>)}
    </div></section>
   </div>
   <aside className="be-overview-aside"><div className="be-section-title"><div><h2>Notificações</h2><p>Atualizações da sua conta</p></div></div>
    {state.loading?<Empty>Consultando…</Empty>:state.data?.notices===null?<p className="be-muted">Não foi possível consultar o histórico agora.</p>:<><div className="be-notice-total"><strong>{state.data?.unread??'—'}</strong><span>não lidas</span></div>{state.data?.notices?.length?<div className="be-notice-preview">{state.data.notices.slice(0,3).map(n=><div key={n.id}><strong>{n.titulo}</strong><small>{n.mensagem}</small></div>)}</div>:<p className="be-muted">Nenhum aviso registrado no histórico.</p>}</>}
    <button type="button" className="be-text-action" onClick={()=>onGo('notificacoes')}>Abrir central de notificações →</button><hr className="be-divider"/><button type="button" className="be-text-action" onClick={state.reload}>Atualizar informações</button>
   </aside>
  </div>;
}
function Turmas({api,profile,driver}){
 const servicos=criarServicosTurmas(api),vinculos=criarServicosPassageiros(api);
 const data=useAsync(s=>driver?servicos.listarTurmasMotorista(profile.id,s):servicos.listarTurmasPassageiro(profile.id,s),[driver,profile.id]);
 const lock=useRef(false),criacaoPendente=useRef(null);
 const [codigo,setCodigo]=useState(''),[joining,setJoining]=useState(false),[creating,setCreating]=useState(false),[nome,setNome]=useState(''),[turno,setTurno]=useState(''),[capacidade,setCapacidade]=useState(10),[sucesso,setSucesso]=useState(''),[feedback,setFeedback]=useState(''),[busy,setBusy]=useState(false);
 async function join(e){e.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setFeedback('');setSucesso('');try{await vinculos.solicitarEntrada(profile.id,codigo);setJoining(false);setCodigo('');setSucesso('Solicitação enviada. Aguarde a aprovação do motorista.');data.reload();}catch(error){setFeedback(error.message);}finally{lock.current=false;setBusy(false);}}
 async function create(e){
  e.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setFeedback('');setSucesso('');
  try{
   const body=corpoDadosTurma(nome,turno,lerAssentos(String(capacidade)));
   const corresponde=t=>t.nome===body.nome&&t.turno===body.turno&&t.capacidade===body.capacidade;
   let intent=criacaoPendente.current;
   if(intent&&JSON.stringify(intent.body)!==JSON.stringify(body))throw Error('Confira a criação anterior antes de alterar o formulário.');
   if(!intent){
    intent={body,anteriores:(await servicos.listarTurmasMotorista(profile.id)).map(t=>t.id),id:null};criacaoPendente.current=intent;
    try{intent.id=(await servicos.criarTurma(String(profile.id),body.nome,body.turno,body.capacidade)).id;}
    catch(error){if(error.status>=400&&error.status<500&&error.status!==408)criacaoPendente.current=null;throw error;}
   }
   const lista=await servicos.listarTurmasMotorista(profile.id),encontradas=lista.filter(t=>(intent.id?t.id===intent.id:!intent.anteriores.includes(t.id))&&corresponde(t));
   if(encontradas.length!==1)throw Error('Criação não confirmada. Confira a lista; uma nova tentativa neste formulário apenas consulta, sem repetir o POST.');
   criacaoPendente.current=null;setSucesso('Turma criada.');setCreating(false);setNome('');setTurno('');data.reload();
  }catch(error){setFeedback(error.message);data.reload();}finally{lock.current=false;setBusy(false);}
 }
 return <section className="be-section"><div className="be-row"><h2>Turmas {driver?'gerenciadas':'vinculadas'}</h2><div className="be-actions"><Button onClick={data.reload}>Atualizar</Button>{driver?<Button primary onClick={()=>setCreating(v=>!v)}>Nova turma</Button>:<Button primary onClick={()=>setJoining(v=>!v)}>Entrar com convite</Button>}</div></div><Alert error={data.error||feedback}/>{sucesso&&<p role="status">{sucesso}</p>}
 {joining&&!driver&&<Panel title="Solicitar entrada em turma"><p className="be-muted">Peça o código ao motorista. Sua entrada dependerá da aprovação dele.</p><form onSubmit={join} className="be-form"><label>Código da turma<input required autoComplete="off" maxLength={128} value={codigo} onChange={e=>setCodigo(e.target.value)}/></label><button className="be-btn primary" disabled={busy}>Enviar solicitação</button></form></Panel>}
 {creating&&driver&&<Panel title="Cadastrar turma"><p className="be-muted">Cadastro de turma. Para configurar paradas e pontos de coleta, use as áreas Coleta privada e Endereços e pontos.</p><form className="be-form" onSubmit={create}><label>Nome<input required value={nome} onChange={e=>setNome(e.target.value)}/></label><label>Turno<input required value={turno} onChange={e=>setTurno(e.target.value)}/></label><label>Assentos<input type="number" min="1" max="2147483647" required value={capacidade} onChange={e=>setCapacidade(e.target.value)}/></label><button className="be-btn primary" disabled={busy}>Criar turma</button></form></Panel>}
 {data.loading?<Empty>Carregando…</Empty>:data.error?null:!data.data?.length?<Empty>Nenhuma turma disponível para esta conta.</Empty>:<div className="be-grid">{data.data.map(t=><Panel key={t.id} title={t.nome||`Turma ${t.id}`}><p>{t.turno}</p><p className="be-muted">Turma #{t.id} · Capacidade: {t.capacidade??'não configurada'}</p><p className="be-muted">Origem: {t.origemNome||'Não cadastrada'}</p><p className="be-muted">Destino: {t.destinoNome||'Não cadastrado'}</p>{driver&&t.codigoConvite&&<p>Código de convite: <strong>{t.codigoConvite}</strong></p>}{driver&&<GestaoTurma api={api} profile={profile} turma={t} reload={data.reload} onResult={setSucesso}/>}</Panel>)}</div>}</section>;
}
function GestaoTurma({api,profile,turma,reload,onResult}){
 const [open,setOpen]=useState(false),[nome,setNome]=useState(turma.nome||''),[turno,setTurno]=useState(turma.turno||''),[capacidade,setCapacidade]=useState(String(turma.capacidade??'')),[feedback,setFeedback]=useState(''),[sucesso,setSucesso]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false),base=useRef(turma),servicos=criarServicosTurmas(api),passageiros=criarServicosPassageiros(api);
 const detalhes=useAsync(async s=>open?Promise.all([servicos.consultarVagasTurma(turma.id,s),passageiros.fetchPassageirosTurma(turma.id,s)]):null,[open,turma.id,profile.id]);
 async function executar(fn,msg){if(lock.current)return;lock.current=true;setBusy(true);setFeedback('');setSucesso('');try{await fn();setSucesso(msg);onResult(msg);reload();}catch(e){setFeedback(e.message);detalhes.reload();}finally{lock.current=false;setBusy(false);}}
 function abrir(){base.current=turma;setNome(turma.nome||'');setTurno(turma.turno||'');setCapacidade(String(turma.capacidade??''));setOpen(v=>!v);}
 return <><Button onClick={abrir}>{open?'Fechar gestão':'Gerenciar turma'}</Button>{open&&<div className="be-form"><Alert error={feedback||detalhes.error}/>{sucesso&&<p role="status">{sucesso}</p>}{detalhes.loading?<Empty>Consultando turma…</Empty>:detalhes.data&&<><p>Ocupados: {detalhes.data[0].ocupados} · Disponíveis: {detalhes.data[0].disponiveis??'não configuradas'}</p><form onSubmit={e=>{e.preventDefault();executar(()=>servicos.salvarDadosTurma(profile.id,base.current,nome,turno,lerAssentos(capacidade)),'Dados da turma atualizados.');}} className="be-form"><label>Nome da turma<input required value={nome} onChange={e=>setNome(e.target.value)}/></label><label>Turno da turma<input required value={turno} onChange={e=>setTurno(e.target.value)}/></label><label>Capacidade da turma<input required type="number" min="1" max="2147483647" value={capacidade} onChange={e=>setCapacidade(e.target.value)}/></label><button className="be-btn primary" disabled={busy}>Salvar dados da turma</button></form><Button disabled={busy} onClick={()=>{if(window.confirm('Regenerar o código de convite?'))executar(()=>servicos.regenerarCodigoTurma(turma.id),'Código regenerado.');}}>Regenerar código</Button><h3>Passageiros aprovados</h3>{detalhes.data[1].length?detalhes.data[1].map(p=><div className="be-item" key={p.id}><strong>{p.nome}</strong><p>{p.status||'Sem confirmação de presença'}</p><Button disabled={busy} onClick={()=>{if(window.confirm('Remover este passageiro da turma?'))executar(()=>passageiros.removerPassageiroTurma(turma.id,p.id),'Passageiro removido.');}}>Remover passageiro</Button></div>):<Empty>Nenhum passageiro aprovado.</Empty>}</>}</div>}</>;
}
function Rotas({api,driver,aviso,profile}){
 const catalogo=criarCatalogo(api);
 const [vaga,setVaga]=useState('');
 const [filtros,setFiltros]=useState(()=>({...filtrosCatalogoIniciais}));
 const [aplicados,setAplicados]=useState(()=>({}));
 const [paginaAtual,setPaginaAtual]=useState(0);
 const [selected,setSelected]=useState(null),[route,setRoute]=useState(null),[feedback,setFeedback]=useState(''),[busy,setBusy]=useState(false);
 const list=useAsync(async s=>{
  const resposta=await api(driver?ep.rotas:ep.catalogo({...aplicados,pagina:String(paginaAtual)}),{signal:s});
  const page=driver?{itens:array(resposta),total:resposta.length,pagina:0,totalPaginas:1}:lerPaginaCatalogo(resposta);
  if(!driver&&page.pagina!==paginaAtual)throw Error('A API retornou outra página de resultados.');
  return page;
 },[driver,aplicados,paginaAtual]);
 const resultados=list.data?.itens;
 const [loadingDetails,setLoadingDetails]=useState(false);
 const routeRequest=useRef(0);
 function limparDetalhes(){
  routeRequest.current++;
  setSelected(null);setRoute(null);setLoadingDetails(false);setFeedback('');setVaga('');
 }
 function pesquisar(e){
  e.preventDefault();
  try{
   const novos=normalizarFiltrosCatalogo(filtros);
   limparDetalhes();
   setPaginaAtual(0);
   setAplicados(novos);
   if(JSON.stringify(novos)===JSON.stringify(aplicados)&&paginaAtual===0)list.reload();
  }catch(error){setFeedback(error instanceof Error?error.message:'Filtros inválidos.');}
 }
 function limparFiltros(){
  limparDetalhes();
  setFiltros({...filtrosCatalogoIniciais});
  setAplicados({});
  setPaginaAtual(0);
  if(!Object.keys(aplicados).length&&paginaAtual===0)list.reload();
 }
 function mudarPagina(nova){
  if(!Number.isSafeInteger(nova)||nova<0||nova>=(list.data?.totalPaginas??0))return;
  limparDetalhes();
  setPaginaAtual(nova);
 }
 const open=useCallback(async(id)=>{
  const request=++routeRequest.current;
  setFeedback('');setRoute(null);setSelected(id);setLoadingDetails(true);setVaga('');
  try{
   const r=await api(ep.rota(id));
   if(r?.id!==id)throw Error('O servidor retornou outra rota.');
   if(request===routeRequest.current)setRoute(r);
  }catch(e){if(request===routeRequest.current)setFeedback(e instanceof Error?e.message:'Não foi possível consultar a rota.');}
  finally{if(request===routeRequest.current)setLoadingDetails(false);}
 },[api]);
 useEffect(()=>{let live=true;if(aviso?.id)Promise.resolve().then(()=>{if(live)void open(aviso.id);});return()=>{live=false;routeRequest.current++;};},[aviso,open]);
 async function write(task){
  if(busy)return;
  const consulta=routeRequest.current;
  setBusy(true);setFeedback('');
  try{
   await task();
   list.reload();
   if(selected&&consulta===routeRequest.current)await open(selected);
  }catch(e){list.reload();if(consulta===routeRequest.current)setFeedback(e.message);}
  finally{setBusy(false);}
 }
 return <section className="be-section"><div className="be-row"><h2>{driver?'Gerenciamento de rotas públicas':'Catálogo de rotas públicas'}</h2><Button onClick={list.reload}>Atualizar</Button></div><Alert error={list.error||feedback}/>
 {!driver&&<form className="be-catalogo-form" onSubmit={pesquisar} aria-label="Filtros de rotas">
  <div className="be-catalogo-fields">
   <label>Buscar rotas<input maxLength={160} placeholder="Nome, destino, campus ou região" value={filtros.q} onChange={e=>setFiltros(p=>({...p,q:e.target.value}))}/></label>
   <label>Cidade de operação<input maxLength={160} placeholder="Ex.: Recife" value={filtros.cidade} onChange={e=>setFiltros(p=>({...p,cidade:e.target.value}))}/></label>
   <label>Destino<input maxLength={160} placeholder="Destino da rota" value={filtros.destino} onChange={e=>setFiltros(p=>({...p,destino:e.target.value}))}/></label>
   <label>Campus<input maxLength={160} value={filtros.campus} onChange={e=>setFiltros(p=>({...p,campus:e.target.value}))}/></label><label>Região<input maxLength={160} value={filtros.regiao} onChange={e=>setFiltros(p=>({...p,regiao:e.target.value}))}/></label><label>Turno<input maxLength={160} placeholder="Ex.: Manhã" value={filtros.turno} onChange={e=>setFiltros(p=>({...p,turno:e.target.value}))}/></label>
   <label>Categoria<select value={filtros.categoria} onChange={e=>setFiltros(p=>({...p,categoria:e.target.value}))}>
    <option value="">Todas as categorias</option><option value="UNIVERSITARIA">Universitária</option><option value="ESCOLAR">Escolar</option><option value="OUTROS">Outras</option>
   </select></label>
   <label>Dia de operação<select value={filtros.dia} onChange={e=>setFiltros(p=>({...p,dia:e.target.value}))}>
    <option value="">Todos os dias</option>
    {[['MONDAY','Segunda-feira'],['TUESDAY','Terça-feira'],['WEDNESDAY','Quarta-feira'],['THURSDAY','Quinta-feira'],['FRIDAY','Sexta-feira'],['SATURDAY','Sábado'],['SUNDAY','Domingo']].map(([v,n])=><option key={v} value={v}>{n}</option>)}
   </select></label>
  </div>
  <div className="be-catalogo-actions">
   <label className="be-catalogo-check"><input type="checkbox" checked={filtros.somenteComVagas} onChange={e=>setFiltros(p=>({...p,somenteComVagas:e.target.checked}))}/>Somente com vagas</label>
   <label className="be-catalogo-check"><input type="checkbox" checked={filtros.somenteFavoritas} onChange={e=>setFiltros(p=>({...p,somenteFavoritas:e.target.checked}))}/>Somente favoritas</label>
   <button type="submit" className="be-btn primary" disabled={busy||list.loading}>Buscar rotas</button>
   <button type="button" className="be-btn" onClick={limparFiltros} disabled={busy}>Limpar filtros</button>
  </div>
  <p className="be-muted">Os filtros são aplicados ao selecionar “Buscar rotas”. Os resultados exibem apenas informações públicas autorizadas.</p>
 </form>}
 {list.loading?<Empty>Consultando rotas…</Empty>:!resultados?.length?<Empty>{list.error?'Não foi possível carregar as rotas. Tente atualizar.':'Nenhuma rota encontrada para os filtros informados.'}</Empty>:<div className="be-grid">{resultados.map(r=><Panel key={r.id} title={r.nome}><p>{r.cidade} {r.modo?`· ${r.modo}`:''}</p><p className="be-muted">{r.destinoNome||r.destino||''}</p><p className="be-muted">{driver?(r.publicada?'Publicada':'Não publicada'):`Vagas: ${r.vagas?.disponiveis??'indisponível'}`}</p><div className="be-actions"><Button onClick={()=>open(r.id)}>Detalhes oficiais</Button>{!driver&&<Button disabled={busy} onClick={()=>write(async()=>{await catalogo.alterarFavorito(r.id,!r.favorita);})}>{r.favorita?'Remover favorito':'Favoritar'}</Button>}</div></Panel>)}</div>}
 {!driver&&!list.loading&&!list.error&&list.data&&<nav className="be-catalogo-pagination" aria-label="Paginação do catálogo">
   <p role="status" className="be-muted">{list.data.total} {list.data.total===1?'rota encontrada':'rotas encontradas'}{list.data.totalPaginas>0?` · Página ${list.data.pagina+1} de ${list.data.totalPaginas}`:''}</p>
   {list.data.totalPaginas>1&&<div className="be-actions">
    <button className="be-btn" type="button" disabled={busy||paginaAtual===0} onClick={()=>mudarPagina(paginaAtual-1)}>Anterior</button>
    <button className="be-btn" type="button" disabled={busy||paginaAtual>=list.data.totalPaginas-1} onClick={()=>mudarPagina(paginaAtual+1)}>Próxima</button>
   </div>}
  </nav>}
 {selected&&loadingDetails&&<p role="status" className="be-muted">Carregando a rota selecionada…</p>}
 {selected&&!loadingDetails&&!route&&!feedback&&<Empty>Não foi possível apresentar os detalhes da rota.</Empty>}
 {route&&<Panel title={`Rota: ${route.nome}`}><p>{route.origemNome} → {route.destinoNome}</p><p>{route.modo} · {route.categoria} · IDA {route.horarioIda||'não configurada'} · VOLTA {route.horarioVolta||'não configurada'}</p><p className="be-muted">Dias: {route.dias?.join(', ')}</p><h3>Paradas</h3>{route.paradas?.length?<div className="be-list">{route.paradas.map((p,i)=><div key={p.id||i} className="be-item">{i+1}. {p.nome}</div>)}</div>:<Empty>Sem paradas cadastradas.</Empty>}
 {driver?<><p className="be-alert">A publicação altera o catálogo. Confira os dados e confirme conscientemente.</p><div className="be-actions"><Button disabled={busy} onClick={()=>write(async()=>{if(!window.confirm(`${route.publicada?'Despublicar':'Publicar'} a rota ${route.nome}?`))return;const r=await api(`/rotas-publicas/${idSeguro(route.id)}/publicacao`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({valor:!route.publicada})});if(!r||r.publicada===route.publicada)throw Error('O servidor não confirmou a publicação.');})}>{route.publicada?'Despublicar rota':'Publicar rota'}</Button></div></>:<><VinculoRotaWeb key={route.id} api={api} profile={profile} rota={route} vaga={vaga} setVaga={setVaga}/><EmbarquePublicoWeb key={route.id} api={api} rota={route} onChanged={list.reload}/></>}
 </Panel>}</section>;
}

function VinculoRotaWeb({api,profile,rota,vaga,setVaga}){
 const vinculos=useAsync(s=>criarServicosTurmas(api).listarTurmasPassageiro(profile.id,s),[profile.id,rota.id]);
 const trava=useRef(false);
 const [busy,setBusy]=useState(false);
 async function pedir(){
  if(trava.current||vaga||!window.confirm('Solicitar vínculo com esta rota?'))return;
  trava.current=true;setBusy(true);
  try{const r=await criarCatalogo(api).solicitarVagaRota(rota.id);setVaga(r.status==='APROVADO'?'Vínculo aprovado.':'Solicitação pendente de aprovação.');}
  catch{setVaga('Resultado não confirmado. Consulte suas solicitações antes de repetir.');}
  finally{vinculos.reload();setBusy(false);}
 }
 if(!Number.isSafeInteger(rota.turmaId)||rota.turmaId<=0)return null;
 return <section className="be-section"><h3>Vínculo com a turma</h3><Alert error={vinculos.error}/>{vinculos.data?.some(t=>t.id===rota.turmaId)?<p>Você já possui vínculo com esta turma.</p>:<Button disabled={busy||vinculos.loading||!!vinculos.error||!!vaga} onClick={pedir}>Solicitar vaga na rota</Button>}{vaga&&<p role="status">{vaga}</p>}</section>;
}
function Solicitacoes({api,profile,driver}){
 const servicos=criarServicosTurmas(api),passageiros=criarServicosPassageiros(api);
 const state=useAsync(async signal=>{
  if(!driver)return {pessoais:array(await api(ep.embarques,{signal})),turmas:await servicos.listarTurmasPassageiro(profile.id,signal)};
  const turmas=await servicos.listarTurmasMotorista(profile.id,signal);
  const [rotas,vinculos]=await Promise.all([api(ep.rotas,{signal}).then(array),passageiros.listarVinculosPendentes(turmas,signal)]);
  return {turmas,rotas,vinculos};
 },[driver,profile.id]);
 const [rotaId,setRotaId]=useState(''),[data,setData]=useState(diaLocal),[sentido,setSentido]=useState('IDA');
 const pedidos=useAsync(s=>driver&&rotaId?api(ep.embarquesRota(rotaId,data,sentido),{signal:s}).then(array):Promise.resolve([]),[driver,rotaId,data,sentido]);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function approve(path,method,body,label,verificar,executar){if(busy||!window.confirm(`Confirmar: ${label}?`))return;setBusy(true);setError('');try{const r=executar?await executar():await api(path,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});if(verificar&&!verificar(r))throw Error('O servidor não confirmou a análise. Atualize antes de repetir.');state.reload();pedidos.reload();}catch(e){setError(mensagemErroEmbarque(e));state.reload();pedidos.reload();}finally{setBusy(false);}}
 async function cancel(id){if(busy||!window.confirm('Cancelar este pedido PENDENTE? A operação será registrada no servidor.'))return;setBusy(true);setError('');try{const r=await api('/embarques/'+idSeguro(id),{method:'DELETE'});validarCancelamentoEmbarque(r,id);state.reload();}catch(e){setError(mensagemErroEmbarque(e));state.reload();}finally{setBusy(false);}}
 return <section className="be-section"><div className="be-row"><h2>Solicitações oficiais</h2><Button onClick={()=>{state.reload();pedidos.reload();}}>Atualizar</Button></div><Alert error={state.error||pedidos.error||error}/>{state.loading?<Empty>Carregando solicitações…</Empty>:state.error?null:driver?<><Panel title="Vínculos pendentes">{!state.data?.vinculos?.length?<Empty>Nenhum vínculo pendente.</Empty>:<div className="be-list">{state.data.vinculos.map(p=><div key={p.id} className="be-item"><strong>{p.aluno?.nome||'Passageiro'}</strong><p>Turma: {p.turma.nome}</p><div className="be-actions"><Button disabled={busy} primary onClick={()=>approve(null,null,null,'aprovar vínculo',null,()=>passageiros.analisarVinculo(p.id,'APROVADO'))}>Aprovar</Button><Button disabled={busy} onClick={()=>approve(null,null,null,'recusar vínculo',null,()=>passageiros.analisarVinculo(p.id,'REJEITADO'))}>Recusar</Button></div></div>)}</div>}</Panel><section className="be-section"><Panel title="Pedidos de embarque"><div className="be-fieldset"><label>Rota<select value={rotaId} onChange={e=>setRotaId(e.target.value)}><option value="">Selecione uma rota</option>{state.data?.rotas?.map(r=><option key={r.id} value={r.id}>{r.nome}</option>)}</select></label><label>Data<input type="date" value={data} onChange={e=>setData(e.target.value)}/></label><label>Sentido<select value={sentido} onChange={e=>setSentido(e.target.value)}><option>IDA</option><option>VOLTA</option></select></label></div>{pedidos.loading&&rotaId?<Empty>Consultando…</Empty>:pedidos.error?null:!pedidos.data?.length?<Empty>Sem pedidos nessa data e sentido.</Empty>:<div className="be-list">{pedidos.data.map(p=><div key={p.id} className="be-item"><strong>{p.nomePonto||`Parada ${p.paradaId}`}</strong><p>{date(p.dataOperacao)} · {dir(p.sentido)} · {display(p.status)}</p>{p.status==='PENDENTE'&&<div className="be-actions"><Button disabled={busy} primary onClick={()=>approve(ep.analisarEmbarque(p.id),'PUT',{status:'APROVADO'},'aprovar embarque',r=>r?.id===p.id&&r.status==='APROVADO')}>Aprovar</Button><Button disabled={busy} onClick={()=>approve(ep.analisarEmbarque(p.id),'PUT',{status:'REJEITADO'},'recusar embarque',r=>r?.id===p.id&&r.status==='REJEITADO')}>Recusar</Button></div>}</div>)}</div>}{rotaId&&<PlanejamentoEmbarquesWeb key={rotaId+'-'+data+'-'+sentido} api={api} rotaId={rotaId} data={data} sentido={sentido}/>}</Panel></section></>:<div className="be-grid"><Panel title="Vínculos aprovados">{state.data?.turmas?.length?state.data.turmas.map(t=><div className="be-item" key={t.id}>{t.nome}</div>):<Empty>Nenhuma turma vinculada.</Empty>}</Panel><Panel title="Meus pedidos de embarque">{state.data?.pessoais?.length?state.data.pessoais.map(p=><div className="be-item" key={p.id}><strong>{display(p.status)}</strong><p>{date(p.dataOperacao)} · {dir(p.sentido)} · {p.nomePonto||`Parada ${p.paradaId}`}</p>{p.status==='PENDENTE'&&<Button disabled={busy} onClick={()=>cancel(p.id)}>Cancelar pedido pendente</Button>}</div>):<Empty>Nenhum pedido registrado.</Empty>}</Panel></div>}</section>;
}
function ExcursoesPassageiroWeb({api}){
 const [pagina,setPagina]=useState(0),[credencial,setCredencial]=useState(''),[erro,setErro]=useState(''),[busy,setBusy]=useState(false);
 const trava=useRef(false);
 const estado=useAsync(s=>criarExcursoesPassageiro(api).listar(pagina,s),[pagina]);
 async function vincular(e){e.preventDefault();if(trava.current)return;trava.current=true;setBusy(true);setErro('');
 try{await criarExcursoesPassageiro(api).vincular(credencial);setCredencial('');}
 catch{setErro('Não foi possível confirmar o vínculo. Consulte a lista antes de repetir.');}
 finally{trava.current=false;setBusy(false);estado.reload();}}
 return <Panel title="Minhas excursões"><p>Use o convite do organizador para realizar uma inscrição e a credencial individual para vinculá-la à conta.</p><form onSubmit={vincular}><label>Credencial individual<input type="password" value={credencial} autoComplete="off" onChange={e=>setCredencial(e.target.value)}/></label><button className="be-btn" disabled={busy||!credencial.trim()}>Vincular inscrição</button></form><Alert error={erro||estado.error}/><Button onClick={estado.reload}>Atualizar</Button>{estado.loading?<Empty>Consultando inscrições…</Empty>:estado.data?.itens.length?estado.data.itens.map(i=><div key={i.inscricaoId} className="be-item"><strong>{i.titulo}</strong><p>{i.destinoNome} · {stamp(i.partidaEm)} · {i.estadoInscricao}</p></div>):<Empty>Nenhuma inscrição vinculada.</Empty>}<Button disabled={pagina===0||estado.loading} onClick={()=>setPagina(p=>p-1)}>Anterior</Button><Button disabled={estado.loading||pagina+1>=(estado.data?.totalPaginas??0)} onClick={()=>setPagina(p=>p+1)}>Próxima</Button><p><Link href="/convite">Acessar inscrição individual para consulta e cancelamento</Link></p></Panel>;
}
function Excursoes({api,driver}){
 const state=useAsync(s=>driver?api(ep.excursoes,{signal:s}).then(pagina):Promise.resolve([]),[driver]);
 const [id,setId]=useState(null),[exec,setExec]=useState(null),[error,setError]=useState(''),[loadingExec,setLoadingExec]=useState(false);
 const execRequest=useRef(0);
 async function load(id){
  const request=++execRequest.current;
  setId(id);setExec(null);setError('');setLoadingExec(true);
  try{const x=array(await api(ep.execucoes(id)));if(request===execRequest.current)setExec(x);}
  catch(e){if(request===execRequest.current)setError(e instanceof Error?e.message:'Não foi possível consultar as execuções.');}
  finally{if(request===execRequest.current)setLoadingExec(false);}
 }
 if(!driver)return <ExcursoesPassageiroWeb api={api}/>;
 return <section className="be-section"><div className="be-row"><h2>Excursões</h2><Button onClick={state.reload}>Atualizar</Button></div><Alert error={state.error||error}/>{state.loading?<Empty>Carregando…</Empty>:!state.data?.length?<Empty>Nenhuma excursão encontrada.</Empty>:<div className="be-grid">{state.data.map(e=><Panel key={e.id} title={e.titulo}><p>{e.origemNome||'Origem'} → {e.destinoNome}</p><p>Partida: {stamp(e.partidaEm)}</p><p>Volta: {stamp(e.retornoEm)}</p><p className="be-muted">{display(e.estado)} · {e.capacidade} assentos</p><Button onClick={()=>load(e.id)}>Consultar execuções</Button></Panel>)}</div>}
 {id&&<section className="be-section"><Panel title={`Execuções da excursão #${id}`}><Button onClick={()=>load(id)}>Atualizar execuções</Button>{loadingExec?<p role="status" className="be-muted">Carregando execuções…</p>:error?<Empty>Não foi possível apresentar as execuções. Tente atualizar.</Empty>:!exec?.length?<Empty>Não existe execução registrada. O início exige prévia, versão salva e validação dos participantes no aplicativo.</Empty>:<div className="be-list">{exec.map(v=><div className="be-item" key={v.id}><strong>Execução #{v.id} · {dir(v.sentido)} · {display(v.estado)}</strong><p>{v.pontos?.length||0} pontos no roteiro oficial</p></div>)}</div>}</Panel></section>}</section>;
}
function Notificacoes({api,profile,driver,onGo,onDestino}){
 const [paginaAtual,setPagina]=useState(0);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [feedback,setFeedback]=useState('');
 const trava=useRef(false),destinoConsulta=useRef(null);
 useEffect(()=>()=>destinoConsulta.current?.abort(),[]);
 const state=useAsync(signal=>carregarCentralNotificacoes(api,paginaAtual,signal),[paginaAtual]);
 useReconciliarAvisos(state.reload);
 async function abrir(n){
  if(trava.current||state.loading||state.error)return;
  trava.current=true;setBusy(true);setError('');const c=new AbortController();destinoConsulta.current=c;
  try{const target=await resolverDestinoNotificacao(api,n,driver,profile.id,c.signal);if(!c.signal.aborted)onDestino(target);}
  catch(e){if(!c.signal.aborted)setError(e.message||'O destino deste aviso não está disponível.');}
  finally{trava.current=false;if(!c.signal.aborted)setBusy(false);}
 }
 const dados=state.data;
 const indisponivel=busy||state.loading||!!state.error;
 async function alterar(path,options,mensagem,limpeza=false){
  if(trava.current||indisponivel)return;
  if(limpeza&&!window.confirm('Limpar todas as notificações da sua conta?'))return;
  trava.current=true;setBusy(true);setError('');setFeedback('');
  try{
   await api(path,options);
   setFeedback(mensagem);
   if(limpeza)setPagina(0);
  }catch(e){
   setError(e.message||'Não foi possível confirmar a operação. Confira o histórico.');
  }finally{
   // Mesmo após timeout, consultar o estado oficial antes de permitir nova ação.
   state.reload();trava.current=false;setBusy(false);
  }
 }
 function navegar(n){setError('');setFeedback('');setPagina(n);}
 return <section className="be-section">
  <div className="be-row"><h2>Central de notificações</h2><Button disabled={busy||state.loading} onClick={state.reload}>Atualizar</Button></div>
  <Alert error={state.error||error}/>
  {feedback&&<p role="status">{feedback}</p>}
  {dados&&!state.loading&&<p role="status" className="be-muted">{dados.naoLidas} não lidas · {dados.total} no histórico</p>}
  <div className="be-actions">
   <Button disabled={indisponivel||!dados?.naoLidas} onClick={()=>alterar(ep.notificacoesLerTodas,{method:'PUT'},'Notificações marcadas como lidas.')}>Marcar todas como lidas</Button>
   <Button danger disabled={indisponivel||!dados?.total} onClick={()=>alterar(ep.notificacoesLimpar,{method:'DELETE',expectedStatus:204},'Histórico limpo.',true)}>Limpar histórico</Button>
  </div>
  <Panel title="Histórico recebido pelo servidor">
   {state.loading?<p role="status" className="be-muted">Consultando…</p>:state.error?<Button onClick={state.reload}>Tentar novamente</Button>:!dados?.itens.length?<><Empty>Nenhuma notificação nesta página.</Empty>{!dados?.total&&<Button primary onClick={()=>onGo('solicitacoes')}>Ver solicitações diretamente</Button>}</>:<div className="be-list">{dados.itens.map(n=><div key={n.id} className="be-item">
    <div className="be-row"><strong>{tituloEvento(n)}</strong><span className="be-chip">{n.contextoTipo}</span></div>
    <p>{n.mensagem}</p><p className="be-muted">{stamp(n.criadaEm)} · {n.lidaEm?'Lida':'Não lida'}</p>
    <div className="be-actions">{notificacaoTemDestino(n,driver)&&<Button disabled={indisponivel} onClick={()=>abrir(n)}>{['TURMA','SOLICITACAO_VAGA','EMBARQUE'].includes(n.contextoTipo)?'Consultar solicitações':'Abrir destino do aviso'}</Button>}{!n.lidaEm&&<Button disabled={indisponivel} onClick={()=>alterar(ep.notificacaoLida(n.id),{method:'PUT'},'Notificação marcada como lida.')}>Marcar como lida</Button>}</div>
   </div>)}</div>}
   {dados&&!state.loading&&dados.totalPaginas>1&&<nav aria-label="Paginação de notificações" className="be-actions">
    <Button disabled={indisponivel||dados.pagina===0} onClick={()=>navegar(dados.pagina-1)}>Anterior</Button>
    <span className="be-muted">Página {dados.pagina+1} de {dados.totalPaginas}</span>
    <Button disabled={indisponivel||dados.pagina+1>=dados.totalPaginas} onClick={()=>navegar(dados.pagina+1)}>Próxima</Button>
   </nav>}
  </Panel>
  <p className="be-footnote">Avisos dependem do pipeline de eventos do backend. O navegador ainda não registra tokens FCM para push.</p>
 </section>;
}
