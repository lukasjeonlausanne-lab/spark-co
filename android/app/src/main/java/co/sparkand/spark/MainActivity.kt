package co.sparkand.spark

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.window.OnBackInvokedDispatcher
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.app.NotificationManagerCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject

/**
 * Spark for Android: the Spark website in a full-screen view, plus a small bridge
 * (window.SparkPhone) that only Spark's own address can use, for phone messages and voice.
 */
class MainActivity : Activity() {
    companion object {
        const val ACTION_SIGNED_IN = "co.sparkand.spark.SIGNED_IN"
        const val ACTION_OPEN = "co.sparkand.spark.OPEN"
        /** Pages a sparkco://open link may show. */
        val PAGES = setOf("app", "apps")
        private val SITE_URI: Uri = Uri.parse(BuildConfig.SITE)
    }

    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private var reply: JavaScriptReplyProxy? = null
    private val speaker by lazy { Speaker(this) }
    private val store by lazy { MessageListener.store(this) }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this)
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.setSupportMultipleWindows(false)
            settings.userAgentString = settings.userAgentString + " SparkAndroid/" + BuildConfig.VERSION_NAME
            webViewClient = SparkClient()
        }
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        // Start in the colours the page last asked for, so a light page doesn't open on black.
        applyTheme(getSharedPreferences("look", MODE_PRIVATE).getBoolean("light", false))
        // Keep the page clear of the status bar and gesture bar (Android 15 draws edge to edge).
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "SparkPhone", setOf(BuildConfig.SITE)) { _, message, origin, isMainFrame, proxy ->
                // Only Spark's own page, in the main frame, may talk to the phone.
                if (!isMainFrame || origin.scheme != SITE_URI.scheme || origin.host != SITE_URI.host) return@addWebMessageListener
                reply = proxy
                handle(message.data ?: return@addWebMessageListener, proxy)
            }
        }

        // Back gesture: step back through Spark's pages first (Android 13+ uses this callback).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
                if (web.canGoBack()) web.goBack() else finish()
            }
        }

        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        else web.loadUrl(BuildConfig.SITE + "/app")
        handleSignIn(intent)
        handleOpen(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleSignIn(intent)
        handleOpen(intent)
    }

    /** Light or dark: the page's background around it, and dark or light status bar icons. */
    @Suppress("DEPRECATION")
    private fun applyTheme(light: Boolean) {
        val bg = Color.parseColor(if (light) "#f6f5f1" else "#0a0a0a")
        root.setBackgroundColor(bg)
        web.setBackgroundColor(bg)
        window.statusBarColor = bg
        window.navigationBarColor = bg
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }

    /** sparkco://open?page=apps from the website: show that page of Spark. */
    private fun handleOpen(intent: Intent?) {
        if (intent?.action != ACTION_OPEN) return
        val page = intent.getStringExtra("page")?.takeIf { it in PAGES } ?: return
        intent.action = null
        web.loadUrl("${BuildConfig.SITE}/$page")
    }

    override fun onResume() {
        super.onResume()
        // Coming back from Android's settings: let the page check notification access again.
        event("refresh")
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    @Deprecated("Back button on Android 12 and older; newer versions use the callback above")
    @SuppressLint("GestureBackNavigation")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        speaker.shutdown()
        web.destroy()
        super.onDestroy()
    }

    // ----- bridge -----
    private fun event(name: String) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        try { reply?.postMessage(JSONObject().put("event", name).toString()) } catch (e: Exception) { /* page gone */ }
    }

    private fun answer(proxy: JavaScriptReplyProxy, id: Int, result: Any?) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        proxy.postMessage(JSONObject().put("id", id).put("result", result ?: JSONObject.NULL).toString())
    }

    private fun hasAccess() = NotificationManagerCompat.getEnabledListenerPackages(this).contains(packageName)

    private fun handle(raw: String, proxy: JavaScriptReplyProxy) {
        val m = try { JSONObject(raw) } catch (e: Exception) { return }
        val id = m.optInt("id")
        val args = m.optJSONObject("args") ?: JSONObject()
        when (m.optString("cmd")) {
            "status" -> {
                // Every app Spark knows, with whether it is on this phone and linked, and its
                // recent activity, for the Messaging apps page.
                val access = hasAccess()
                val now = System.currentTimeMillis()
                val day = now - 24L * 60 * 60 * 1000
                val recent = if (access) store.since(now - MessageStore.KEEP_MS) else emptyList()
                val installed = Apps.installed(this).map { it.pkg }.toSet()
                val apps = JSONArray()
                Apps.KNOWN.distinctBy { it.pkg }.forEach { a ->
                    val mine = recent.filter { it.app == a.name }
                    apps.put(JSONObject()
                        .put("id", a.pkg).put("name", a.name)
                        .put("installed", a.pkg in installed)
                        .put("on", Apps.isOn(this, a.pkg))
                        .put("count", mine.count { it.at >= day })
                        .put("last", mine.maxOfOrNull { it.at } ?: 0L))
                }
                answer(proxy, id, JSONObject()
                    .put("access", access).put("apps", apps)
                    .put("count", recent.count { it.at >= day })
                    .put("version", BuildConfig.VERSION_NAME))
            }
            "openApp" -> {
                val pkg = args.optString("id")
                val launch = if (Apps.nameOf(pkg) != null) packageManager.getLaunchIntentForPackage(pkg) else null
                if (launch != null) startActivity(launch)
                answer(proxy, id, launch != null)
            }
            "messages" -> {
                val arr = JSONArray()
                if (hasAccess()) {
                    val on = Apps.KNOWN.filter { Apps.isOn(this, it.pkg) }.map { it.name }.toSet()
                    store.since(System.currentTimeMillis() - MessageStore.KEEP_MS).filter { it.app in on }.forEach { arr.put(it.toJson()) }
                }
                answer(proxy, id, arr)
            }
            "openAccess" -> { openAccessSettings(); answer(proxy, id, true) }
            "setApp" -> { Apps.setOn(this, args.optString("id"), args.optBoolean("on")); answer(proxy, id, true) }
            "clear" -> { store.clear(); answer(proxy, id, true) }
            "speak" -> { speaker.speak(args.optString("text"), args.optString("lang"), args.optDouble("rate", 1.0).toFloat()); answer(proxy, id, true) }
            "stopSpeaking" -> { speaker.stop(); answer(proxy, id, true) }
            "theme" -> {
                val light = args.optBoolean("light", false)
                getSharedPreferences("look", MODE_PRIVATE).edit().putBoolean("light", light).apply()
                applyTheme(light)
                answer(proxy, id, true)
            }
            else -> answer(proxy, id, null)
        }
    }

    private fun openAccessSettings() {
        val component = ComponentName(this, MessageListener::class.java)
        val direct = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
            Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component.flattenToString())
        else null
        try { startActivity(direct ?: Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        catch (e: Exception) { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
    }

    // ----- sign-in through Chrome -----
    private fun openInChrome(url: String) {
        val dark = CustomTabColorSchemeParams.Builder().setToolbarColor(Color.parseColor("#0a0a0a")).build()
        CustomTabsIntent.Builder().setDefaultColorSchemeParams(dark).setShowTitle(true).build()
            .launchUrl(this, Uri.parse(url))
    }

    private fun handleSignIn(intent: Intent?) {
        if (intent?.action != ACTION_SIGNED_IN) return
        val provider = intent.getStringExtra("provider")?.takeIf { it == "google" || it == "microsoft" } ?: return
        val ticket = intent.getStringExtra("ticket")
        val verifier = SignIn.takeVerifier(this, provider)
        intent.action = null
        if (intent.getBooleanExtra("error", false) || ticket == null || verifier == null) {
            web.loadUrl("${BuildConfig.SITE}/app?auth_error=$provider#sources")
            return
        }
        // Finish the sign-in inside Spark's own page, so the sign-in cookie lands in this app.
        val body = JSONObject().put("ticket", ticket).put("verifier", verifier).toString()
        val js = """
            fetch('/auth/app/redeem', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: ${JSONObject.quote(body)} })
              .then(r => location.replace('/app?' + (r.ok ? 'connected' : 'auth_error') + '=$provider#sources'))
              .catch(() => location.replace('/app?auth_error=$provider#sources'));
        """.trimIndent()
        val run = { web.evaluateJavascript(js, null) }
        // The page must be Spark's own before the request is sent.
        if (web.url?.startsWith(BuildConfig.SITE) == true) run()
        else {
            web.webViewClient = object : SparkClient() {
                override fun onPageFinished(view: WebView, url: String) {
                    super.onPageFinished(view, url)
                    if (url.startsWith(BuildConfig.SITE)) { web.webViewClient = SparkClient(); run() }
                }
            }
            web.loadUrl(BuildConfig.SITE + "/app")
        }
    }

    open inner class SparkClient : WebViewClient() {
        // If the phone's web engine crashes or is reclaimed, start Spark's screen again instead of closing.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            (view.parent as? ViewGroup)?.removeView(view)
            view.destroy()
            recreate()
            return true
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            val own = url.scheme == SITE_URI.scheme && url.host == SITE_URI.host
            if (own) {
                // Connect buttons: sign in through Chrome with a one-time key.
                val m = Regex("^/auth/(google|microsoft)$").find(url.path ?: "")
                if (m != null && url.getQueryParameter("app") == null) {
                    openInChrome(SignIn.start(this@MainActivity, m.groupValues[1]))
                    return true
                }
                return false
            }
            // Everything else (other websites, email links) opens outside the app.
            try { startActivity(Intent(Intent.ACTION_VIEW, url)) } catch (e: Exception) { /* nothing can open it */ }
            return true
        }
    }
}
