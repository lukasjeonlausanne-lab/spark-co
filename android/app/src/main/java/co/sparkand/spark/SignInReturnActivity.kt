package co.sparkand.spark

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Receives Spark links from Chrome and hands them to the main screen:
 * sparkco://signed-in after sign-in, and sparkco://open?page=apps from the website.
 */
class SignInReturnActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val data = intent?.data
        if (data?.host == "open") {
            val page = data.getQueryParameter("page")?.takeIf { it in MainActivity.PAGES } ?: "app"
            startActivity(Intent(this, MainActivity::class.java).apply {
                action = MainActivity.ACTION_OPEN
                putExtra("page", page)
                addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            })
        } else if (data?.host == "signed-in") {
            startActivity(Intent(this, MainActivity::class.java).apply {
                action = MainActivity.ACTION_SIGNED_IN
                putExtra("provider", data.getQueryParameter("p"))
                putExtra("ticket", data.getQueryParameter("ticket"))
                putExtra("error", data.getQueryParameter("error") != null)
                addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            })
        }
        finish()
    }
}
