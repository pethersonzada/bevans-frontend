package expo.modules.bevansupdates

import android.app.Activity
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.io.File

/** Disposable emulator, no production data or credentials. */
class FixtureActivity:Activity(){
 private lateinit var result:TextView
 private var lastError="none"
 private var lease=java.util.UUID.randomUUID().toString()
 private val handler=Handler(Looper.getMainLooper())
 private val tick=object:Runnable{override fun run(){render();handler.postDelayed(this,500)}}
 private fun render(){
  val state=InstallSession.status(this)
  val marker=getSharedPreferences("fixture-data",MODE_PRIVATE).getString("marker","missing")
  result.text="code="+packageManager.getPackageInfo(packageName,0).longVersionCode+" marker="+marker+" state="+state["state"]+" permission="+state["permission"]+" history="+state["history"]+" canConfirm="+state["canConfirm"]+" error="+lastError
 }
 override fun onCreate(savedInstanceState:Bundle?){
  super.onCreate(savedInstanceState)
  if(packageManager.getPackageInfo(packageName,0).longVersionCode==1L)getSharedPreferences("fixture-data",MODE_PRIVATE).edit().putString("marker","preserved-fixture").commit()
  val list=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(24,48,24,24)}
  result=TextView(this);list.addView(result)
  fun button(label:String,work:()->Unit){list.addView(Button(this).apply{text=label;setOnClickListener{try{lastError="none";work()}catch(e:Exception){lastError=e.message?:"failed";render()}}})}
  button("AUTHORIZE SOURCE"){InstallSession.permission(this)}
  button("PREPARE UPDATE"){Thread{try{InstallSession.begin(this,File(filesDir,"update.apk"),2L,"0.0.2","experimental",lease,600000L)}catch(e:Exception){runOnUiThread{lastError=e.message?:"failed";render()}}}.start()}
  button("CONFIRM UPDATE"){InstallSession.confirm(this,lease,600000L)}
  button("CANCEL UPDATE"){InstallSession.abandon(this)}
  setContentView(list)
 }
 override fun onResume(){super.onResume();handler.post(tick)}
 override fun onPause(){handler.removeCallbacks(tick);super.onPause()}
}
