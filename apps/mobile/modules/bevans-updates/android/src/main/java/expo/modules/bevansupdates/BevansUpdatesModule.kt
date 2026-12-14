package expo.modules.bevansupdates

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.StatFs
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.InputStream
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
private const val CERT="5d048d46ef4d3c205e94fbde64656192307f70f655f36bb704a8f602142006f8"
private const val ROOT="https://github.com/pethersonzada/bevans-frontend/releases/"
private const val MANIFEST=ROOT+"latest/download/update-manifest.json"
private val ARM=setOf("arm64-v8a")
private val UNIVERSAL=setOf("arm64-v8a","armeabi-v7a","x86","x86_64")
private fun hex(bytes:ByteArray)=bytes.joinToString(""){"%02x".format(it.toInt() and 255)}
private fun sha(bytes:ByteArray)=hex(MessageDigest.getInstance("SHA-256").digest(bytes))

/** Only public HTTPS; no Firebase session, cookie, token or arbitrary destination. */
class BevansUpdatesModule:Module(){
 private val busy=AtomicBoolean(false)
 private val cancelled=AtomicBoolean(false)
 @Volatile private var verified:JSONObject?=null
 @Volatile private var connection:HttpsURLConnection?=null
 private fun context():Context=appContext.reactContext ?: error("Aplicativo indisponível.")
 private fun directory()=File(context().cacheDir,"bevans-verified-updates").apply{mkdirs()}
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
 private fun open(initial:String):HttpsURLConnection{
  var url=URL(initial)
  repeat(6){
   checkCancelled()
   require(url.protocol=="https"&&url.userInfo==null&&url.port in listOf(-1,443)&&url.ref==null){"URL de atualização inválida."}
   require((url.host=="github.com"&&url.path.startsWith("/pethersonzada/bevans-frontend/releases/"))||
      url.host in setOf("release-assets.githubusercontent.com","objects.githubusercontent.com")){"Redirecionamento recusado."}
   val c=url.openConnection() as HttpsURLConnection
   connection=c
   c.instanceFollowRedirects=false;c.connectTimeout=15000;c.readTimeout=15000;c.useCaches=false
   c.setRequestProperty("Accept-Encoding","identity")
   val code=c.responseCode
   if(code==200)return c
   val location=c.getHeaderField("Location");c.disconnect()
   require(code in listOf(301,302,303,307,308)&&!location.isNullOrBlank()){"Canal de atualização indisponível."}
   url=URL(url,location)
  }
  error("Redirecionamento excessivo.")
 }
 private fun readSmall(url:String,limit:Int):ByteArray{
  val c=open(url)
  try{
   val out=ByteArrayOutputStream()
   c.inputStream.use{input->
    val buf=ByteArray(8192)
    while(true){checkCancelled();val n=input.read(buf);if(n<0)break;require(out.size()+n<=limit){"Manifesto excede limite."};out.write(buf,0,n)}
   }
   return out.toByteArray()
  }finally{c.disconnect();connection=null}
 }
 private fun auth(raw:ByteArray,sig:ByteArray):JSONObject{
  val encoded=publicKey();require(encoded!="UNCONFIGURED"){"Canal de atualização ainda não configurado."}
  val key=KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(Base64.decode(encoded,Base64.DEFAULT)))
  val verifier=Signature.getInstance("SHA256withRSA")
  verifier.initVerify(key);verifier.update(raw)
  require(verifier.verify(Base64.decode(sig.toString(Charsets.US_ASCII).trim(),Base64.DEFAULT))){"Assinatura do manifesto inválida."}
  val m=JSONObject(raw.toString(Charsets.UTF_8))
  require(m.getInt("schema")==1&&m.getString("channel")=="stable"&&m.getString("packageName")==PKG&&m.getString("certificateSha256")==CERT)
  require(m.getString("versionName").matches(Regex("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)"))&&m.getLong("versionCode") in 1..2147483647L)
  require(m.getString("commitSha").matches(Regex("[a-f0-9]{40}"))&&m.getString("runtimeId").matches(Regex("[a-f0-9]{64}")))
  return m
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
  val expected=ROOT+"download/v"+m.getString("versionName")+"-"+m.getLong("versionCode")+"/bevans-"+variant+".apk"
  require(a.getString("url")==expected&&a.getLong("bytes") in 1..2147483647L&&a.getString("sha256").matches(Regex("[a-f0-9]{64}"))){"APK inválido."}
  return a
 }
 private fun download(variant:String):Map<String,Any>{
  val m=verified ?: error("Verifique a atualização novamente.")
  val a=selected(m,variant)
  clean()
  val dir=directory()
  val size=a.getLong("bytes")
  require(StatFs(dir.absolutePath).availableBytes>=size+32*1024*1024){"Armazenamento insuficiente."}
  val tmp=File(dir,"download.part")
  val dest=File(dir,"verified.apk")
  val digest=MessageDigest.getInstance("SHA-256")
  try{
   val c=open(a.getString("url"))
   try{
    if(c.contentLengthLong>=0)require(c.contentLengthLong==size){"Tamanho incompatível."}
    c.inputStream.use{input->tmp.outputStream().use{out->
     val buf=ByteArray(65536);var total=0L;var last=0L
     while(true){checkCancelled();val n=input.read(buf);if(n<0)break;total+=n
      require(total<=size){"Tamanho incompatível."};out.write(buf,0,n);digest.update(buf,0,n)
      if(total-last>=524288||total==size){last=total;sendEvent("progresso",mapOf("bytes" to total.toDouble(),"total" to size.toDouble()))}
     }
     require(total==size&&hex(digest.digest())==a.getString("sha256")){"Integridade do APK inválida."}
    }}
   }finally{c.disconnect();connection=null}
   checkCancelled()
   val archive=context().packageManager.getPackageArchiveInfo(tmp.absolutePath,PackageManager.GET_SIGNING_CERTIFICATES) ?: error("APK inválido.")
   require(archive.packageName==PKG&&archive.longVersionCode==m.getLong("versionCode")&&archive.versionName==m.getString("versionName")&&certificate(archive)==CERT){"Identidade do APK incompatível."}
   ZipFile(tmp).use{z->
    val actual=z.entries().asSequence().map{it.name}.filter{it.startsWith("lib/")&&it.endsWith(".so")}.map{it.split("/")[1]}.toSet()
    require(actual==if(variant=="arm64")ARM else UNIVERSAL){"Bibliotecas nativas incompatíveis."}
   }
   checkCancelled();require(tmp.renameTo(dest)){"Não foi possível preparar o APK."}
   return mapOf("bytes" to size.toDouble(),"sha256" to a.getString("sha256"),"packageName" to archive.packageName,"versionCode" to archive.longVersionCode.toDouble(),"versionName" to (archive.versionName?:""),"certificateSha256" to certificate(archive))
  }catch(e:Exception){tmp.delete();dest.delete();throw e}
 }
 private fun <T> exclusive(work:()->T):T{
  check(busy.compareAndSet(false,true)){"Já há uma atualização em andamento."}
  cancelled.set(false)
  try{return work()}finally{connection?.disconnect();connection=null;if(cancelled.get()){verified=null;clean()};busy.set(false)}
 }
 override fun definition()=ModuleDefinition{
  Name("BevansUpdates")
  Events("progresso")
  AsyncFunction("installed"){installed()}
  AsyncFunction("consultar"){exclusive{
   verified=null;clean()
   require(publicKey()!="UNCONFIGURED"){"Canal de atualização ainda não configurado."}
   val raw=readSmall(MANIFEST,65536);val signature=readSmall(MANIFEST+".sig",8192)
   val m=auth(raw,signature);checkCancelled();verified=m;raw.toString(Charsets.UTF_8)
  }}
  AsyncFunction("baixar"){variant:String->exclusive{download(variant)}}
  Function("cancelar"){cancelled.set(true);verified=null;connection?.disconnect();if(!busy.get())clean()}
  OnDestroy{cancelled.set(true);connection?.disconnect();if(!busy.get())clean()}
 }
}
