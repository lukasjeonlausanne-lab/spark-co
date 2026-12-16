package co.sparkand.spark

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** One message as the notification showed it. */
data class Msg(val app: String, val from: String, val conv: String, val text: String, val at: Long) {
    fun toJson(): JSONObject = JSONObject().put("app", app).put("from", from).put("conv", conv).put("text", text).put("at", at)

    companion object {
        fun fromJson(o: JSONObject) = Msg(o.optString("app"), o.optString("from"), o.optString("conv"), o.optString("text"), o.optLong("at"))
    }
}

/**
 * Messages kept on the phone, in the app's private storage, for 48 hours at most.
 * Nothing here leaves the phone unless the person asks Spark for a summary or an answer.
 */
class MessageStore(private val file: File, private val now: () -> Long = System::currentTimeMillis) {
    companion object {
        const val KEEP_MS = 48L * 60 * 60 * 1000
        const val MAX = 600
        private const val SAME_WINDOW_MS = 10L * 60 * 1000
        private const val MAX_TEXT = 1000
    }

    private val lock = Any()
    private var cache: MutableList<Msg>? = null

    private fun load(): MutableList<Msg> {
        cache?.let { return it }
        val list = mutableListOf<Msg>()
        try {
            if (file.exists()) {
                val arr = JSONArray(file.readText())
                for (i in 0 until arr.length()) list.add(Msg.fromJson(arr.getJSONObject(i)))
            }
        } catch (e: Exception) {
            // A damaged file is replaced rather than stopping the app.
        }
        cache = list
        return list
    }

    private fun save(list: List<Msg>) {
        val arr = JSONArray()
        list.forEach { arr.put(it.toJson()) }
        val tmp = File(file.parentFile, file.name + ".tmp")
        tmp.writeText(arr.toString())
        tmp.renameTo(file)
    }

    private fun prune(list: MutableList<Msg>) {
        val cutoff = now() - KEEP_MS
        list.removeAll { it.at < cutoff }
        if (list.size > MAX) list.subList(0, list.size - MAX).clear()
    }

    /** Adds a message unless the same one is already kept (apps re-post notifications often). */
    fun add(m: Msg): Boolean = synchronized(lock) {
        val text = m.text.trim().take(MAX_TEXT)
        if (text.isEmpty()) return false
        val msg = m.copy(text = text, from = m.from.trim().take(120), conv = m.conv.trim().take(120))
        val list = load()
        val dup = list.any { it.app == msg.app && it.from == msg.from && it.conv == msg.conv && it.text == msg.text && kotlin.math.abs(it.at - msg.at) < SAME_WINDOW_MS }
        if (dup) return false
        list.add(msg)
        list.sortBy { it.at }
        prune(list)
        save(list)
        true
    }

    fun since(fromMs: Long): List<Msg> = synchronized(lock) {
        val list = load()
        prune(list)
        list.filter { it.at >= fromMs }
    }

    fun count(fromMs: Long): Int = since(fromMs).size

    fun clear() = synchronized(lock) {
        cache = mutableListOf()
        file.delete()
    }
}
