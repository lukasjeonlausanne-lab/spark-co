package co.sparkand.spark

import android.content.Context
import android.util.Base64
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Sign-in runs in Chrome (Google blocks sign-in inside apps). Before it starts, the app makes a
 * secret key and sends only its fingerprint. Chrome comes back with a sealed ticket, and the
 * server accepts the ticket only together with the key, which never leaves this app.
 */
object SignIn {
    private fun b64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

    fun challengeOf(verifier: String): String = b64(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))

    /** Starts a sign-in for one provider and returns the address to open in Chrome. */
    fun start(c: Context, provider: String): String {
        val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val verifier = b64(bytes)
        c.getSharedPreferences("signin", Context.MODE_PRIVATE).edit()
            .putString("verifier_$provider", verifier).putLong("at_$provider", System.currentTimeMillis()).apply()
        return "${BuildConfig.SITE}/auth/$provider?app=${challengeOf(verifier)}"
    }

    /** The key for a sign-in started in the last 15 minutes, used once. */
    fun takeVerifier(c: Context, provider: String): String? {
        val p = c.getSharedPreferences("signin", Context.MODE_PRIVATE)
        val v = p.getString("verifier_$provider", null)
        val at = p.getLong("at_$provider", 0)
        p.edit().remove("verifier_$provider").remove("at_$provider").apply()
        return if (v != null && System.currentTimeMillis() - at < 15 * 60 * 1000) v else null
    }
}
