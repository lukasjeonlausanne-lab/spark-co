package co.sparkand.spark

import android.content.Context
import android.content.pm.PackageManager

/** Messaging apps Spark knows. Work apps start switched off; the person can change any of them. */
data class KnownApp(val pkg: String, val name: String, val onByDefault: Boolean)

object Apps {
    val KNOWN = listOf(
        KnownApp("com.kakao.talk", "KakaoTalk", true),
        KnownApp("com.whatsapp", "WhatsApp", true),
        KnownApp("com.whatsapp.w4b", "WhatsApp Business", true),
        KnownApp("jp.naver.line.android", "LINE", true),
        KnownApp("com.instagram.android", "Instagram", true),
        KnownApp("com.facebook.orca", "Messenger", true),
        KnownApp("org.telegram.messenger", "Telegram", true),
        KnownApp("com.tencent.mm", "WeChat", true),
        KnownApp("com.viber.voip", "Viber", true),
        KnownApp("com.google.android.apps.messaging", "Messages", true),
        KnownApp("com.samsung.android.messaging", "Samsung Messages", true),
        KnownApp("com.android.mms", "Text messages", true),
        KnownApp("com.discord", "Discord", false),
        KnownApp("com.Slack", "Slack", false),
        KnownApp("com.microsoft.teams", "Microsoft Teams", false),
    )
    private val byPkg = KNOWN.associateBy { it.pkg }

    fun nameOf(pkg: String): String? = byPkg[pkg]?.name

    private fun prefs(c: Context) = c.getSharedPreferences("apps", Context.MODE_PRIVATE)

    fun isOn(c: Context, pkg: String): Boolean {
        val app = byPkg[pkg] ?: return false
        return prefs(c).getBoolean(pkg, app.onByDefault)
    }

    fun setOn(c: Context, pkg: String, on: Boolean) {
        if (byPkg.containsKey(pkg)) prefs(c).edit().putBoolean(pkg, on).apply()
    }

    /** The known apps that are installed on this phone. */
    fun installed(c: Context): List<KnownApp> = KNOWN.filter {
        try { c.packageManager.getApplicationInfo(it.pkg, 0); true } catch (e: PackageManager.NameNotFoundException) { false }
    }
}
