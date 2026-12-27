package com.kanosena.app

import android.app.Application
import android.app.NotificationManager
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.video.VideoFrameDecoder
import com.kanosena.app.core.Api
import com.kanosena.app.core.PhotoDesk
import com.kanosena.app.core.PhotoStore
import com.kanosena.app.core.Problem
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch

/** What the whole app shares. */
class KanosenaApp : Application(), SingletonImageLoader.Factory {
    /** Outlives every screen, so a save or an upload isn't cut short by leaving one. */
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val vault by lazy { Vault(this) }
    val drafts by lazy { Drafts(this) }
    val kept by lazy { Kept(this) }
    val choices by lazy { Choices(this) }
    val uploads by lazy { Uploads(this) }
    val photos by lazy {
        PhotoDesk(PhotoStore(File(filesDir, "photos")), scope, { from, to -> uploads.redraw(from, to) }).apply {
            // until a screen says otherwise
            isVisible = false
            pressed = { PhotoJob.plan(this@KanosenaApp) }
            refused = { if (!isVisible) Push.sayNotSent(this@KanosenaApp, it) }
        }
    }
    val api by lazy { Api(BuildConfig.API, vault, BuildConfig.VERSION_NAME) }

    /** A notification came in while the app was open. */
    val arrived = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    override fun onCreate() {
        super.onCreate()
        Push.start(this)
        unlock()
        stopNews()
    }

    /** Each time the app starts: the phone's Keystore may have failed only for a moment. */
    fun unlock() {
        vault.open()
        // nothing of someone whose session can't be read stays for the next person
        if (vault.isBroken) signedOut()
    }

    override fun newImageLoader(context: PlatformContext) =
        ImageLoader.Builder(context).components { add(VideoFrameDecoder.Factory()) }.build()

    /** Nothing of the account stays, except the unfinished posts for the next time. */
    fun signedOut() {
        vault.signOut()
        photos.close()
        getSystemService(NotificationManager::class.java).cancelAll()
        stopNews()
        scope.launch(Dispatchers.IO) {
            kept.clear()
            SingletonImageLoader.get(this@KanosenaApp).run {
                memoryCache?.clear()
                diskCache?.clear()
            }
        }
    }

    /** Signed out without a connection: keeps trying until this phone gets no more of their news. */
    private fun stopNews() {
        if (!choices.leaving) return
        scope.launch {
            while (choices.leaving && vault.token == null) {
                if (Push.forget()) choices.leaving = false else delay(60_000)
            }
        }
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
