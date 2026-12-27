package com.kanosena.app

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.core.content.IntentCompat
import com.kanosena.app.ui.KanosenaTheme
import com.kanosena.app.ui.Shell

class MainActivity : ComponentActivity() {
    private val model: AppModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // not again when the phone is only turned round
        if (savedInstanceState == null) tapped(intent)
        setContent {
            val dark = model.look == "dark" || (model.look != "light" && isSystemInDarkTheme())
            LaunchedEffect(dark) {
                val clear = android.graphics.Color.TRANSPARENT
                val bars = if (dark) SystemBarStyle.dark(clear) else SystemBarStyle.light(clear, clear)
                enableEdgeToEdge(bars, bars)
            }
            KanosenaTheme(model.look) { Shell(model) }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        tapped(intent)
    }

    override fun onStart() {
        super.onStart()
        // back from the website or after a while: the lists may be old
        model.changed()
        model.refreshPush()
    }

    /** Photos another app has handed over. Never a way into our own files. */
    private fun shared(intent: Intent): List<Uri> = when (intent.action) {
        Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
        Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
        else -> emptyList()
    }.filter { it.scheme == ContentResolver.SCHEME_CONTENT && it.authority?.startsWith(packageName) != true }

    /** A notification was tapped. The extras are the ones Google passes on. */
    private fun tapped(intent: Intent) {
        // opened again from the list of apps: it was done the first time
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val photos = shared(intent)
        if (photos.isNotEmpty()) return model.share(photos)
        val type = intent.getStringExtra("type") ?: return
        model.arrivedFrom(type, intent.getStringExtra("organizationId"))
    }
}
