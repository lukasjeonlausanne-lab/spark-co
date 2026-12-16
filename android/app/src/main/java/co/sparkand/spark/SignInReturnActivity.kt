package co.sparkand.spark

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/** Receives sparkco://signed-in from Chrome after sign-in and hands it to the main screen. */
class SignInReturnActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val data = intent?.data
        if (data != null) {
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
