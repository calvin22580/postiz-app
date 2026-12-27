package com.kanosena.app

import android.app.Application
import com.kanosena.app.core.Api
import com.kanosena.app.core.Problem
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch

/** What the whole app shares. */
class KanosenaApp : Application() {
    /** Outlives every screen, so a save or an upload isn't cut short by leaving one. */
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val vault by lazy { Vault(this) }
    val drafts by lazy { Drafts(this) }
    val kept by lazy { Kept(this) }
    val choices by lazy { Choices(this) }
    val uploads by lazy { Uploads(this) }
    val api by lazy { Api(BuildConfig.API, vault, BuildConfig.VERSION_NAME) }

    /** A notification came in while the app was open. */
    val arrived = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    override fun onCreate() {
        super.onCreate()
        Push.start(this)
    }

    fun news() {
        arrived.tryEmit(Unit)
    }

    /** Tells the server where this phone gets its notifications, and which ones. */
    fun tokenChanged(token: String) {
        if (vault.token == null || !Push.allowed(this)) return
        scope.launch {
            try {
                api.saveNotifications(token, choices.sent, choices.failed, choices.other)
            } catch (_: Problem) {
                // it is sent again each time the app opens
            }
        }
    }
}
