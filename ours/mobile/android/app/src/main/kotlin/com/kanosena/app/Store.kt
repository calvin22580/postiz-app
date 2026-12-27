package com.kanosena.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import com.kanosena.app.core.Draft
import com.kanosena.app.core.NoKey
import com.kanosena.app.core.Session
import com.kanosena.app.core.Unlocked
import com.kanosena.app.core.json
import com.kanosena.app.core.unlock
import java.io.File
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.ProviderException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException

/** Replaces a file whole, or not at all: a crash never leaves half of one. */
fun File.replaceWith(text: String) {
    parentFile?.mkdirs()
    val next = File(parentFile, "$name.next")
    next.writeText(text)
    if (!next.renameTo(this)) throw IOException("Couldn't replace $name")
}

/** Who is signed in. The token is locked with a key that never leaves the phone's Keystore. */
class Vault(context: Context) : Session {
    private val saved = context.getSharedPreferences("session", Context.MODE_PRIVATE)

    @Volatile override var token: String? = null
        private set

    /** Someone was signed in, and the phone has lost the key to it. */
    var isBroken = false
        private set

    /** Someone is signed in, and the phone couldn't open it just now. It is kept for the next start. */
    val isShut get() = token == null && saved.contains("token")
    @Volatile override var business: String? = saved.getString("business", null)
        private set

    init {
        open()
    }

    /** Each time the app starts, when it didn't work before. */
    fun open() {
        if (token != null) return
        val locked = saved.getString("token", null) ?: return
        when (val found = unlock({ it is KeyPermanentlyInvalidatedException }) { unlockOnce(locked) }) {
            is Unlocked.Text -> token = found.text
            Unlocked.Lost -> isBroken = true
            Unlocked.NotNow -> Unit
        }
    }

    fun signIn(token: String) {
        saved.edit().putString("token", lock(token)).commit()
        this.token = token
    }

    fun choose(business: String?) {
        saved.edit().putString("business", business).apply()
        this.business = business
    }

    fun signOut() {
        saved.edit().clear().commit()
        token = null
        business = null
        isBroken = false
    }

    private val keys get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun key(): SecretKey {
        val store = keys
        (store.getKey(NAME, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build()
            )
            generateKey()
        }
    }

    private fun lock(text: String): String = try {
        lockOnce(text)
    } catch (_: GeneralSecurityException) {
        lockAfresh(text)
    } catch (_: ProviderException) {
        lockAfresh(text)
    }

    /** The key is there and doesn't work. It is only for this, so a new one takes its place. */
    private fun lockAfresh(text: String): String {
        keys.deleteEntry(NAME)
        return lockOnce(text)
    }

    private fun lockOnce(text: String): String {
        val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, key()) }
        return Base64.encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()), Base64.NO_WRAP)
    }

    // A key the phone has lost (after a restore, say) only means signing in again
    private fun unlockOnce(text: String): String {
        val bytes = Base64.decode(text, Base64.NO_WRAP)
        val key = keys.getKey(NAME, null) ?: throw NoKey()
        val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes, 0, 12)) }
        return String(cipher.doFinal(bytes, 12, bytes.size - 12))
    }

    private companion object {
        const val NAME = "session"
        const val CIPHER = "AES/GCM/NoPadding"
    }
}

/** What the owner is writing, one file each, kept until it is saved or thrown away. */
class Drafts(context: Context) {
    private val folder = File(context.filesDir, "drafts")

    @Synchronized fun keep(draft: Draft) = File(folder, "${draft.id}.json").replaceWith(json.encodeToString(Draft.serializer(), draft))

    @Synchronized fun all(): List<Draft> = folder.listFiles { file -> file.extension == "json" }.orEmpty()
        .sortedByDescending(File::lastModified)
        .mapNotNull { file ->
            try {
                json.decodeFromString(Draft.serializer(), file.readText())
            } catch (_: SerializationException) {
                null
            } catch (_: IOException) {
                null
            }
        }

    @Synchronized fun remove(draft: Draft) {
        File(folder, "${draft.id}.json").delete()
        draft.media.mapNotNull { it.file }.forEach { File(it).delete() }
    }
}

/** The last lists that loaded, to read without a connection. */
class Kept(context: Context) {
    private val folder = File(context.cacheDir, "lists")

    data class Copy<T>(val value: T, val at: Long)

    fun <T> save(name: String, type: KSerializer<T>, value: T) {
        try {
            File(folder, "$name.json").replaceWith(json.encodeToString(type, value))
        } catch (_: IOException) {
            // a full phone: only the offline copy is missing
        }
    }

    fun <T> load(name: String, type: KSerializer<T>): Copy<T>? {
        val file = File(folder, "$name.json")
        return try {
            if (file.exists()) Copy(json.decodeFromString(type, file.readText()), file.lastModified()) else null
        } catch (_: SerializationException) {
            null
        } catch (_: IOException) {
            null
        }
    }

    fun clear() {
        folder.deleteRecursively()
    }
}

/** Small choices that aren't secret. */
class Choices(context: Context) {
    private val saved = context.getSharedPreferences("choices", Context.MODE_PRIVATE)

    var look: String
        get() = saved.getString("look", "phone")!!
        set(value) = saved.edit().putString("look", value).apply()
    var sent: Boolean
        get() = saved.getBoolean("sent", true)
        set(value) = saved.edit().putBoolean("sent", value).apply()
    var failed: Boolean
        get() = saved.getBoolean("failed", true)
        set(value) = saved.edit().putBoolean("failed", value).apply()
    var other: Boolean
        get() = saved.getBoolean("other", true)
        set(value) = saved.edit().putBoolean("other", value).apply()

    /** Asked once by us, after the first scheduled post. */
    var asked: Boolean
        get() = saved.getBoolean("asked", false)
        set(value) = saved.edit().putBoolean("asked", value).apply()

    /** Signed out, but Google hasn't heard yet that this phone wants no more news. */
    var leaving: Boolean
        get() = saved.getBoolean("leaving", false)
        set(value) = saved.edit().putBoolean("leaving", value).apply()

    /** The draft a camera picture is for, and where it is written. */
    var camera: String?
        get() = saved.getString("camera", null)
        // written before the camera opens, not after
        set(value) { saved.edit().putString("camera", value).commit() }

    fun lastChannels(business: String): List<String> = saved.getString("channels $business", "")!!.split(' ').filter(String::isNotEmpty)
    fun usedChannels(business: String, ids: List<String>) = saved.edit().putString("channels $business", ids.joinToString(" ")).apply()
}
