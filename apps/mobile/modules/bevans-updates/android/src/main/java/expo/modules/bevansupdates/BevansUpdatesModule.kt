package expo.modules.bevansupdates

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.StatFs
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import java.io.IOException
import org.json.JSONArray
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues
import java.io.File
import java.io.ByteArrayOutputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipFile
import org.json.JSONObject

private const val PKG="com.bevans.app"
private const val CERT="94acc46be73096c265c93ad15a1f3fafc673cfc3e8d7647ab7cd19f0a7abcaa8"
private const val PREFIX="/atualizacoes/distribuicao/"
private val ARM=setOf("arm64-v8a")
private val UNIVERSAL=setOf("arm64-v8a","armeabi-v7a","x86","x86_64")
private fun hex(bytes:ByteArray)=bytes.joinToString(""){"%02x".format(it.toInt() and 255)}
private fun sha(bytes:ByteArray)=hex(MessageDigest.getInstance("SHA-256").digest(bytes))

/** Authenticated HTTPS to the configured BeVans backend only; credentials are call-scoped. */
class BevansUpdatesModule:Module(){
 private val busy=AtomicBoolean(false)
 private val cancelled=AtomicBoolean(false)
 @Volatile private var verified:JSONObject?=null
 @Volatile private var verifiedAccount:String?=null
 @Volatile private var connection:HttpsURLConnection?=null
 private fun context():Context=appContext.reactContext ?: error("Aplicativo indisponível.")
 private fun prefs()=context().getSharedPreferences("bevans-updates-v2",Context.MODE_PRIVATE)
 private fun directory()=File(context().noBackupFilesDir,"bevans-verified-updates").apply{mkdirs()}
 private fun clean(){directory().listFiles()?.forEach{it.delete()}}
 private fun publicKey():String{
  val c=context()
  val id=c.resources.getIdentifier("bevans_update_public_key","string",c.packageName)
  return if(id==0)"UNCONFIGURED" else c.getString(id)
 }
 private fun certificate(info:PackageInfo):String{
  require(Build.VERSION.SDK_INT>=28){"Android incompatível."}
  val signers=info.signingInfo?.apkContentsSigners ?: error("Certificado indisponível.")
  require(signers.size==1){"Certificado incompatível."}
  return sha(signers[0].toByteArray())
 }
 private fun info():PackageInfo{
  require(Build.VERSION.SDK_INT>=28){"Android incompatível."}
  return context().packageManager.getPackageInfo(context().packageName,PackageManager.GET_SIGNING_CERTIFICATES)
 }
 private fun installed():Map<String,Any>{
  val i=info()
  return mapOf("versionCode" to i.longVersionCode.toDouble(),"versionName" to (i.versionName?:""),
    "packageName" to i.packageName,"certificateSha256" to certificate(i),"androidSdk" to Build.VERSION.SDK_INT,
    "abis" to Build.SUPPORTED_ABIS.toList(),"configured" to (publicKey()!="UNCONFIGURED"))
 }
 private fun checkCancelled(){check(!cancelled.get()){"Download cancelado."}}
 private class Access(val base:String,val token:String,val account:String)
 private fun access(base:String,token:String,uid:String):Access{
  val url=URL(base)
  require(url.protocol=="https"&&url.host.isNotBlank()&&url.userInfo==null&&url.port in listOf(-1,443)&&url.ref==null&&url.query==null)
  require(token.isNotBlank()&&token.length<=16384&&token.none{it.isWhitespace()}&&uid.isNotBlank()&&uid.length<=128)
  return Access(base.trimEnd('/'),token,sha(uid.toByteArray(Charsets.UTF_8)))
 }
 private fun path(channel:String,version:Long,variant:String)=PREFIX+channel+"/"+version+"/"+variant+"/apk"
 private fun open(relative:String,access:Access,offset:Long=0):HttpsURLConnection{
  checkCancelled()
  require(relative.matches(Regex("/atualizacoes/distribuicao/(?:canais|(?:stable|experimental)/(?:versao|[1-9][0-9]{0,9}/(?:manifesto|assinatura|(?:arm64|universal)/(?:apk|autorizacao))))")))
  val c=URL(access.base+relative).openConnection() as HttpsURLConnection
  connection=c
  c.instanceFollowRedirects=false;c.connectTimeout=15000;c.readTimeout=15000;c.useCaches=false
  c.setRequestProperty("Authorization","Bearer "+access.token)
  c.setRequestProperty("Accept-Encoding","identity")
  c.setRequestProperty("User-Agent","BeVans-Android-Updates")
  if(offset>0)c.setRequestProperty("Range","bytes=$offset-")
  val code=c.responseCode
  if(code==200||code==206&&offset>0)return c
  c.disconnect();error("Distribuição privada indisponível.")
 }
 private fun readSmall(url:String,limit:Int,access:Access):ByteArray{
  val c=open(url,access)
  try{
   val out=ByteArrayOutputStream()
   c.inputStream.use{input->
    val buf=ByteArray(8192)
    while(true){checkCancelled();val n=input.read(buf);if(n<0)break;require(out.size()+n<=limit){"Manifesto excede limite."};out.write(buf,0,n)}
   }
   return out.toByteArray()
  }finally{c.disconnect();connection=null}
 }
 private fun auth(raw:ByteArray,sig:ByteArray,channel:String,version:Long):JSONObject{
  val encoded=publicKey();require(encoded!="UNCONFIGURED"){"Canal de atualização ainda não configurado."}
  val key=KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(Base64.decode(encoded,Base64.DEFAULT)))
  val verifier=Signature.getInstance("SHA256withRSA")
  verifier.initVerify(key);verifier.update(raw)
  require(verifier.verify(Base64.decode(sig.toString(Charsets.US_ASCII).trim(),Base64.DEFAULT))){"Assinatura do manifesto inválida."}
  val m=JSONObject(raw.toString(Charsets.UTF_8))
  require(m.getInt("schema")==2&&m.getString("channel")==channel&&m.getString("packageName")==PKG&&m.getString("certificateSha256")==CERT)
  require(m.getString("versionName").matches(Regex("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)"))&&m.getLong("versionCode") in 1..2147483647L)
  require(m.getString("commitSha").matches(Regex("[a-f0-9]{40}"))&&m.getString("runtimeId").matches(Regex("[a-f0-9]{64}")))
  require(version==m.getLong("versionCode")&&m.getInt("minAndroidSdk")>=28&&m.getLong("minInstalledVersionCode") in 1..m.getLong("versionCode"))
  require(m.getString("notes").length<=12000&&m.getString("versionName").length<=40)
  java.time.Instant.parse(m.getString("releasedAt"))
  val artifacts=m.getJSONArray("artifacts");require(artifacts.length()==2)
  val seen=mutableSetOf<String>()
  for(i in 0 until artifacts.length()){
   val a=artifacts.getJSONObject(i);val v=a.getString("variant");require(v in setOf("arm64","universal")&&seen.add(v))
   val abis=a.getJSONArray("abis");val names=(0 until abis.length()).map{abis.getString(it)}
   require(names.size==names.toSet().size&&names.toSet()==if(v=="arm64")ARM else UNIVERSAL)
   require(a.getString("url")==path(channel,version,v)&&a.getLong("bytes") in 1..2147483647L&&a.getString("sha256").matches(Regex("[a-f0-9]{64}")))
  }
  val digest=sha(raw);val code=m.getLong("versionCode");val old=prefs().getLong("watermark-$channel",0)
  require(code>old||code==old&&prefs().getString("digest-$channel",null)==digest){"Manifesto antigo ou substituído."}
  require(prefs().edit().putLong("watermark-$channel",code).putString("digest-$channel",digest).commit()){"Não foi possível persistir a proteção de replay."}
  return m
 }
 private fun releaseVersion(channel:String,access:Access):Long{
  require(channel in setOf("stable","experimental"))
  val response=JSONObject(readSmall(PREFIX+channel+"/versao",8192,access).toString(Charsets.UTF_8))
  require(response.getString("channel")==channel)
  return response.getLong("versionCode").also{require(it in 1..2147483647L)}
 }
 private fun authorize(channel:String,version:Long,variant:String,hash:String,size:Long,access:Access){
  val expected=path(channel,version,variant)
  val grant=JSONObject(readSmall(expected.removeSuffix("/apk")+"/autorizacao",8192,access).toString(Charsets.UTF_8))
  require(grant.getString("path")==expected&&grant.getString("sha256")==hash&&grant.getLong("bytes")==size){"Autorização divergente."}
  checkCancelled()
 }
 private fun authorize(m:JSONObject,a:JSONObject,variant:String,access:Access){
  require(verifiedAccount==access.account){"Conta alterada."}
  authorize(m.getString("channel"),m.getLong("versionCode"),variant,a.getString("sha256"),a.getLong("bytes"),access)
 }
 private fun wifi():Boolean{
  val manager=context().getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
  val caps=manager.getNetworkCapabilities(manager.activeNetwork)?:return false
  return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)&&caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)&&caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
 }
 private fun selected(m:JSONObject,variant:String):JSONObject{
  require(variant=="arm64"||variant=="universal")
  val i=info()
  require(i.packageName==PKG&&certificate(i)==CERT&&m.getLong("versionCode")>i.longVersionCode&&i.longVersionCode>=m.getLong("minInstalledVersionCode")&&Build.VERSION.SDK_INT>=m.getInt("minAndroidSdk")){"Atualização incompatível."}
  val artifacts=m.getJSONArray("artifacts");require(artifacts.length()==2)
  val all=(0 until artifacts.length()).map{artifacts.getJSONObject(it)}
  require(all.map{it.getString("variant")}.toSet()==setOf("arm64","universal"))
  val a=all.single{it.getString("variant")==variant}
  val abis=a.getJSONArray("abis");val names=(0 until abis.length()).map{abis.getString(it)}
  require(names.size==names.toSet().size&&names.toSet()==if(variant=="arm64") ARM else UNIVERSAL)
  require(names.any{Build.SUPPORTED_ABIS.contains(it)}){"Arquitetura incompatível."}
  val expected=path(m.getString("channel"),m.getLong("versionCode"),variant)
  require(a.getString("url")==expected&&a.getLong("bytes") in 1..2147483647L&&a.getString("sha256").matches(Regex("[a-f0-9]{64}"))){"APK inválido."}
  return a
 }
 private fun apkFile(a:JSONObject,partial:Boolean,access:Access)=File(directory(),access.account+"-"+a.getString("sha256")+(if(partial)".part.apk" else ".apk"))
 private fun verifyFile(file:File,m:JSONObject,a:JSONObject,variant:String):Map<String,Any>{
  val size=a.getLong("bytes");require(file.length()==size){"Tamanho incompatível."}
  val digest=MessageDigest.getInstance("SHA-256")
  file.inputStream().use{input->val buf=ByteArray(65536);while(true){checkCancelled();val n=input.read(buf);if(n<0)break;digest.update(buf,0,n)}}
  require(hex(digest.digest())==a.getString("sha256")){"Integridade do APK inválida."}
  val archive=context().packageManager.getPackageArchiveInfo(file.absolutePath,PackageManager.GET_SIGNING_CERTIFICATES) ?: error("APK inválido.")
  require(archive.packageName==PKG&&archive.longVersionCode==m.getLong("versionCode")&&archive.versionName==m.getString("versionName")&&certificate(archive)==CERT){"Identidade do APK incompatível."}
  ZipFile(file).use{z->
   val actual=z.entries().asSequence().map{it.name}.filter{it.startsWith("lib/")&&it.endsWith(".so")}.map{it.split("/")[1]}.toSet()
   require(actual==if(variant=="arm64")ARM else UNIVERSAL){"Bibliotecas nativas incompatíveis."}
  }
  return mapOf("bytes" to size.toDouble(),"sha256" to a.getString("sha256"),"packageName" to archive.packageName,"versionCode" to archive.longVersionCode.toDouble(),"versionName" to (archive.versionName?:""),"certificateSha256" to certificate(archive))
 }
 private fun download(variant:String,wifiOnly:Boolean,access:Access):Map<String,Any>{
  val m=verified ?: error("Verifique a atualização novamente.")
  val a=selected(m,variant);val size=a.getLong("bytes")
  authorize(m,a,variant,access)
  val tmp=apkFile(a,true,access);val dest=apkFile(a,false,access)
  directory().listFiles()?.filter{it!=tmp&&it!=dest}?.forEach{it.delete()}
  if(dest.exists())try{return verifyFile(dest,m,a,variant)}catch(e:Exception){dest.delete();throw e}
  if(tmp.length()>size)tmp.delete()
  var total=tmp.length()
  require(StatFs(directory().absolutePath).availableBytes>=size-total+32*1024*1024){"Armazenamento insuficiente."}
  if(total<size){
   if(wifiOnly&&!wifi())throw IOException("Wi-Fi indisponível.")
   val c=open(a.getString("url"),access,total)
   try{
    if(c.responseCode==200){total=0;require(c.contentLengthLong<0||c.contentLengthLong==size){"Tamanho incompatível."}}
    else require(total>0&&c.getHeaderField("Content-Range")=="bytes $total-${size-1}/$size"&&(c.contentLengthLong<0||c.contentLengthLong==size-total)){"Range incompatível."}
    val append=total>0
    sendEvent("progresso",mapOf("bytes" to total.toDouble(),"total" to size.toDouble()))
    c.inputStream.use{input->java.io.FileOutputStream(tmp,append).use{out->
     val buf=ByteArray(65536);var last=total
     while(true){checkCancelled();if(wifiOnly&&!wifi())throw IOException("Wi-Fi interrompido.")
      val n=input.read(buf);if(n<0)break;total+=n
      require(total<=size){"Tamanho incompatível."};out.write(buf,0,n)
      if(total-last>=524288||total==size){last=total;sendEvent("progresso",mapOf("bytes" to total.toDouble(),"total" to size.toDouble()))}
     }
     out.fd.sync()
    }}
    if(total!=size)throw IOException("Download interrompido.")
   }catch(e:IllegalArgumentException){tmp.delete();throw e}finally{c.disconnect();connection=null}
  }
  checkCancelled()
  try{val result=verifyFile(tmp,m,a,variant);checkCancelled();require(tmp.renameTo(dest)){"Não foi possível preparar o APK."};return result}
  catch(e:Exception){if(!cancelled.get())tmp.delete();throw e}
 }
 private fun <T> exclusive(work:()->T):T{
  check(busy.compareAndSet(false,true)){"Já há uma atualização em andamento."}
  cancelled.set(false)
  try{return work()}finally{connection?.disconnect();connection=null;if(cancelled.get()){verified=null;verifiedAccount=null};busy.set(false)}
 }
 override fun definition()=ModuleDefinition{
  Name("BevansUpdates")
  Events("progresso")
  AsyncFunction("installed"){installed()}
  AsyncFunction("consultar"){channel:String,base:String,token:String,uid:String->exclusive{
   verified=null;verifiedAccount=null
   val access=access(base,token,uid)
   require(publicKey()!="UNCONFIGURED"){"Canal de atualização ainda não configurado."}
   val version=releaseVersion(channel,access);val url=PREFIX+channel+"/"+version
   val raw=readSmall(url+"/manifesto",65536,access);val signature=readSmall(url+"/assinatura",8192,access)
   val m=auth(raw,signature,channel,version);checkCancelled();verified=m;verifiedAccount=access.account;raw.toString(Charsets.UTF_8)
  }}
  AsyncFunction("baixar"){variant:String,wifiOnly:Boolean,base:String,token:String,uid:String->exclusive{download(variant,wifiOnly,access(base,token,uid))}}
  AsyncFunction("wifi"){wifi()}
  AsyncFunction("installStatus"){InstallSession.status(context())}
  AsyncFunction("requestPermission"){val a=appContext.currentActivity?:error("Volte ao BeVans.");InstallSession.permission(a);true}.runOnQueue(Queues.MAIN)
  Function("newRequestId"){java.util.UUID.randomUUID().toString()}
  AsyncFunction("prepareInstall"){variant:String,leaseId:String,validForMs:Double,base:String,token:String,uid:String->exclusive{
   val started=android.os.SystemClock.elapsedRealtime()
   val a=appContext.currentActivity?:error("Volte ao BeVans.")
   require(!a.isFinishing&&a.hasWindowFocus()&&!a.isInPictureInPictureMode){"Volte ao BeVans."}
   val access=access(base,token,uid)
   val m=verified?:error("Verifique a atualização novamente.");val artifact=selected(m,variant);val apk=apkFile(artifact,false,access)
   authorize(m,artifact,variant,access)
   verifyFile(apk,m,artifact,variant);checkCancelled()
   authorize(m,artifact,variant,access)
   require(a.hasWindowFocus()&&!a.isInPictureInPictureMode){"Volte ao BeVans."}
   val proof=JSONObject().put("account",access.account).put("lease",leaseId).put("channel",m.getString("channel")).put("code",m.getLong("versionCode")).put("variant",variant).put("hash",artifact.getString("sha256")).put("bytes",artifact.getLong("bytes"))
   require(prefs().edit().putString("private-install-proof",proof.toString()).commit())
   val id=InstallSession.begin(context(),apk,m.getLong("versionCode"),m.getString("versionName"),m.getString("channel"),leaseId,validForMs.toLong()-(android.os.SystemClock.elapsedRealtime()-started))
   if(cancelled.get()){InstallSession.abandon(context());error("Conta alterada.")}
   id
  }}
  AsyncFunction("confirmInstall"){leaseId:String,validForMs:Double,base:String,token:String,uid:String->exclusive{
   val started=android.os.SystemClock.elapsedRealtime()
   val access=access(base,token,uid)
   val p=JSONObject(prefs().getString("private-install-proof",null)?:error("Autorização anterior indisponível."))
   require(p.getString("account")==access.account&&p.getString("lease")==leaseId&&p.getLong("code")>info().longVersionCode){"Conta ou versão alterada."}
   authorize(p.getString("channel"),p.getLong("code"),p.getString("variant"),p.getString("hash"),p.getLong("bytes"),access)
   val a=appContext.currentActivity?:error("Volte ao BeVans.")
   val task=java.util.concurrent.FutureTask<Boolean>{
    checkCancelled();require(!a.isInPictureInPictureMode)
    InstallSession.confirm(a,leaseId,validForMs.toLong()-(android.os.SystemClock.elapsedRealtime()-started))
   }
   a.runOnUiThread(task)
   try{task.get(10,java.util.concurrent.TimeUnit.SECONDS)}finally{if(!task.isDone)task.cancel(false)}
  }}
  AsyncFunction("cancelInstall"){InstallSession.abandon(context())}
  AsyncFunction("preferencias"){mapOf("channel" to (prefs().getString("channel","stable")?:"stable"),"wifiAuto" to prefs().getBoolean("wifiAuto",false))}
  AsyncFunction("preferir"){channel:String,wifiAuto:Boolean->require(channel in setOf("stable","experimental"));require(prefs().edit().putString("channel",channel).putBoolean("wifiAuto",wifiAuto).commit());true}
  Function("cancelar"){cancelled.set(true);verified=null;verifiedAccount=null;connection?.disconnect()}
  AsyncFunction("descartar"){exclusive{verified=null;clean();true}}
  OnDestroy{cancelled.set(true);connection?.disconnect()}
 }
}
