package co.sparkand.spark

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import java.io.File

/**
 * Android hands Spark the notifications the phone shows, once the person allows it in
 * Settings. Spark keeps only messages from the messaging apps that are switched on, and only
 * what the notification itself shows. It never replies, opens chats or dismisses anything.
 */
class MessageListener : NotificationListenerService() {
    companion object {
        fun store(ctx: android.content.Context) = MessageStore(File(ctx.filesDir, "messages.json"))
    }

    override fun onListenerConnected() {
        // Pick up what is already on screen when access is first allowed.
        try { activeNotifications?.forEach { take(it) } } catch (e: Exception) { /* not allowed yet */ }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        try { take(sbn) } catch (e: Exception) { /* a strange notification must never crash Spark */ }
    }

    private fun take(sbn: StatusBarNotification) {
        val pkg = sbn.packageName ?: return
        if (pkg == packageName || !Apps.isOn(this, pkg)) return
        val n = sbn.notification ?: return
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        if (sbn.isOngoing) return
        val app = Apps.nameOf(pkg) ?: return
        val store = store(this)

        val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n)
        if (style != null && style.messages.isNotEmpty()) {
            val lines = style.messages.map {
                Extract.StyleLine(it.person?.name?.toString(), it.text?.toString(), it.timestamp)
            }
            val conv = style.conversationTitle?.toString()
            Extract.fromStyle(app, conv, lines, sbn.postTime).forEach { store.add(it) }
            return
        }
        val e = n.extras ?: return
        Extract.fromPlain(
            app,
            e.getCharSequence(Notification.EXTRA_TITLE)?.toString(),
            e.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
            e.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString(),
            e.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString(),
            sbn.postTime,
        )?.let { store.add(it) }
    }
}
