package com.kanosena.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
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

    /** A notification was tapped. The extras are the ones Google passes on. */
    private fun tapped(intent: Intent) {
        val type = intent.getStringExtra("type") ?: return
        model.arrivedFrom(type, intent.getStringExtra("organizationId"))
    }
}
