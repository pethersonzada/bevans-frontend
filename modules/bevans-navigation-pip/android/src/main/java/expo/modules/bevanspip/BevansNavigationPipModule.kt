package expo.modules.bevanspip

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Rational
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.LinearLayout
import org.json.JSONObject
import org.json.JSONArray
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues
import java.lang.ref.WeakReference

/** Somente projeção normalizada do trecho confirmado; sem mapa-base ou coordenadas reais. */
private class CroquiView(context:android.content.Context):View(context) {
    private val paint=Paint(Paint.ANTI_ALIAS_FLAG)
    private var linha:List<Pair<Float,Float>> = emptyList()
    private var van:Pair<Float,Float>?=null
    fun atualizar(json:String) {
        linha=emptyList();van=null
        if(json.isNotEmpty()&&json.length<=1800)try {
            val obj=JSONObject(json);val a=obj.getJSONArray("linha")
            require(a.length() in 2..32)
            fun ponto(p:JSONArray):Pair<Float,Float>{
                require(p.length()==2)
                val x=p.getDouble(0).toFloat();val y=p.getDouble(1).toFloat()
                require(x.isFinite()&&y.isFinite()&&x in 0f..100f&&y in 0f..100f)
                return Pair(x,y)
            }
            val l=(0 until a.length()).map{ponto(a.getJSONArray(it))}
            val v=ponto(obj.getJSONArray("van"))
            linha=l;van=v
        }catch(_:Exception){linha=emptyList();van=null}
        visibility=if(van==null)View.GONE else View.VISIBLE
        invalidate()
    }
    override fun onDraw(canvas:Canvas) {
        super.onDraw(canvas)
        val v=van?:return
        val lado=minOf(width,height).toFloat();val dx=(width-lado)/2;val dy=(height-lado)/2
        fun x(p:Pair<Float,Float>)=dx+p.first*lado/100
        fun y(p:Pair<Float,Float>)=dy+p.second*lado/100
        val path=Path()
        linha.forEachIndexed{i,p->if(i==0)path.moveTo(x(p),y(p))else path.lineTo(x(p),y(p))}
        paint.color=Color.rgb(105,196,255);paint.style=Paint.Style.STROKE;paint.strokeWidth=maxOf(2f,lado*.04f)
        paint.strokeCap=Paint.Cap.ROUND;paint.strokeJoin=Paint.Join.ROUND
        canvas.drawPath(path,paint)
        paint.style=Paint.Style.FILL;paint.color=Color.WHITE
        canvas.drawCircle(x(v),y(v),maxOf(3f,lado*.05f),paint)
    }
}
/** Não cria outro motor, Activity, serviço, mapa-base ou solicitação Directions. */
object PipController {
    private val handler=Handler(Looper.getMainLooper())
    private var owner: WeakReference<Activity>?=null
    private var allowedUntil=0L
    private var validUntil=0L
    private var summary="Recuperando orientação"
    private var cover: LinearLayout?=null
    private var label: TextView?=null
    private var croquiView:CroquiView?=null
    private var croqui=""
    private var online=true
    var onChange: ((Boolean)->Unit)?=null
    private val expire=Runnable { refresh() }
    fun supported(a:Activity?):Boolean = a!=null && Build.VERSION.SDK_INT>=26 &&
        a.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    fun active(a:Activity?):Boolean = supported(a) && a!!.isInPictureInPictureMode
    private fun removeCover() {
        (cover?.parent as? FrameLayout)?.removeView(cover)
        cover=null;label=null;croquiView=null
    }
    private fun show(a:Activity) {
        if(cover==null) {
            val root=a.window.decorView as? FrameLayout ?: return
            val container=LinearLayout(a).apply {
                orientation=LinearLayout.HORIZONTAL
                gravity=Gravity.CENTER
                setBackgroundColor(Color.rgb(23,38,55))
            }
            val sketch=CroquiView(a).apply {
                visibility=View.GONE
                contentDescription="Trajeto esquemático e posição atual"
            }
            val text=TextView(a).apply {
                setTextColor(Color.WHITE)
                gravity=Gravity.CENTER
                setPadding(6,4,6,4)
                textSize=12f
                importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_YES
            }
            container.addView(sketch,LinearLayout.LayoutParams(0,-1,0.35f))
            container.addView(text,LinearLayout.LayoutParams(0,-1,0.65f))
            cover=container;label=text;croquiView=sketch
            root.addView(container,FrameLayout.LayoutParams(-1,-1))
        }
        refresh()
    }
    private fun refresh() {
        handler.removeCallbacks(expire)
        val a=owner?.get() ?: return
        val now=SystemClock.elapsedRealtime()
        if(now>=allowedUntil) {
            label?.text="Retorne ao BeVans para continuar"
            croquiView?.atualizar("")
            // A expiração invalida a orientação, não a sessão de navegação.
            return
        }
        label?.text=if(now<validUntil) summary else if(online)"Recuperando orientação" else "Recuperando orientação\nSem conexão"
        croquiView?.atualizar(if(now<validUntil)croqui else "")
        if(cover!=null) {
            val next=if(now<validUntil) minOf(validUntil,allowedUntil) else allowedUntil
            handler.postDelayed(expire,maxOf(1L,next-now))
        }
    }
    fun configure(a:Activity?,enabled:Boolean,text:String,validMs:Int,sketch:String,conectado:Boolean):Boolean {
        if(!supported(a))return false
        val activity=a!!
        if(owner?.get()!==activity) { removeCover(); owner=WeakReference(activity) }
        if(!enabled) {
            allowedUntil=0;validUntil=0;summary="Recuperando orientação";croqui=""
            handler.removeCallbacks(expire)
            if(active(activity)) { label?.text="Navegação encerrada";croquiView?.atualizar("");activity.finish() } else removeCover()
            return true
        }
        val now=SystemClock.elapsedRealtime()
        allowedUntil=now+25000L
        validUntil=now+validMs.coerceIn(0,15000)
        summary=text.take(280);croqui=sketch.take(1800);online=conectado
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
        removeCover();handler.removeCallbacks(expire);allowedUntil=0;validUntil=0;summary="Recuperando orientação";croqui="";owner=null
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
        AsyncFunction("configurar") { ativo:Boolean,texto:String,validadeMs:Int,croqui:String,online:Boolean ->
            PipController.configure(appContext.currentActivity,ativo,texto,validadeMs,croqui,online)
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("entrar") { PipController.enter(appContext.currentActivity) }.runOnQueue(Queues.MAIN)
    }
}
