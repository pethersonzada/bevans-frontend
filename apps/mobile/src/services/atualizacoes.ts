import {requireOptionalNativeModule} from 'expo';
import {Platform} from 'react-native';
import {parseManifest,decideUpdate,verifyApk,type Manifest,type Artifact,type Installed,type UpdateDecision} from '../../../../packages/updates/index.ts';
type Native={
 installed():Promise<Installed & {configured:boolean}>;
 consultar():Promise<string>;
 baixar(variant:Artifact['variant']):Promise<Parameters<typeof verifyApk>[2]>;
 cancelar():void;
 addListener(name:'progresso',listener:(p:{bytes:number;total:number})=>void):{remove():void};
};
const native=Platform.OS==='android'?requireOptionalNativeModule<Native>('BevansUpdates'):null;
type State={installed:Installed|null;manifest:Manifest|null;decision:UpdateDecision|null;lastCheck:number|null;phase:'idle'|'checking'|'downloading'|'ready'|'error'|'unconfigured';progress:number;message:string};
const initial:State={installed:null,manifest:null,decision:null,lastCheck:null,phase:'idle',progress:0,message:''};
let state=initial,generation=0,pending=false,scope='';
const listeners=new Set<()=>void>();
const publish=(patch:Partial<State>)=>{state={...state,...patch};for(const listener of listeners)listener();};
const errorText=(error:unknown)=>{const message=error instanceof Error?error.message:'Atualização indisponível.';return /armazenamento/i.test(message)?'Armazenamento insuficiente.':/assinatura|integridade|certificado/i.test(message)?'A atualização não passou nas verificações de segurança.':'Não foi possível preparar a atualização. Tente novamente.';};
export const atualizacoes={
 subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
 snapshot:()=>state,
 session(next:string){if(scope!==next){scope=next;generation++;native?.cancelar();state={...initial};for(const listener of listeners)listener();}},
 async check(force=false){
  if(pending||(!force&&state.lastCheck!==null&&Date.now()-state.lastCheck<6*60*60*1000))return;
  if(!native){publish({phase:'unconfigured',message:'Atualizador nativo indisponível nesta versão.'});return;}
  pending=true;const own=++generation;publish({phase:'checking',message:'',progress:0,manifest:null,decision:null});
  try{
   const installed=await native.installed();if(own!==generation)return;
   publish({installed,lastCheck:Date.now()});
   if(!installed.configured){publish({phase:'unconfigured',message:'Canal assinado ainda não configurado.'});return;}
   // O módulo nativo verifica a assinatura destacada com chave pública compilada, antes de devolver bytes.
   const manifest=parseManifest(JSON.parse(await native.consultar()));if(own!==generation)return;
   publish({manifest,decision:decideUpdate(manifest,installed),phase:'idle'});
  }catch(e){if(own===generation)publish({phase:'error',message:errorText(e)});}
  finally{pending=false;}
 },
 async download(){
  if(!native||pending||state.decision?.state!=='available'||!state.decision.artifact||!state.manifest)return;
  pending=true;const own=++generation,manifest=state.manifest,artifact=state.decision.artifact;
  publish({phase:'downloading',progress:0,message:''});
  const sub=native.addListener('progresso',p=>{if(own===generation&&p.total===artifact.bytes)publish({progress:Math.max(0,Math.min(1,p.bytes/p.total))});});
  try{
   const actual=await native.baixar(artifact.variant);if(own!==generation)return;
   verifyApk(manifest,artifact,actual);
   publish({phase:'ready',progress:1,message:'APK verificado. A instalação permanece bloqueada até a validação da proteção operacional.'});
  }catch(e){if(own===generation){native.cancelar();publish({phase:'error',message:errorText(e)});}}
  finally{sub.remove();pending=false;}
 },
 cancel(){generation++;native?.cancelar();publish({phase:'idle',progress:0,manifest:null,decision:null,message:'Preparação cancelada.'});}
};
