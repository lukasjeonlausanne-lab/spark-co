package co.sparkand.spark

import android.content.Context
import android.speech.tts.TextToSpeech
import java.util.Locale

/** Reads Spark's answers aloud with the phone's own voice (the in-app browser has no voice). */
class Speaker(context: Context) : TextToSpeech.OnInitListener {
    private val tts = TextToSpeech(context.applicationContext, this)
    private var ready = false
    private var pending: Triple<String, String, Float>? = null

    override fun onInit(status: Int) {
        ready = status == TextToSpeech.SUCCESS
        pending?.let { (t, l, r) -> speak(t, l, r) }
        pending = null
    }

    fun speak(text: String, lang: String, rate: Float) {
        if (!ready) { pending = Triple(text, lang, rate); return }
        tts.language = Locale.forLanguageTag(lang.ifBlank { "en-US" })
        tts.setSpeechRate(rate.coerceIn(0.5f, 2f))
        tts.speak(text.take(4000), TextToSpeech.QUEUE_FLUSH, null, "spark")
    }

    fun stop() { if (ready) tts.stop() }
    fun shutdown() { tts.shutdown() }
}
