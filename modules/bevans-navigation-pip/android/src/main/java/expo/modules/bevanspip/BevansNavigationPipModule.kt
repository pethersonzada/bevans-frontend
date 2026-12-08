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
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues
import java.lang.ref.WeakReference

/** Não cria outro motor, Activity, serviço, mapa ou solicitação Directions. */
object PipController {
    private val handler=Handler(Looper.getMainLooper())
    private var owner: WeakReference<Activity>?=null
    private var allowedUntil=0L
    private var validUntil=0L
    private var summary="Recuperando orientação"
    private var cover: TextView?=null
    var onChange: ((Boolean)->Unit)?=null
    private val expire=Runnable { refresh() }
    fun supported(a:Activity?):Boolean = a!=null && Build.VERSION.SDK_INT>=26 &&
        a.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    fun active(a:Activity?):Boolean = supported(a) && a!!.isInPictureInPictureMode
    private fun removeCover() {
        (cover?.parent as? FrameLayout)?.removeView(cover)
        cover=null
    }
    private fun show(a:Activity) {
        if(cover==null) {
            val root=a.window.decorView as? FrameLayout ?: return
            cover=TextView(a).apply {
                setBackgroundColor(Color.rgb(23,38,55))
                setTextColor(Color.WHITE)
                gravity=Gravity.CENTER
                setPadding(12,8,12,8)
                textSize=13f
                importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_YES
            }
            root.addView(cover,FrameLayout.LayoutParams(-1,-1))
        }
        refresh()
    }
    private fun refresh() {
        handler.removeCallbacks(expire)
        val a=owner?.get() ?: return
        val now=SystemClock.elapsedRealtime()
        if(now>=allowedUntil) {
            cover?.text="Retorne ao BeVans para continuar"
            // A expiração invalida a orientação, não a sessão de navegação.
            return
        }
        cover?.text=if(now<validUntil) summary else "Recuperando orientação"
        if(cover!=null) {
            val next=if(now<validUntil) minOf(validUntil,allowedUntil) else allowedUntil
            handler.postDelayed(expire,maxOf(1L,next-now))
        }
    }
    fun configure(a:Activity?,enabled:Boolean,text:String,validMs:Int):Boolean {
        if(!supported(a))return false
        val activity=a!!
        if(owner?.get()!==activity) { removeCover(); owner=WeakReference(activity) }
        if(!enabled) {
            allowedUntil=0;validUntil=0;summary="Recuperando orientação"
            handler.removeCallbacks(expire)
            if(active(activity)) { cover?.text="Navegação encerrada";activity.finish() } else removeCover()
            return true
        }
        val now=SystemClock.elapsedRealtime()
        allowedUntil=now+25000L
        validUntil=now+validMs.coerceIn(0,15000)
        summary=text.take(280)
        if(active(activity)) show(activity) else refresh()
        return true
    }
    fun enter(a:Activity?):Boolean {
        if(!supported(a)||owner?.get()!==a||SystemClock.elapsedRealtime()>=allowedUntil)return false
        val activity=a!!
        if(active(activity))return true
        show(activity)
        if(cover==null)return false
        val result=try {
            activity.enterPictureInPictureMode(PictureInPictureParams.Builder().setAspectRatio(Rational(16,9)).build())
        } catch (_:RuntimeException) { false }
        if(!result) { removeCover();handler.removeCallbacks(expire) }
        return result
    }
    fun onLeave(a:Activity) { enter(a) }
    fun onMode(a:Activity,inPip:Boolean) {
        if(owner?.get()!==a)return
        if(inPip)show(a) else { removeCover();handler.removeCallbacks(expire) }
        onChange?.invoke(inPip)
    }
    fun onDestroyed(a:Activity) {
        if(owner?.get()!==a)return
        removeCover();handler.removeCallbacks(expire);allowedUntil=0;validUntil=0;owner=null
        onChange?.invoke(false)
    }
}
class BevansNavigationPipModule : Module() {
    override fun definition()=ModuleDefinition {
        Name("BevansNavigationPip")
        Events("mudouPip")
        OnCreate { PipController.onChange={ ativo -> sendEvent("mudouPip",mapOf("ativo" to ativo)) } }
        OnDestroy { PipController.onChange=null }
        Function("ativo") { PipController.active(appContext.currentActivity) }
        AsyncFunction("disponivel") { PipController.supported(appContext.currentActivity) }.runOnQueue(Queues.MAIN)
        AsyncFunction("configurar") { ativo:Boolean,texto:String,validadeMs:Int ->
            PipController.configure(appContext.currentActivity,ativo,texto,validadeMs)
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("entrar") { PipController.enter(appContext.currentActivity) }.runOnQueue(Queues.MAIN)
    }
}
