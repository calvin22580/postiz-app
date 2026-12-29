package com.kanosena.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.kanosena.app.core.PhotoBatch
import com.kanosena.app.core.Words
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

object Push {
    /** Only with a Firebase project to talk to. */
    val built = BuildConfig.PUSH_PROJECT.isNotEmpty() && BuildConfig.PUSH_APP.isNotEmpty() &&
        BuildConfig.PUSH_KEY.isNotEmpty() && BuildConfig.PUSH_SENDER.isNotEmpty()

    fun start(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        // the ids are the server's three kinds of news
        for ((id, name) in listOf("fail" to Words.NEWS_FAILED, "success" to Words.NEWS_SENT, "info" to Words.NEWS_OTHER)) {
            manager.createNotificationChannel(
                NotificationChannel(id, name, if (id == "fail") NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        if (!built || FirebaseApp.getApps(context).isNotEmpty()) return
        FirebaseApp.initializeApp(
            context,
            FirebaseOptions.Builder()
                .setProjectId(BuildConfig.PUSH_PROJECT).setApplicationId(BuildConfig.PUSH_APP)
                .setApiKey(BuildConfig.PUSH_KEY).setGcmSenderId(BuildConfig.PUSH_SENDER)
                .build(),
        )
    }

    fun allowed(context: Context) = NotificationManagerCompat.from(context).areNotificationsEnabled() &&
        (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)

    const val NOT_SENT = "photos-not-sent"

    /** From this phone itself: we said the photos would go by themselves, and they won't. */
    fun sayNotSent(app: KanosenaApp, batch: PhotoBatch) {
        if (!allowed(app) || !app.choices.failed) return
        val open = PendingIntent.getActivity(
            app, NOT_SENT.hashCode(),
            Intent(app, MainActivity::class.java).putExtra("type", NOT_SENT).putExtra("organizationId", batch.business.ifEmpty { null }),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val shown = NotificationCompat.Builder(app, "fail")
            .setSmallIcon(R.drawable.mark).setColor(app.getColor(R.color.violet))
            .setContentTitle(Words.NOT_SENT_TITLE).setContentText(Words.NOT_SENT_TEXT)
            .setContentIntent(open).setAutoCancel(true)
            .build()
        app.getSystemService(NotificationManager::class.java).notify(NOT_SENT, 0, shown)
    }

    /** Before Android 13 there is no question to ask: it is switched on in the phone's settings. */
    fun settings(context: Context) =
        context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))

    /** This phone's address for notifications, or null when Google can't give one now. */
    suspend fun token(): String? = if (!built) null else suspendCancellableCoroutine { waiting ->
        FirebaseMessaging.getInstance().token.addOnCompleteListener { waiting.resume(if (it.isSuccessful) it.result else null) }
    }

    /** Google then tells the server that the address is gone. */
    suspend fun forget(): Boolean = !built || suspendCancellableCoroutine { waiting ->
        FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener { waiting.resume(it.isSuccessful) }
    }
}

class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        (application as KanosenaApp).tokenChanged(token)
    }

    // With the app open Google leaves the showing to us. Closed, it shows them itself.
    override fun onMessageReceived(message: RemoteMessage) {
        val notice = message.notification ?: return
        val kind = message.data["type"].takeIf { it in listOf("fail", "success") } ?: "info"
        val open = PendingIntent.getActivity(
            this, message.data.hashCode(),
            Intent(this, MainActivity::class.java).putExtra("type", kind).putExtra("organizationId", message.data["organizationId"]).putExtra("page", message.data["page"]),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        if (!Push.allowed(this) || (application as KanosenaApp).vault.token == null) return
        val shown = NotificationCompat.Builder(this, kind)
            .setSmallIcon(R.drawable.mark).setColor(getColor(R.color.violet))
            .setContentTitle(notice.title).setContentText(notice.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(notice.body))
            .setContentIntent(open).setAutoCancel(true)
            .build()
        getSystemService(NotificationManager::class.java).notify(notice.tag, 0, shown)
        (application as KanosenaApp).news()
    }
}
