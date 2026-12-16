package co.sparkand.spark

/**
 * Turns what a notification shows into messages, without any Android types, so it can be tested.
 * Messaging apps either use Android's "messaging style" (a list of sender + text + time),
 * or just a title (usually the sender) and a text.
 */
object Extract {
    data class StyleLine(val sender: String?, val text: String?, val at: Long)

    /** Lines that are only counters or placeholders, not real messages. */
    private val NOISE = listOf(
        Regex("^\\d+\\s*(new )?messages?( from \\d+ chats?)?$", RegexOption.IGNORE_CASE),
        Regex("^새 메시지 ?\\d*개?$"),
        Regex("^메시지 \\d+개$"),
        Regex("^\\d+件の新着メッセージ$"),
        Regex("^Checking for new messages", RegexOption.IGNORE_CASE),
    )

    fun isNoise(text: String): Boolean = NOISE.any { it.containsMatchIn(text.trim()) }

    fun fromStyle(app: String, conversation: String?, lines: List<StyleLine>, postedAt: Long, keepLast: Int = 3): List<Msg> =
        lines.takeLast(keepLast).mapNotNull { l ->
            val text = l.text?.trim().orEmpty()
            if (text.isEmpty() || isNoise(text)) null
            else Msg(app, l.sender?.trim().takeUnless { it.isNullOrEmpty() } ?: (conversation ?: app), conversation?.trim().orEmpty(), text, if (l.at > 0) l.at else postedAt)
        }

    fun fromPlain(app: String, title: String?, text: String?, bigText: String?, subText: String?, postedAt: Long): Msg? {
        val body = (bigText?.takeIf { it.isNotBlank() } ?: text)?.trim().orEmpty()
        if (body.isEmpty() || isNoise(body)) return null
        val from = title?.trim().orEmpty().ifEmpty { app }
        return Msg(app, from, subText?.trim().orEmpty(), body, postedAt)
    }
}
