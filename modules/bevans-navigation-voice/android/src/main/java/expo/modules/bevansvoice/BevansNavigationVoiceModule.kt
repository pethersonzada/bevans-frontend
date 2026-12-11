package expo.modules.bevansvoice

import android.media.AudioAttributes
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues

/** Síntese local: sem chamadas ao Mapbox, endereços ou serviços de voz externos. */
class BevansNavigationVoiceModule : Module() {
    private val handler=Handler(Looper.getMainLooper())
    private var tts:TextToSpeech?=null
    private var generation=0
    private var ready=false
    private var utterance=0L
    private val expire=Runnable { tts?.stop() }
    private fun stopSpeech() {
        handler.removeCallbacks(expire)
        tts?.stop()
    }
    private fun release() {
        generation++
        ready=false
        stopSpeech()
        tts?.shutdown()
        tts=null
    }
    private fun state(value:String) { sendEvent("estadoVoz",mapOf("estado" to value)) }
    override fun definition()=ModuleDefinition {
        Name("BevansNavigationVoice")
        Events("estadoVoz")
        AsyncFunction("ativar") {
            release()
            val context=appContext.reactContext
            if(context==null) false else {
                val expected=generation
                state("preparando")
                try {
                    tts=TextToSpeech(context.applicationContext) { status ->
                        handler.post {
                            if(expected==generation) {
                                val engine=tts
                                try { if(status==TextToSpeech.SUCCESS && engine!=null) {
                                    // Não recorrer a vozes que exigem rede.
                                    val voice=engine.voices?.filter {
                                        !it.isNetworkConnectionRequired && it.locale.language=="pt"
                                    }?.sortedByDescending { it.locale.country=="BR" }?.firstOrNull()
                                    ready=voice!=null && engine.setVoice(voice)==TextToSpeech.SUCCESS
                                    if(ready) engine.setAudioAttributes(AudioAttributes.Builder()
                                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                                } } catch (_:RuntimeException) { ready=false;stopSpeech() }
                                state(if(ready) "pronta" else "indisponivel")
                            }
                        }
                    }
                    true
                } catch (_:RuntimeException) { release();state("indisponivel");false }
            }
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("falar") { texto:String,validadeAte:Double ->
            val remaining=validadeAte-System.currentTimeMillis()
            if(!ready || !remaining.isFinite() || remaining<=0 || remaining>15000 || texto.isBlank() || texto.length>120) false
            else {
                val engine=tts
                stopSpeech()
                val ok=engine?.speak(texto,TextToSpeech.QUEUE_FLUSH,null,"bevans-"+(++utterance))==TextToSpeech.SUCCESS
                if(ok) handler.postDelayed(expire,remaining.toLong())
                ok
            }
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("parar") { stopSpeech();true }.runOnQueue(Queues.MAIN)
        AsyncFunction("desativar") { release();true }.runOnQueue(Queues.MAIN)
        OnDestroy { handler.post { release() } }
    }
}
