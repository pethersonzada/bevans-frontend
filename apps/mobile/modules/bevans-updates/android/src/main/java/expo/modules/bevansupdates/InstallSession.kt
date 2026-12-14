package expo.modules.bevansupdates

import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import java.io.File
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

/** No uninstall, no silent install, no launch from a background receiver. */
internal object InstallSession {
 private const val ACTION="com.bevans.app.BEVANS_UPDATE_INSTALL_RESULT"
 private const val EXPIRY_ACTION="com.bevans.app.BEVANS_UPDATE_INSTALL_EXPIRY"
 private fun prefs(c:Context)=c.getSharedPreferences("bevans-updates-v2",Context.MODE_PRIVATE)
 private fun installedCode(c:Context)=c.packageManager.getPackageInfo(c.packageName,0).longVersionCode
 private fun alarm(c:Context,id:Int):PendingIntent=PendingIntent.getBroadcast(c,id,
  Intent(c,BevansInstallExpiryReceiver::class.java).setAction(EXPIRY_ACTION).putExtra("sessionId",id),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
 private fun boot(c:Context)=Settings.Global.getInt(c.contentResolver,Settings.Global.BOOT_COUNT,-1)
 private fun alarms(c:Context)=c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
 private fun validId(id:String)=runCatching{UUID.fromString(id).toString()==id.lowercase()}.getOrDefault(false)
 private fun leaseValid(c:Context):Boolean{
  val p=prefs(c);val id=p.getString("install-lease",null)?:return false
  return validId(id)&&boot(c)>=0&&boot(c)==p.getInt("install-boot",-2)&&SystemClock.elapsedRealtime()<p.getLong("install-deadline",0)&&System.currentTimeMillis()<p.getLong("install-wall",0)
 }
 private fun bound(c:Context,id:Int,lease:String,remainingMs:Long,maxMs:Long){
  require(validId(lease)&&remainingMs in 120000L..900000L&&boot(c)>=0){"Reserva inválida ou insuficiente."}
  // Local timeout is deliberately much earlier than the server expiry.
  val duration=minOf(maxMs,remainingMs-60000L)
  val elapsed=SystemClock.elapsedRealtime()+duration
  check(prefs(c).edit().putString("install-lease",lease).putInt("install-boot",boot(c)).putLong("install-deadline",elapsed).putLong("install-wall",System.currentTimeMillis()+duration).commit())
  alarms(c).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP,elapsed,alarm(c,id))
 }
 @Volatile private var confirmation:Intent?=null
 @Volatile private var confirmationId=-1
 private fun history(c:Context,status:String,code:Long,name:String,channel:String):String{
  val p=prefs(c);val prev=try{JSONArray(p.getString("history","[]"))}catch(_:Exception){JSONArray()}
  val list=JSONArray();list.put(JSONObject().put("status",status).put("versionCode",code).put("versionName",name).put("channel",channel).put("at",System.currentTimeMillis()))
  for(i in 0 until minOf(prev.length(),49))list.put(prev.getJSONObject(i))
  return list.toString()
 }
 @Synchronized private fun finish(c:Context,status:String){
  val p=prefs(c)
  if(p.getInt("install-id",-1)<0)return
  val pendingId=p.getInt("install-id",-1)
  alarms(c).cancel(alarm(c,pendingId))
  val events=history(c,status,p.getLong("install-code",0),p.getString("install-name","")?:"",p.getString("install-channel","")?:"")
  check(p.edit().putString("history",events).remove("install-id").remove("install-nonce").remove("install-code").remove("install-name").remove("install-channel").remove("install-state").remove("install-lease").remove("install-boot").remove("install-deadline").remove("install-wall").commit())
  confirmation=null;confirmationId=-1
 }
 @Synchronized fun status(c:Context):Map<String,Any>{
  val p=prefs(c);val id=p.getInt("install-id",-1);val target=p.getLong("install-code",0)
  if(id>=0){
   if(installedCode(c)>=target)finish(c,if(installedCode(c)==target)"installed" else "superseded")
   else if(c.packageManager.packageInstaller.getSessionInfo(id)==null)finish(c,"interrupted")
   else if(!leaseValid(c))abandon(c)
  }
  val pending=p.getInt("install-id",-1)
  return mapOf("state" to (if(pending<0)"idle" else p.getString("install-state","pending")?:"pending"),
   "sessionId" to pending,"leaseId" to (p.getString("install-lease","")?:""),"canConfirm" to (pending>=0&&pending==confirmationId&&confirmation!=null&&leaseValid(c)),
   "permission" to c.packageManager.canRequestPackageInstalls(),"history" to (p.getString("history","[]")?:"[]"))
 }
 fun permission(activity:Activity){
  require(Build.VERSION.SDK_INT>=28&&activity.hasWindowFocus()){"Volte ao BeVans."}
  activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+activity.packageName)))
 }
 @Synchronized fun begin(c:Context,apk:File,code:Long,name:String,channel:String,lease:String,remainingMs:Long):Int{
  require(Build.VERSION.SDK_INT>=28&&c.packageManager.canRequestPackageInstalls()){"Autorize a instalação de apps desta fonte."}
  require(validId(lease)&&remainingMs in 120000L..900000L){"Reserva inválida ou insuficiente."}
  require(c.packageName=="com.bevans.app"&&code>installedCode(c)){"Downgrade recusado."}
  require((status(c)["sessionId"] as Int)<0){"Já existe uma instalação pendente."}
  val installer=c.packageManager.packageInstaller
  val params=PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply{
   setAppPackageName(c.packageName);setSize(apk.length())
   if(Build.VERSION.SDK_INT>=31)setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
  }
  val id=installer.createSession(params)
  val nonce=UUID.randomUUID().toString()
  try{
   check(prefs(c).edit().putInt("install-id",id).putString("install-nonce",nonce).putLong("install-code",code).putString("install-name",name).putString("install-channel",channel).putString("install-state","preparing").commit())
   bound(c,id,lease,remainingMs,300000L)
   installer.openSession(id).use{session->
    apk.inputStream().use{input->session.openWrite("base.apk",0,apk.length()).use{out->input.copyTo(out);session.fsync(out)}}
    require(leaseValid(c)){"Reserva expirada."}
    val callback=Intent(c,BevansInstallReceiver::class.java).setAction(ACTION).putExtra("bevans-nonce",nonce).putExtra("bevans-session",id)
    val flags=PendingIntent.FLAG_UPDATE_CURRENT or (if(Build.VERSION.SDK_INT>=31)PendingIntent.FLAG_MUTABLE else 0)
    val sender=PendingIntent.getBroadcast(c,id,callback,flags).intentSender
    check(prefs(c).edit().putString("install-state","pending").commit())
    session.commit(sender)
   }
   return id
  }catch(e:Exception){try{installer.abandonSession(id)}catch(_:Exception){};if(installer.getSessionInfo(id)==null)finish(c,"failed");throw e}
 }
 @Synchronized fun receive(c:Context,intent:Intent){
  val p=prefs(c);val id=p.getInt("install-id",-1)
  if(intent.action!=ACTION||id<0||intent.getIntExtra("bevans-session",-2)!=id||intent.getStringExtra("bevans-nonce")!=p.getString("install-nonce",null))return
  when(intent.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE)){
   PackageInstaller.STATUS_PENDING_USER_ACTION->{
    @Suppress("DEPRECATION")
    val next=if(Build.VERSION.SDK_INT>=33)intent.getParcelableExtra(Intent.EXTRA_INTENT,Intent::class.java) else intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
    if(!leaseValid(c)){abandon(c);return}
    confirmation=next;confirmationId=id
    p.edit().putString("install-state","awaiting_confirmation").commit()
   }
   PackageInstaller.STATUS_SUCCESS->finish(c,"installed")
   PackageInstaller.STATUS_FAILURE_ABORTED->finish(c,"cancelled")
   else->finish(c,"failed")
  }
 }
 @Synchronized fun confirm(a:Activity,lease:String,remainingMs:Long):Boolean{
  require(a.hasWindowFocus()&&!a.isFinishing&&a.packageManager.canRequestPackageInstalls()){"Confirmação indisponível."}
  val id=prefs(a).getInt("install-id",-1)
  require(id>=0&&id==confirmationId&&leaseValid(a)&&prefs(a).getString("install-lease",null)==lease){"Confirmação perdida. Cancele e prepare novamente."}
  val next=confirmation?:error("Confirmação indisponível.")
  bound(a,id,lease,remainingMs,120000L)
  a.startActivity(next)
  confirmation=null;confirmationId=-1
  check(prefs(a).edit().putString("install-state","confirming").commit())
  return true
 }
 @Synchronized fun expire(c:Context,id:Int){
  if(prefs(c).getInt("install-id",-1)!=id)return
  if(!leaseValid(c)){
   if(!abandon(c)){
    // Do not claim completion; retry abandonment while the OS still owns the session.
    alarms(c).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP,SystemClock.elapsedRealtime()+30000L,alarm(c,id))
   }
  }
 }
 @Synchronized fun abandon(c:Context):Boolean{
  val id=prefs(c).getInt("install-id",-1)
  if(id<0)return true
  try{c.packageManager.packageInstaller.abandonSession(id)}catch(_:Exception){}
  // A committed installation may be irreversible; do not unlock on uncertainty.
  if(c.packageManager.packageInstaller.getSessionInfo(id)!=null)return false
  finish(c,if(installedCode(c)==prefs(c).getLong("install-code",0))"installed" else "cancelled")
  return true
 }
}
class BevansInstallReceiver:BroadcastReceiver(){
 override fun onReceive(context:Context,intent:Intent){InstallSession.receive(context,intent)}
}

class BevansInstallExpiryReceiver:BroadcastReceiver(){
 override fun onReceive(context:Context,intent:Intent){if(intent.action=="com.bevans.app.BEVANS_UPDATE_INSTALL_EXPIRY")InstallSession.expire(context,intent.getIntExtra("sessionId",-1))}
}
