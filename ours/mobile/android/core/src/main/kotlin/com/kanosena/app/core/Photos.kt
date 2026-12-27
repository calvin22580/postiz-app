package com.kanosena.app.core

import java.io.File
import java.io.IOException
import java.time.Instant
import java.util.UUID
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// Photos into posts, as the server tells it (ours/docs/photo-posts.md)

/** What has been chosen until now, and the last batches. */
@Serializable
data class PhotoSetup(
    val organizationId: String? = null,
    val on: Boolean = false,
    /** Written without looking at the photos: a server without AI. */
    val demo: Boolean = false,
    val most: Int = 10,
    val noteMax: Int = 500,
    /** Asked when we aren't sure yet what the business does. */
    val about: PhotoAbout? = null,
    val channels: List<PhotoPlace> = emptyList(),
    val everyDays: Int = 1,
    val askPeople: Boolean = true,
    /** The newest first. */
    val batches: List<PhotoRow> = emptyList(),
)

@Serializable
data class PhotoAbout(val question: String, val max: Int = 200)

@Serializable
data class PhotoPlace(
    val id: String,
    val name: String = "",
    val identifier: String = "",
    val picture: String? = null,
    val chosen: Boolean = false,
    /** Why it can't be used for this. */
    val why: String? = null,
)

/** Words of its own, not those of the calendar. One we don't know is never taken for sent. */
@Serializable
enum class BatchState {
    @SerialName("writing") WRITING, @SerialName("done") DONE, @SerialName("failed") FAILED, @SerialName("undone") UNDONE, UNKNOWN
}

@Serializable
data class PhotoRow(
    val id: String,
    val state: BatchState = BatchState.UNKNOWN,
    val startedAt: String? = null,
    val finishedAt: String? = null,
    val photos: Int = 0,
    val posts: Int = 0,
    val needsYou: Int = 0,
    /** The batch this one answers a question of. */
    val replaces: String? = null,
)

/** One batch of photos and the posts that were made of it. */
@Serializable
data class PhotoAnswer(
    val id: String,
    /** The business it was made for. */
    val organizationId: String? = null,
    val state: BatchState = BatchState.UNKNOWN,
    val reason: String? = null,
    val demo: Boolean = false,
    val photos: Int = 0,
    val first: String? = null,
    val posts: List<PhotoPost> = emptyList(),
    /** The batches made of the owner's answers to this one's questions. */
    val again: List<String> = emptyList(),
    /** The one this is such an answer to. */
    val replaces: String? = null,
    /** How many had gone out before it was undone, those of the answers with them. */
    val gone: Int? = null,
    /** How many wouldn't come off the calendar. */
    val still: Int? = null,
)

@Serializable
data class PhotoPost(val key: String, val photos: List<Media> = emptyList(), val channels: List<PhotoChannel> = emptyList(), val held: PhotoHeld? = null) {
    /** The calendar refused it for a channel. One that failed later is in the calendar, and is tried again there. */
    val isRefused get() = held == null && channels.any { it.isRefused }

    /** All its words, with the channels that say the same together. */
    val wordings get() = channels.filter { !it.text.isNullOrBlank() }.groupBy({ it.text.orEmpty() }, { it }).map { (words, channels) -> channels to words }

    val fate get() = channels.map { it.state }.let { states ->
        when {
            PlacedState.SCHEDULED in states -> Fate.SCHEDULED
            isRefused -> Fate.REFUSED
            PlacedState.FAILED in states -> Fate.FAILED
            PlacedState.SENT in states -> Fate.SENT
            PlacedState.DRAFT in states -> Fate.DRAFT
            else -> Fate.OTHER
        }
    }
}

/**
 * What became of a post. One that is still to go out somewhere is scheduled,
 * and one that failed somewhere needs a look.
 */
enum class Fate { SCHEDULED, SENT, FAILED, REFUSED, DRAFT, OTHER }

@Serializable
data class PhotoHeld(
    val reason: String? = null,
    /** It needs a few words from the owner before it can be written. */
    val question: Boolean = false,
)

@Serializable
enum class PlacedState {
    @SerialName("scheduled") SCHEDULED, @SerialName("sent") SENT, @SerialName("failed") FAILED, @SerialName("removed") REMOVED,
    @SerialName("draft") DRAFT, @SerialName("waiting") WAITING, UNKNOWN
}

@Serializable
data class PhotoChannel(
    val id: String,
    val name: String = "",
    val identifier: String = "",
    val picture: String? = null,
    val postId: String? = null,
    val group: String? = null,
    val date: String? = null,
    val state: PlacedState = PlacedState.UNKNOWN,
    val text: String? = null,
    /** Why the calendar refused it. */
    val problem: String? = null,
) {
    val isRefused get() = state == PlacedState.FAILED && postId == null
}

/** A batch with the ones made of the owner's answers to its questions: for them it is one result. The first one leads. */
data class PhotoResult(val answers: List<PhotoAnswer>) {
    /** One post, and the batch it is asked about under. */
    data class Piece(val batch: String, val post: PhotoPost) {
        val id get() = "$batch ${post.key}"
    }

    val first get() = answers.first()
    val id get() = first.id
    val state get() = first.state
    private val pieces = answers.filter { it.state == BatchState.DONE }.flatMap { answer -> answer.posts.map { Piece(answer.id, it) } }

    /** Waiting for the owner. */
    val needsYou = pieces.filter { it.post.held != null }

    /** On their way, or out already. */
    val planned = pieces.filter { piece -> piece.post.held == null && piece.post.channels.any { it.state != PlacedState.REMOVED } }

    fun count(fate: Fate) = planned.count { it.post.fate == fate }

    /** Answers of the owner that are being written. */
    val writing = answers.drop(1).count { it.state == BatchState.WRITING }
    val failures = answers.drop(1).filter { it.state == BatchState.FAILED }
    val goneOut = pieces.count { piece -> piece.post.channels.any { it.state == PlacedState.SENT } }
    val canUndo = state == BatchState.DONE && (writing > 0 || pieces.any { piece -> piece.post.channels.any { it.state == PlacedState.SCHEDULED } })

    /** Undone, and yet these are still to go out. */
    val still = if (state == BatchState.UNDONE) first.still ?: 0 else 0
    val firstAt: Instant? = answers.mapNotNull { it.first }.map(::instant).minOrNull()
}

// On the phone

/** Who is signed in, and for which business. The session itself is only in the Keystore. */
@Serializable
data class Owner(
    val person: String,
    val business: Business,
    /** This person has more than one business, so it matters which one this is. */
    val several: Boolean = false,
)

/** Photos on their way to becoming posts. It is on the phone before anything is sent, and stays until the server has answered. */
@Serializable
data class PhotoBatch(
    val person: String,
    /** Empty when it was for a business that isn't theirs any more: the next one they open can have the photos. */
    val business: String,
    val id: String = UUID.randomUUID().toString(),
    val photos: List<Photo> = emptyList(),
    val note: String = "",
    val about: String? = null,
    val channels: List<String>? = null,
    val everyDays: Int? = null,
    val askPeople: Boolean? = null,
    val replaces: Place? = null,
    /** Where the batch it answers a question of went. */
    val usual: List<String>? = null,
    /** What the owner was asked, when this is for a post that was held back. */
    val question: String? = null,
    val press: Press? = null,
    /** Why the server said no to it, until it is pressed again. */
    val refusal: String? = null,
    /** The server has it. What is left here is only for trying again. */
    val landed: Boolean = false,
    val made: Long = System.currentTimeMillis(),
) {
    @Serializable
    data class Photo(
        val id: String = UUID.randomUUID().toString(),
        /** As the phone gave it, until it is made ready. */
        val source: String? = null,
        val file: String? = null,
        val uploaded: Media? = null,
    ) {
        val isReady get() = file != null || uploaded != null
    }

    /** The post of an earlier batch that this one is written for again. */
    @Serializable
    data class Place(val batch: String, val post: String)

    /**
     * The owner's yes: everything that was on the screen when they pressed the
     * button, and the name the server knows it by. Never changed after.
     */
    @Serializable
    data class Press(
        val id: String,
        val at: Long,
        val zone: String,
        val about: String? = null,
        // those of the first batch when it is an answer and they are left out
        val channels: List<String>? = null,
        val everyDays: Int? = null,
        val askPeople: Boolean? = null,
        /** It may have arrived: ask before sending it again. */
        val tried: Boolean = false,
    )

    /** The owner chose something else than the usual, or than the first batch's. */
    val isChanged get() = channels != null || everyDays != null || askPeople != null
    val isTyped get() = note.isNotBlank() || !about.isNullOrBlank()
    val isReady get() = photos.isNotEmpty() && photos.all { it.isReady }
    val readied get() = photos.count { it.isReady }
    val sent get() = photos.count { it.uploaded != null }

    /** Exactly what was fixed when the owner pressed the button: the same id must always say the same. */
    fun body(): JsonObject {
        val press = checkNotNull(press)
        return buildJsonObject {
            put("id", press.id)
            put("media", JsonArray(photos.mapNotNull { it.uploaded }.map { buildJsonObject { put("id", it.id); put("path", it.path) } }))
            if (note.isNotBlank()) put("note", note)
            press.about?.let { put("about", it) }
            put("timezone", press.zone)
            press.channels?.let { ids -> put("channels", JsonArray(ids.map(::JsonPrimitive))) }
            press.everyDays?.let { put("everyDays", it) }
            press.askPeople?.let { put("askPeople", it) }
            replaces?.let { put("replaces", buildJsonObject { put("batch", it.batch); put("post", it.post) }) }
        }
    }
}

/** The batches on this phone, a folder each, and which finished ones were looked at. */
class PhotoStore(private val root: File) {
    private fun folder(id: String) = File(root, id)
    fun file(name: String, id: String) = File(folder(id), name)
    fun isFull() = root.apply { mkdirs() }.usableSpace < 20_000_000

    /** Written whole or not at all. Throws when there is no room for it. */
    private fun <T> write(file: File, type: KSerializer<T>, value: T) {
        file.parentFile?.mkdirs()
        val next = File(file.parentFile, "${file.name}.next")
        next.writeText(json.encodeToString(type, value))
        if (!next.renameTo(file)) throw IOException("Couldn't replace ${file.name}")
    }

    private fun <T> read(file: File, type: KSerializer<T>): T? = try {
        if (file.exists()) json.decodeFromString(type, file.readText()) else null
    } catch (_: SerializationException) {
        null
    } catch (_: IOException) {
        null
    }

    fun keep(batch: PhotoBatch) = write(file(BATCH, batch.id), PhotoBatch.serializer(), batch)
    fun drop(name: String, id: String) { file(name, id).delete() }
    fun remove(id: String) { folder(id).deleteRecursively() }

    /** The oldest first, so that they are sent in the order they were made. */
    fun all(person: String): List<PhotoBatch> = root.listFiles { file -> file.isDirectory }.orEmpty()
        .mapNotNull { read(File(it, BATCH), PhotoBatch.serializer()) }
        .filter { it.person == person }.sortedBy { it.made }

    var owner: Owner?
        get() = read(File(root, OWNER), Owner.serializer())
        set(value) = quietly { if (value == null) File(root, OWNER).delete() else write(File(root, OWNER), Owner.serializer(), value) }

    /** What can be chosen, for when there is no connection. */
    fun setup(owner: Owner) = read(setupFile(owner), PhotoSetup.serializer())
    fun keep(setup: PhotoSetup, owner: Owner) = quietly { write(setupFile(owner), PhotoSetup.serializer(), setup) }
    private fun setupFile(owner: Owner) = File(root, "setup-${owner.person}-${owner.business.id}.json")

    /** Nothing of the account stays, except the photos that aren't finished. */
    fun forgetAccount() {
        owner = null
        root.listFiles { file -> file.name.startsWith("setup-") }.orEmpty().forEach(File::delete)
    }

    @Serializable
    private data class Looked(val since: Long, val ids: List<String> = emptyList())

    private fun lookedFile(owner: Owner) = File(root, "looked-${owner.person}-${owner.business.id}.json")
    private fun looked(owner: Owner): Looked = read(lookedFile(owner), Looked.serializer())
        // what finished before this phone knew about any of it is old news
        ?: Looked(System.currentTimeMillis()).also { quietly { write(lookedFile(owner), Looked.serializer(), it) } }

    fun isNews(row: PhotoRow, owner: Owner): Boolean {
        val looked = looked(owner)
        return row.finishedAt != null && instant(row.finishedAt).toEpochMilli() > looked.since && row.id !in looked.ids
    }

    fun wasLooked(id: String, owner: Owner) = id in looked(owner).ids
    fun look(id: String, owner: Owner) {
        val looked = looked(owner)
        if (id !in looked.ids) quietly { write(lookedFile(owner), Looked.serializer(), looked.copy(ids = looked.ids.takeLast(49) + id)) }
    }

    // a full phone: only what can be asked again is missing
    private fun quietly(work: () -> Unit) = try { work() } catch (_: IOException) { }

    private companion object {
        const val BATCH = "batch.json"
        const val OWNER = "owner.json"
    }
}

/** What the screens show of all this. */
data class PhotoState(
    val owner: Owner? = null,
    val setup: PhotoSetup? = null,
    /** Why there are no choices to show yet. */
    val setupProblem: Problem? = null,
    val batches: List<PhotoBatch> = emptyList(),
    /** What the server said last, for the business that is open. */
    val answers: Map<String, PhotoAnswer> = emptyMap(),
    /** Finished, and not looked at yet. */
    val news: List<String> = emptyList(),
    val troubles: Map<String, Problem> = emptyMap(),
    /** Photos that couldn't be opened, by batch. */
    val leftOut: Map<String, Int> = emptyMap(),
    /** The photo of a batch that is taking long to reach this phone. */
    val slow: Map<String, String> = emptyMap(),
    /** Found half sent when the app was opened. */
    val resumed: Set<String> = emptySet(),
    /** Where a batch of this phone has led: the result it is shown in. */
    val led: Map<String, String> = emptyMap(),
    /** What the server said when something about a result didn't work. */
    val remarks: Map<String, String> = emptyMap(),
    /** Something about photos that aren't there any more, for Home to say once. */
    val notice: String? = null,
) {
    fun batch(id: String) = batches.firstOrNull { it.id == id }
    fun batchOf(answer: String) = batches.firstOrNull { it.landed && it.press?.id == answer }

    /** On the phone and not with the server yet, for the business that is open. */
    val unsent get() = batches.filter { !it.landed && it.business == owner?.business?.id }
    val writing get() = answers.values.filter { it.state == BatchState.WRITING }.sortedBy { it.id }

    /** Undone, but the calendar wouldn't let go of all of it. */
    val stuck get() = answers.keys.sorted().mapNotNull(::result).filter { it.still > 0 }

    /** Anything the owner said yes to that isn't with the server. */
    val isUnfinished get() = batches.any { it.press != null && !it.landed }

    /** And trying again can help. Not after they were signed out: then nothing is sent for them until they are back. */
    val canGoOn get() = batches.filter { it.press != null && !it.landed }.let { left -> left.isNotEmpty() && left.none { troubles[it.id] is Problem.SignedOut } }

    /** The first batch of the ones that belong together. */
    fun root(id: String): String {
        var top = id
        val seen = mutableSetOf(id)
        while (true) {
            val above = answers[top]?.replaces ?: setup?.batches?.firstOrNull { it.id == top }?.replaces
            if (above == null || !seen.add(above)) return top
            top = above
        }
    }

    /** The batch with those that belong to it, as far as they are known. */
    fun result(id: String): PhotoResult? {
        val all = mutableListOf(answers[id] ?: return null)
        var next = 0
        while (next < all.size) {
            all[next].again.forEach { again -> if (all.none { it.id == again }) answers[again]?.let(all::add) }
            next++
        }
        return PhotoResult(all)
    }

    /** The last ones, with those that belong together as one. */
    val past: List<PhotoRow> get() {
        val rows = setup?.batches.orEmpty()
        // the first of them may be too long ago to be among these
        val together = rows.groupBy { row -> root(row.id).takeIf { top -> rows.any { it.id == top } } ?: row.id }
        return rows.mapNotNull { row -> together[row.id]?.let { all -> row.copy(posts = all.sumOf { it.posts }, needsYou = all.sumOf { it.needsYou }) } }
    }

    // What will be sent: the owner's own choice, or the usual one

    fun channels(batch: PhotoBatch): List<String> {
        val usable = setup?.channels.orEmpty().filter { it.why == null }
        val chosen = batch.channels ?: batch.usual
        return usable.filter { if (chosen == null) it.chosen else it.id in chosen }.map { it.id }
    }
    fun everyDays(batch: PhotoBatch) = batch.everyDays ?: setup?.everyDays ?: 1
    fun askPeople(batch: PhotoBatch) = batch.askPeople ?: setup?.askPeople ?: true

    /** Null when the business is known already. */
    fun about(batch: PhotoBatch) = if (setup?.about == null) null else batch.about.orEmpty()

    enum class Missing { SETUP, PHOTOS, ABOUT, CHANNELS, WORDS }

    fun missing(batch: PhotoBatch): Missing? = when {
        // what can be chosen is only known for the business that is open
        setup == null || batch.business != owner?.business?.id -> Missing.SETUP
        !batch.isReady -> Missing.PHOTOS
        about(batch)?.let { it.trim().length < 3 } == true -> Missing.ABOUT
        channels(batch).isEmpty() && (batch.replaces == null || batch.isChanged) -> Missing.CHANNELS
        batch.question != null && batch.note.isBlank() -> Missing.WORDS
        else -> null
    }
}
