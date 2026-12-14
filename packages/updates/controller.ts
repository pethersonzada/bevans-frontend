import {parseManifest,decideUpdate,verifyApk,type Manifest,type Artifact,type Installed,type UpdateDecision,type Channel} from './index.ts';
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
 prepareInstall?(variant:Artifact['variant']):Promise<number>;
 confirmInstall?():Promise<boolean>;
 cancelInstall?():Promise<boolean>;
 addListener(name:'progresso',listener:(p:{bytes:number;total:number})=>void):{remove():void};
};
export type InstallationStatus={state:string;sessionId:number;canConfirm:boolean;permission:boolean;history:string};
type State={installation:InstallationStatus|null;channel:Channel;wifiAuto:boolean;installed:Installed|null;manifest:Manifest|null;decision:UpdateDecision|null;lastCheck:number|null;phase:'idle'|'checking'|'downloading'|'ready'|'error'|'unconfigured';progress:number;message:string};
const initial:State={installation:null,channel:'stable',wifiAuto:false,installed:null,manifest:null,decision:null,lastCheck:null,phase:'idle',progress:0,message:''};
export function createUpdateController(native:UpdateTransport|null,now:()=>number=Date.now){
let state=initial,generation=0,pending=false,scope='';
const listeners=new Set<()=>void>();
const publish=(patch:Partial<State>)=>{state={...state,...patch};for(const listener of listeners)listener();};
const errorText=(error:unknown)=>{const message=error instanceof Error?error.message:'Atualização indisponível.';return /armazenamento/i.test(message)?'Armazenamento insuficiente.':/assinatura|integridade|certificado/i.test(message)?'A atualização não passou nas verificações de segurança.':'Não foi possível preparar a atualização. Tente novamente.';};
return {
 subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
 snapshot:()=>state,
 session(next:string){if(scope!==next){scope=next;generation++;native?.cancelar();state={...initial};for(const listener of listeners)listener();}},
 async reconcile(){if(!native?.installStatus)return;try{publish({installation:await native.installStatus()});}catch{publish({message:'Não foi possível consultar a instalação pendente.'});}},
 async install(allowed:()=>Promise<boolean>){if(pending||state.phase!=='ready'||!state.decision?.artifact||!native?.prepareInstall)return;pending=true;const own=generation,variant=state.decision.artifact.variant;try{if(!await allowed()||own!==generation){publish({message:'Instalação bloqueada: segurança operacional não confirmada.'});return;}const status=await native.installStatus?.();if(!status?.permission){publish({message:'Autorize a instalação desta fonte nas configurações do Android.'});return;}if(own!==generation)return;await native.prepareInstall(variant);publish({installation:await native.installStatus?.()??null,message:'Confirme pelo instalador Android.'});}catch(e){publish({message:errorText(e)});}finally{pending=false;}},
 async confirm(allowed:()=>Promise<boolean>){if(pending||!native?.confirmInstall)return;pending=true;const own=generation;try{if(!await allowed()||own!==generation){publish({message:'Instalação bloqueada: segurança operacional não confirmada.'});return;}await native.confirmInstall();}catch(e){publish({message:errorText(e)});}finally{pending=false;}},
 async cancelInstallation(){if(pending||!native?.cancelInstall)return;pending=true;try{const ok=await native.cancelInstall();publish({installation:await native.installStatus?.()??null,message:ok?'Instalação cancelada.':'Instalação pendente; aguarde o resultado do Android.'});}finally{pending=false;}},
 async permission(){try{await native?.requestPermission?.();}catch(e){publish({message:errorText(e)});}},
 async preferences(){if(!native?.preferencias)return;const own=generation;try{const p=await native.preferencias();if(own===generation&&['stable','experimental'].includes(p.channel))publish(p);}catch{}},
 async prefer(channel:Channel,wifiAuto:boolean){if(pending||!native?.preferir)return;pending=true;const own=generation;try{await native.preferir(channel,wifiAuto);if(own!==generation)return;native.cancelar();generation++;publish({channel,wifiAuto,manifest:null,decision:null,lastCheck:null,phase:'idle',progress:0});}catch{publish({message:'Não foi possível salvar as preferências.'});}finally{pending=false;}},
 async check(force=false){
  if(pending||(!force&&state.phase==='ready')||(!force&&state.lastCheck!==null&&now()-state.lastCheck<6*60*60*1000))return;
  if(!native){publish({phase:'unconfigured',message:'Atualizador nativo indisponível nesta versão.'});return;}
  pending=true;const own=++generation;publish({phase:'checking',message:'',progress:0,manifest:null,decision:null});
  try{
   const installed=await native.installed();if(own!==generation)return;
   publish({installed,lastCheck:now()});
   if(!installed.configured){publish({phase:'unconfigured',message:'Canal assinado ainda não configurado.'});return;}
   // O módulo nativo verifica a assinatura destacada com chave pública compilada, antes de devolver bytes.
   const manifest=parseManifest(JSON.parse(await native.consultar(state.channel)));if(own!==generation)return;
   if(manifest.channel!==state.channel)throw Error('Canal divergente.');
   publish({manifest,decision:decideUpdate(manifest,installed),phase:'idle'});
  }catch(e){if(own===generation)publish({phase:'error',message:errorText(e)});}
  finally{pending=false;}
 },
 async download(wifiOnly=false){
  if(!native||pending||state.decision?.state!=='available'||!state.decision.artifact||!state.manifest)return;
  pending=true;const own=++generation,manifest=state.manifest,artifact=state.decision.artifact;
  publish({phase:'downloading',progress:0,message:''});
  const sub=native.addListener('progresso',p=>{if(own===generation&&p.total===artifact.bytes)publish({progress:Math.max(0,Math.min(1,p.bytes/p.total))});});
  try{
   const actual=await native.baixar(artifact.variant,wifiOnly);if(own!==generation)return;
   verifyApk(manifest,artifact,actual);
   publish({phase:'ready',progress:1,message:'APK verificado. Pronto para solicitar instalação quando a proteção operacional permitir.'});
  }catch(e){if(own===generation){native.cancelar();publish({phase:'error',manifest:null,decision:null,lastCheck:null,message:errorText(e)});}}
  finally{sub.remove();pending=false;}
 },
 async auto(){if(state.wifiAuto&&state.decision?.state==='available'&&state.phase!=='ready'&&await native?.wifi?.())await this.download(true);},
 cancel(){generation++;native?.cancelar();publish({phase:'idle',progress:0,manifest:null,decision:null,lastCheck:null,message:'Download pausado. Pode ser retomado.'});},
 async discard(){if(pending)return;this.cancel();try{await native?.descartar?.();publish({message:'Download descartado.'});}catch{publish({message:'Não foi possível descartar o download.'});}}
};

}
