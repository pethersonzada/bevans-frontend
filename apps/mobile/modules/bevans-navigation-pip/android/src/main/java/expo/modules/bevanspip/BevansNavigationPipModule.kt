package expo.modules.bevanspip

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Rational
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.TextView
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues
import java.lang.ref.WeakReference

/** A Activity mantém a superfície Mapbox React Native. O banner nativo somente
 * protege contra instruções vencidas quando o JavaScript está suspenso. */
object PipController {
    private val handler=Handler(Looper.getMainLooper())
    private var owner:WeakReference<Activity>?=null
    private var allowedUntil=0L
    private var validUntil=0L
    private var online=true
    private var warning:TextView?=null
    var onChange:((Boolean)->Unit)?=null
    private val expire=Runnable { refresh() }
    fun supported(a:Activity?):Boolean = a!=null && Build.VERSION.SDK_INT>=26 &&
        a.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    fun active(a:Activity?):Boolean = supported(a)&&a!!.isInPictureInPictureMode
    private fun removeWarning() {
        (warning?.parent as? FrameLayout)?.removeView(warning)
        warning=null
    }
    private fun showWarning(a:Activity,text:String) {
        if(warning==null) {
            val root=a.window.decorView as? FrameLayout ?: return
            val label=TextView(a).apply {
                setTextColor(Color.WHITE);setBackgroundColor(Color.rgb(23,38,55))
                gravity=Gravity.CENTER;setPadding(4,4,4,4);textSize=12f
            }
            // Quando JS está suspenso, não deixe o último marcador parecer atual.
            root.addView(label,FrameLayout.LayoutParams(-1,-1,Gravity.CENTER))
            warning=label
        }
        warning?.text=text
    }
    private fun refresh() {
        handler.removeCallbacks(expire)
        val a=owner?.get() ?: return
        if(!active(a)) {removeWarning();return}
        val now=SystemClock.elapsedRealtime()
        if(now>=allowedUntil) {
            showWarning(a,"Retorne ao BeVans para continuar")
            return
        }
        if(now>=validUntil) showWarning(a,if(online)"Recuperando orientação" else "Recuperando orientação • Sem conexão")
        else removeWarning()
        val next=if(now<validUntil) minOf(validUntil,allowedUntil) else allowedUntil
        handler.postDelayed(expire,maxOf(1L,next-now))
    }
    fun configure(a:Activity?,enabled:Boolean,validMs:Int,conectado:Boolean):Boolean {
        if(!supported(a))return false
        val activity=a!!
        if(owner?.get()!==activity) {removeWarning();owner=WeakReference(activity)}
        if(!enabled) {
            allowedUntil=0;validUntil=0
            handler.removeCallbacks(expire)
            if(active(activity)) {showWarning(activity,"Navegação encerrada");activity.finish()} else removeWarning()
            return true
        }
        val now=SystemClock.elapsedRealtime()
        allowedUntil=now+25000L;validUntil=now+validMs.coerceIn(0,15000);online=conectado
        refresh()
        return true
    }
    fun enter(a:Activity?):Boolean {
        if(!supported(a)||owner?.get()!==a||SystemClock.elapsedRealtime()>=allowedUntil)return false
        val activity=a!!
        if(active(activity))return true
        val result=try {
            activity.enterPictureInPictureMode(PictureInPictureParams.Builder().setAspectRatio(Rational(16,9)).build())
        } catch (_:RuntimeException) {false}
        if(!result){removeWarning();handler.removeCallbacks(expire)}
        return result
    }
    fun onLeave(a:Activity) {enter(a)}
    fun onMode(a:Activity,inPip:Boolean) {
        if(owner?.get()!==a)return
        onChange?.invoke(inPip)
        if(inPip)refresh() else {removeWarning();handler.removeCallbacks(expire)}
    }
    fun onDestroyed(a:Activity) {
        if(owner?.get()!==a)return
        removeWarning();handler.removeCallbacks(expire);allowedUntil=0;validUntil=0;owner=null
        onChange?.invoke(false)
    }
}
class BevansNavigationPipModule:Module() {
    override fun definition()=ModuleDefinition {
        Name("BevansNavigationPip")
        Events("mudouPip")
        OnCreate {PipController.onChange={ativo->sendEvent("mudouPip",mapOf("ativo" to ativo))}}
        OnDestroy {PipController.onChange=null}
        Function("ativo") {PipController.active(appContext.currentActivity)}
        AsyncFunction("disponivel") {PipController.supported(appContext.currentActivity)}.runOnQueue(Queues.MAIN)
        AsyncFunction("configurar") {ativo:Boolean,validadeMs:Int,online:Boolean->
            PipController.configure(appContext.currentActivity,ativo,validadeMs,online)
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("entrar") {PipController.enter(appContext.currentActivity)}.runOnQueue(Queues.MAIN)
    }
}
