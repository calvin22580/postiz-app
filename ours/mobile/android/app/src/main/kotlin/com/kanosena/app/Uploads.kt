package com.kanosena.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.Metadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.container.Mp4OrientationData
import androidx.media3.container.Mp4TimestampData
import androidx.media3.transformer.Composition
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.InAppMp4Muxer
import androidx.media3.transformer.Transformer
import com.kanosena.app.core.Api
import com.kanosena.app.core.DraftMedia
import com.kanosena.app.core.photoSize
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject

/** The file isn't a photo or a video this phone can read. */
class Unreadable : IOException()

/**
 * Makes a copy of a chosen photo or video that every channel takes: a JPEG or
 * an H.264 MP4, without the place where it was taken. The copy is ours, so it
 * is still there after a restart.
 */
class Uploads(private val context: Context) {
    private val folder = File(context.filesDir, "media")

    /** Where the camera app writes a new photo or video. */
    fun forCamera(video: Boolean): File =
        File(context.filesDir, "camera").apply { mkdirs() }.resolve("${UUID.randomUUID()}.${if (video) "mp4" else "jpg"}")

    fun isVideo(from: Uri) = context.contentResolver.getType(from)?.startsWith("video/") ?: from.path.orEmpty().endsWith(".mp4")

    suspend fun prepare(from: Uri, video: Boolean): File {
        folder.mkdirs()
        val file = File(folder, "${UUID.randomUUID()}.${if (video) "mp4" else "jpg"}")
        try {
            if (video) movie(from, file) else withContext(Dispatchers.IO) { photo(from, file) }
        } catch (problem: Exception) {
            file.delete()
            throw problem
        }
        return file
    }

    /** One of several photos that go together. */
    suspend fun redraw(from: File, to: File) = withContext(Dispatchers.IO) {
        try {
            photo(Uri.fromFile(from), to)
        } catch (_: OutOfMemoryError) {
            throw Unreadable()
        }
    }

    /** A chosen photo may still have to come from the owner's cloud. */
    suspend fun fetch(from: Uri, to: File) {
        try {
            runInterruptible(Dispatchers.IO) {
                val coming = context.contentResolver.openInputStream(from) ?: throw Unreadable()
                coming.use { photo -> to.outputStream().use(photo::copyTo) }
            }
        } catch (it: CancellationException) {
            throw it
        } catch (it: IOException) {
            throw it
        } catch (_: Exception) {
            // whoever shared it has taken it back, or made a mistake of its own
            throw Unreadable()
        }
    }

    suspend fun send(api: Api, item: DraftMedia, progress: (Float) -> Unit): JsonObject {
        val file = File(checkNotNull(item.file))
        if (!file.exists()) throw Unreadable()
        return api.upload(file.name, if (item.video) "video/mp4" else "image/jpeg", file.length(), progress) { file.inputStream() }
    }

    /** Copies nobody is writing about any more. */
    fun tidy(used: Set<String>) {
        folder.listFiles().orEmpty().filter { it.path !in used }.forEach(File::delete)
        File(context.filesDir, "camera").listFiles().orEmpty().filter { it.path !in used }.forEach(File::delete)
    }

    // Drawing it again leaves out everything but the picture, and turns it upright
    private fun photo(from: Uri, to: File) {
        val picture = try {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, from)) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                // this is the size once it is upright
                val (width, height) = photoSize(info.size.width, info.size.height)
                if (width != info.size.width || height != info.size.height) decoder.setTargetSize(width, height)
            }
        } catch (_: Exception) {
            throw Unreadable()
        }
        // a see-through picture would turn black
        val flat = if (!picture.hasAlpha()) picture else Bitmap.createBitmap(picture.width, picture.height, Bitmap.Config.ARGB_8888).also {
            android.graphics.Canvas(it).apply { drawColor(android.graphics.Color.WHITE); drawBitmap(picture, 0f, 0f, null) }
        }
        to.outputStream().use { if (!flat.compress(Bitmap.CompressFormat.JPEG, 90, it)) throw Unreadable() }
    }

    @OptIn(UnstableApi::class)
    private suspend fun movie(from: Uri, to: File) = withContext(Dispatchers.Main) {
        suspendCancellableCoroutine<Unit> { waiting ->
            val transformer = Transformer.Builder(context)
                .setVideoMimeType(MimeTypes.VIDEO_H264)
                .setAudioMimeType(MimeTypes.AUDIO_AAC)
                .setMuxerFactory(InAppMp4Muxer.Factory { entries: MutableSet<Metadata.Entry> -> entries.retainAll { it is Mp4OrientationData || it is Mp4TimestampData } })
                .addListener(object : Transformer.Listener {
                    override fun onCompleted(composition: Composition, exportResult: ExportResult) = waiting.resume(Unit)
                    override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) =
                        waiting.resumeWithException(Unreadable())
                })
                .build()
            transformer.start(MediaItem.fromUri(from), to.path)
            waiting.invokeOnCancellation { transformer.cancel() }
        }
    }
}
