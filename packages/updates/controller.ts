import {parsePrivateManifest,decideUpdate,verifyApk,type Manifest,type Artifact,type Installed,type UpdateDecision,type Channel} from './index.ts';
import type {Maintenance} from './maintenance.ts';
export type UpdateTransport={
 installed():Promise<Installed & {configured:boolean}>;
 consultar(channel:Channel):Promise<string>;
 baixar(variant:Artifact['variant'],wifiOnly:boolean):Promise<Parameters<typeof verifyApk>[2]>;
 cancelar():void;
 descartar?():Promise<boolean>;
 wifi?():Promise<boolean>;
 preferencias?():Promise<{channel:Channel;wifiAuto:boolean}>;
 preferir?(channel:Channel,wifiAuto:boolean):Promise<boolean>;
 installStatus?():Promise<InstallationStatus>;
 requestPermission?():Promise<boolean>;
 newRequestId?():string;
 prepareInstall?(variant:Artifact['variant'],leaseId:string,validForMs:number):Promise<number>;
 confirmInstall?(leaseId:string,validForMs:number):Promise<boolean>;
 cancelInstall?():Promise<boolean>;
 addListener(name:'progresso',listener:(p:{bytes:number;total:number})=>void):{remove():void};
};
export type InstallationStatus={state:string;sessionId:number;leaseId?:string;canConfirm:boolean;permission:boolean;history:string};
type State={installation:InstallationStatus|null;channel:Channel;wifiAuto:boolean;installed:Installed|null;manifest:Manifest|null;decision:UpdateDecision|null;lastCheck:number|null;phase:'idle'|'checking'|'downloading'|'paused'|'ready'|'error'|'unconfigured';progress:number;message:string;operation:'install'|'confirm'|'pausing'|null};
const initial:State={installation:null,channel:'stable',wifiAuto:false,installed:null,manifest:null,decision:null,lastCheck:null,phase:'idle',progress:0,message:'',operation:null};
export function createUpdateController(native:UpdateTransport|null,now:()=>number=Date.now,maintenance?:Maintenance){
let state=initial,generation=0,pending=false,scope='';
const listeners=new Set<()=>void>();
const publish=(patch:Partial<State>)=>{state={...state,...patch};for(const listener of listeners)listener();};
const errorText=(error:unknown)=>{const message=error instanceof Error?error.message:'Atualização indisponível.';return /armazenamento/i.test(message)?'Armazenamento insuficiente.':/assinatura|integridade|certificado/i.test(message)?'A atualização não passou nas verificações de segurança.':'Não foi possível preparar a atualização. Tente novamente.';};
return {
 subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
 snapshot:()=>state,
 session(next:string){if(scope!==next){scope=next;generation++;native?.cancelar();state={...initial};for(const listener of listeners)listener();}},
 async reconcile(){
  if(pending||!native?.installStatus)return;
  pending=true;const own=generation;
  try{let status=await native.installStatus();await maintenance?.reconcile(status);status=await native.installStatus();if(own===generation)publish({installation:status});}
  catch{if(own===generation)publish({message:'Não foi possível consultar a instalação pendente.'});}finally{pending=false;}
 },
 async install(){
  if(pending)return;
  if(state.phase!=='ready'||!state.decision?.artifact||!native?.prepareInstall||!native.installStatus||!maintenance){publish({message:'Baixe a atualização e confirme a sessão antes de instalar.'});return;}
  pending=true;publish({operation:'install',message:'Verificando se é seguro instalar…'});const own=generation,variant=state.decision.artifact.variant;
  try{
   const status=await native.installStatus();
   if(status.sessionId>=0){publish({installation:status,message:'Resolva a instalação pendente.'});return;}
   if(!status.permission){publish({installation:status,message:'Autorize a instalação desta fonte nas configurações do Android.'});return;}
   const proof=await maintenance.acquire();
   if(!proof||own!==generation){publish({message:maintenance.failureReason?.()||'Instalação bloqueada: segurança operacional não confirmada. Encerre viagens e navegação, confira a conexão e tente novamente.'});return;}
   await native.prepareInstall(variant,proof.id,proof.validForMs);
   if(own!==generation){await native.cancelInstall?.();return;}
   publish({message:'Confirme pelo instalador Android.'});
  }catch(e){if(own===generation)publish({message:errorText(e)});}
  finally{
   try{const status=await native.installStatus();await maintenance.reconcile(status);if(own===generation)publish({installation:await native.installStatus()});}catch{}
   pending=false;if(own===generation)publish({operation:null});
  }
 },
 async confirm(){
  if(pending||!native?.confirmInstall||!native.installStatus||!maintenance)return;
  pending=true;publish({operation:'confirm',message:'Confirmando segurança operacional…'});const own=generation;
  try{
   const status=await native.installStatus();
   const proof=status.leaseId&&status.canConfirm?await maintenance.confirm(status.leaseId):null;
   if(!proof||own!==generation){await native.cancelInstall?.();if(own===generation)publish({message:'Instalação bloqueada: segurança operacional não confirmada. Encerre viagens e navegação, confira a conexão e tente novamente.'});return;}
   await native.confirmInstall(proof.id,proof.validForMs);
  }catch(e){if(own===generation)publish({message:errorText(e)});try{await native.cancelInstall?.();}catch{}}
  finally{
   // Do not reconcile while system confirmation is being opened (foreground is lost).
   try{const status=await native.installStatus();if(status.sessionId<0)await maintenance.reconcile(status);if(own===generation)publish({installation:status});}catch{}
   pending=false;if(own===generation)publish({operation:null});
  }
 },
 async cancelInstallation(){
  if(pending||!native?.cancelInstall||!native.installStatus)return;
  pending=true;const own=generation;
  try{const ok=await native.cancelInstall();const status=await native.installStatus();if(ok&&status.sessionId<0)await maintenance?.reconcile(status);if(own===generation)publish({installation:status,message:ok?'Instalação cancelada.':'Instalação pendente; aguarde o resultado do Android.'});}
  catch{if(own===generation)publish({message:'Não foi possível confirmar o cancelamento.'});}finally{pending=false;}
 },
 async permission(){try{await native?.requestPermission?.();}catch(e){publish({message:errorText(e)});}},
 async preferences(){if(!native?.preferencias)return;const own=generation;try{const p=await native.preferencias();if(own===generation&&['stable','experimental'].includes(p.channel))publish(p);}catch{}},
 async prefer(channel:Channel,wifiAuto:boolean){if(pending||(state.installation?.sessionId??-1)>=0||!native?.preferir)return;pending=true;const own=generation;try{const saved=await native.preferir(channel,wifiAuto);if(own!==generation)return;if(!saved)throw Error('Preferências não salvas.');native.cancelar();generation++;publish({channel,wifiAuto,manifest:null,decision:null,lastCheck:null,phase:'idle',progress:0});}catch{if(own===generation)publish({message:'Não foi possível salvar as preferências.'});}finally{pending=false;}},
 async check(force=false){
  if(pending||(state.installation?.sessionId??-1)>=0||(!force&&(state.phase==='ready'||state.phase==='paused'))||(!force&&state.lastCheck!==null&&now()-state.lastCheck<(state.phase==='error'?15*60*1000:6*60*60*1000)))return;
  if(!native){publish({phase:'unconfigured',message:'Atualizador nativo indisponível nesta versão.'});return;}
  pending=true;const own=++generation;publish({phase:'checking',message:'',progress:0,manifest:null,decision:null});
  try{
   const installed=await native.installed();if(own!==generation)return;
   publish({installed,lastCheck:now()});
   if(!installed.configured){publish({phase:'unconfigured',message:'Canal assinado ainda não configurado.'});return;}
   // O módulo nativo verifica a assinatura destacada com chave pública compilada, antes de devolver bytes.
   const manifest=parsePrivateManifest(JSON.parse(await native.consultar(state.channel)));if(own!==generation)return;
   if(manifest.channel!==state.channel)throw Error('Canal divergente.');
   publish({manifest,decision:decideUpdate(manifest,installed),phase:'idle'});
  }catch(e){if(own===generation)publish({phase:'error',message:errorText(e)});}
  finally{pending=false;}
 },
 async download(wifiOnly=false){
  if(!native||pending||(state.installation?.sessionId??-1)>=0||state.decision?.state!=='available'||!state.decision.artifact||!state.manifest)return;
  pending=true;const own=++generation,manifest=state.manifest,artifact=state.decision.artifact;
  publish({phase:'downloading',progress:0,message:''});
  const sub=native.addListener('progresso',p=>{if(own===generation&&p.total===artifact.bytes)publish({progress:Math.max(0,Math.min(1,p.bytes/p.total))});});
  try{
   const actual=await native.baixar(artifact.variant,wifiOnly);if(own!==generation)return;
   verifyApk(manifest,artifact,actual);
   publish({phase:'ready',progress:1,message:'APK verificado. Pronto para solicitar instalação quando a proteção operacional permitir.'});
  }catch(e){if(own===generation){native.cancelar();publish({phase:'error',manifest:null,decision:null,lastCheck:null,message:errorText(e)});}}
  finally{sub.remove();pending=false;if(state.operation==='pausing')publish({operation:null});}
 },
 async auto(){
  if(pending||!state.wifiAuto||state.decision?.state!=='available'||(state.phase==='ready'||state.phase==='paused')||!native?.wifi)return;
  const own=generation;
  try{const connected=await native.wifi();if(connected&&own===generation&&state.wifiAuto&&!pending)await this.download(true);}catch{/* Automatic checks must not fail the foreground monitor. */}
 },
 cancel(){const downloading=state.phase==='downloading';generation++;native?.cancelar();if(downloading)publish({phase:'paused',operation:'pausing',message:'Download pausado. Pode ser retomado.'});else publish({phase:'idle',progress:0,manifest:null,decision:null,lastCheck:null,message:'Download pausado. Pode ser retomado.'});},
 async discard(){if(pending||(state.installation?.sessionId??-1)>=0)return;this.cancel();pending=true;const own=generation;try{const discarded=await native?.descartar?.();if(own===generation)publish({message:discarded?'Download descartado.':'Não foi possível descartar o download.'});}catch{if(own===generation)publish({message:'Não foi possível descartar o download.'});}finally{pending=false;}}
};

}
