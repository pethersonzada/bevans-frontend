export type LeaseProof={id:string;validForMs:number};
export type MaintenanceRecord={id:string;uid:string};
export type NativeInstallState={sessionId:number;leaseId?:string;state:string};
export const validLeaseId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export function parseLease(raw:unknown,id:string,phase:'PREPARACAO'|'CONFIRMACAO'|null,elapsedMs:number):LeaseProof{
 const r=raw as {id?:unknown;phase?:unknown;expiresAt?:unknown;serverNow?:unknown}|null;
 if(!r||!validLeaseId(id)||r.id!==id||!['PREPARACAO','CONFIRMACAO'].includes(String(r.phase))||(phase!==null&&r.phase!==phase)||typeof r.expiresAt!=='string'||typeof r.serverNow!=='string'||!Number.isFinite(elapsedMs)||elapsedMs<0)throw Error('Reserva operacional inválida.');
 const ttl=Date.parse(r.expiresAt)-Date.parse(r.serverNow),validForMs=Math.floor(ttl-elapsedMs-5000);
 if(!Number.isFinite(ttl)||ttl>900000||validForMs<120000)throw Error('Reserva operacional expirada ou insuficiente.');
 return {id,validForMs};
}
type LocalGuard={acknowledge(confirmed:boolean):boolean;release():void};
type Session={uid:string;current():boolean};
export type MaintenanceDeps={
 session():Session|null;
 localIdle(s:Session):Promise<boolean>;
 freeze():LocalGuard|null;
 read():Promise<MaintenanceRecord|null>;
 write(record:MaintenanceRecord|null):Promise<void>;
 newId():string;
 request(s:Session,path:string,method:string,body?:unknown):Promise<unknown>;
 now():number;
 cancelNative():Promise<boolean>;
};
export type Maintenance={
 acquire():Promise<LeaseProof|null>;
 failureReason?():string;
 confirm(id:string):Promise<LeaseProof|null>;
 reconcile(status:NativeInstallState):Promise<void>;
};
const ROOT='/atualizacoes/reserva';
export function createMaintenanceCoordinator(d:MaintenanceDeps):Maintenance{
 let failure='';
 let guard:LocalGuard|null=null;
 let heldUid:string|null=null;
 let holdDeadline=0;
 let work:Promise<unknown>=Promise.resolve();
 const serial=<T>(fn:()=>Promise<T>):Promise<T>=>{const next=work.catch(()=>{}).then(fn);work=next;return next;};
 function unlock(){guard?.release();guard=null;heldUid=null;holdDeadline=0;}
 async function release(s:Session,record:MaintenanceRecord){
  if(!s.current()||s.uid!==record.uid)return false;
  try{await d.request(s,ROOT+'/'+record.id,'DELETE');if(!s.current())return false;await d.write(null);return true;}catch{return false;}
 }
 async function grant(s:Session,record:MaintenanceRecord,phase:'PREPARACAO'|'CONFIRMACAO'|null,method:string,suffix:string){
  const start=d.now();
  const raw=await d.request(s,ROOT+suffix,method,suffix===''?{id:record.id}:undefined);
  if(!s.current())throw Error('Sessão alterada.');
  return parseLease(raw,record.id,phase,Math.max(0,d.now()-start));
 }
 return {
  failureReason:()=>failure,
  acquire:()=>serial(async()=>{
   failure='';
   const s=d.session();if(!s||!s.current()){failure='Entre novamente para verificar a segurança da instalação.';return null;}
   if(!await d.localIdle(s)){failure='Encerre viagens e navegação, volte ao aplicativo e tente novamente.';return null;}
   if(heldUid&&heldUid!==s.uid)unlock();
   // The controller must first prove native session idle. Never reuse a prior pending session for a new install.
   const prior=await d.read();
   if(prior){
    if(prior.uid===s.uid){if(!await release(s,prior)){failure='Não foi possível liberar a tentativa anterior. Confira a conexão e tente novamente.';unlock();return null;}}
    else {await d.write(null);unlock();} // previous account's lease expires server-side
   }
   if(!s.current()||!await d.localIdle(s)){failure='A operação mudou. Encerre viagens e navegação e tente novamente.';return null;}
   guard=d.freeze();if(!guard){failure='Aguarde as alterações em andamento e tente novamente.';return null;}heldUid=s.uid;
   let record:MaintenanceRecord|null=null;
   try{
    record={id:d.newId(),uid:s.uid};
    if(!validLeaseId(record.id))throw Error('Identificador inválido.');
    await d.write(record); // persist before network, even if reply is lost
    const proof=await grant(s,record,'PREPARACAO','POST','');
    if(!s.current()||!await d.localIdle(s)||!guard.acknowledge(true))throw Error('Estado operacional alterado.');
    holdDeadline=d.now()+proof.validForMs;return proof;
   }catch(error){const status=(error as {status?:unknown})?.status;failure=status===409?'Há uma viagem ou operação em andamento. Encerre-a e tente novamente.':'Não foi possível confirmar a segurança no servidor. Confira a conexão e tente novamente.';if(record)await release(s,record);unlock();return null;}
  }),
  confirm:(id)=>serial(async()=>{
   const s=d.session(),record=await d.read();
   if(!s||!record||record.uid!==s.uid||record.id!==id||!s.current()||!guard||heldUid!==s.uid||!await d.localIdle(s))return null;
   try{
    const proof=await grant(s,record,'CONFIRMACAO','POST','/'+id+'/confirmar');
    if(!s.current()||!await d.localIdle(s)||!guard.acknowledge(true))return null;
    holdDeadline=Math.min(holdDeadline,d.now()+proof.validForMs);return proof;
   }catch{return null;}
  }),
  reconcile:(status)=>serial(async()=>{
   const s=d.session();let record:MaintenanceRecord|null=null;
   try{record=await d.read();}catch{let ended=status.sessionId<0;if(!ended){try{ended=await d.cancelNative();}catch{}}if(ended){await d.write(null);unlock();}return;}
   if(heldUid&&heldUid!==s?.uid)unlock();
   if(status.sessionId<0){
    if(record&&s?.uid===record.uid&&s.current())await release(s,record);
    else if(record&&s&&record.uid!==s.uid)await d.write(null);
    unlock();return;
   }
   // Recovery after restart: do not revive a previously displayed confirmation Intent.
   // Cancel if ownership, local state, server proof or previous in-process lock cannot be verified.
   let valid=false;
   if(s&&record&&s.uid===record.uid&&status.leaseId===record.id&&s.current()&&heldUid===s.uid&&guard&&await d.localIdle(s)){
    try{const proof=await grant(s,record,null,'GET','/'+record.id);holdDeadline=Math.min(holdDeadline,d.now()+proof.validForMs);valid=true;}catch{}
   }
   if(valid)return;
   let ended=false;try{ended=await d.cancelNative();}catch{}
   if(ended){if(s&&record&&s.uid===record.uid)await release(s,record);else if(s&&record)await d.write(null);unlock();}
   if(!ended&&guard&&holdDeadline>0&&d.now()>=holdDeadline)unlock();
   // If OS cannot prove cancellation, retain the lease until terminal status or bounded expiry.
  }),
 };
}
