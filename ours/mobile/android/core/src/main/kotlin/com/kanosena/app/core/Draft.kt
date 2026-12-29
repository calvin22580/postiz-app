package com.kanosena.app.core

import java.time.Instant
import java.util.UUID
import kotlin.math.roundToInt
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put

/**
 * What the owner is writing. It is written to the phone after every change,
 * so it survives a call, a crash and a lost connection.
 */
@Serializable
data class Draft(
    val id: String = UUID.randomUUID().toString(),
    /** The business it was started in: it is never saved into another one. */
    val business: String,
    /** Who is writing it: nobody else who signs in on this phone sees it. Null for those from before we wrote it down. */
    val person: String? = null,
    val text: String = "",
    val channels: List<String> = emptyList(),
    val media: List<DraftMedia> = emptyList(),
    /** Different words for one channel. */
    val textFor: Map<String, String> = emptyMap(),
    /** What the owner chose for each channel, on top of its usual settings. */
    val settings: Map<String, JsonObject> = emptyMap(),
    /** When it goes out, in milliseconds. Null until a time is known. */
    val at: Long? = null,
    /** True until the owner picks a time: "Next free time". */
    val nextFree: Boolean = true,
    /** The saved post this changes. Null for a new one. */
    val editing: Loaded? = null,
    /** Approve, Try again or Post now without a change: every part goes back as it came. */
    val asIs: Boolean = false,
    /** One for each channel, for as long as this may be the same save. */
    val saveIds: Map<String, String> = emptyMap(),
    /** A save that may or may not have worked. Only the same one is sent again. */
    val unsure: Attempt? = null,
) {
    val isEmpty get() = text.isBlank() && media.isEmpty() && textFor.values.all(String::isBlank) && editing == null
    fun textOn(channel: String) = textFor[channel] ?: text
    val time: Instant? get() = at?.let(Instant::ofEpochMilli)

    /** A save that may have worked, for a time that has gone by: sent again now, it could go out at once. */
    fun tooLate(now: Instant) = unsure != null && unsure.kind in setOf(SaveAs.SCHEDULE, SaveAs.UPDATE) && time?.isBefore(now) == true
}

@Serializable
data class DraftMedia(
    val key: String = UUID.randomUUID().toString(),
    /** The file on the phone. Without this and `uploaded` it is still being made ready. */
    val file: String? = null,
    val video: Boolean = false,
    /** What the server made of it. Sent back as it came. */
    val uploaded: JsonObject? = null,
    val alt: String? = null,
) {
    fun wire(): JsonObject? = uploaded?.let { sent ->
        if (alt == null) sent
        else JsonObject(if (alt.isBlank()) sent - "alt" else sent + ("alt" to JsonPrimitive(alt)))
    }
}

@Serializable
data class Loaded(
    val group: String,
    val channel: String,
    val state: PostState,
    val version: String?,
    val check: String?,
    val settings: JsonObject,
    val parts: List<LoadedPart>,
    val at: Long,
    val repeatsEvery: Int? = null,
    val tags: List<String> = emptyList(),
) {
    /** Written by an AI assistant and not yet approved. */
    val waiting get() = state == PostState.DRAFT && check != null

    /** The same post once the server has said yes to a save of it. */
    fun saved(sent: Attempt): Loaded {
        val post = (sent.body["posts"] as? JsonArray)?.firstOrNull() as? JsonObject ?: return this
        val settings = post["settings"] as? JsonObject ?: settings
        val automation = post.text(AUTOMATION).orEmpty()
        return copy(
            channel = sent.channels.first(),
            state = when (sent.kind) {
                SaveAs.DRAFT -> PostState.DRAFT
                SaveAs.UPDATE -> state
                SaveAs.SCHEDULE, SaveAs.NOW -> PostState.QUEUE
            },
            settings = if (automation.isEmpty()) settings else JsonObject(settings + (AUTOMATION to JsonPrimitive(automation))),
            parts = (post["value"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.map { part ->
                LoadedPart(part.text("id").orEmpty(), part.text("content").orEmpty(), part.text("delay")?.toIntOrNull() ?: 0, part["image"] as? JsonArray ?: JsonArray(emptyList()))
            },
            at = sent.body.text("date")?.let { instant(it).toEpochMilli() } ?: at,
        )
    }

    /** Nobody changed anything the owner can see or set. A save gives the post another group, version and check. */
    fun reads(other: Loaded) = plain() == other.plain()

    // the server adds these two to a picture when it is read
    private fun plain() = copy(
        group = "", version = null, check = null, repeatsEvery = repeatsEvery ?: 0, tags = tags.sorted(),
        parts = parts.map { part -> part.copy(image = JsonArray(part.image.map { if (it is JsonObject) JsonObject(it - "url" - "type") else it })) },
    )
}

@Serializable
data class LoadedPart(val id: String, val content: String, val delay: Int, val image: JsonArray)

@Serializable
enum class SaveAs(val wire: String) { SCHEDULE("schedule"), DRAFT("draft"), NOW("now"), UPDATE("update") }

/** Exactly what was sent, so that trying again sends exactly that. */
@Serializable
data class Attempt(
    val kind: SaveAs,
    val channels: List<String>,
    val body: JsonObject,
    /** Channels of the same post that an earlier press had saved already. */
    val saved: List<String> = emptyList(),
)

/**
 * Opens a saved post in the editor. Null when this app can't change it
 * without losing something, so it is opened on the website.
 */
fun draftOf(post: PostGroup, business: String): Draft? {
    // a thread has more parts than the phone's one box
    if (post.posts.size != 1 || plainFrom(post.first.content) == null) return null
    return sameAgain(post, business)?.copy(asIs = false)
}

/** A saved post exactly as it is, to approve it, try it again or post it now. */
fun sameAgain(post: PostGroup, business: String): Draft? {
    val first = post.posts.firstOrNull() ?: return null
    if (first.state == PostState.PUBLISHED) return null
    return Draft(
        business = business,
        text = readable(first.content),
        asIs = true,
        channels = listOf(post.integration),
        media = first.image.map { item ->
            val fields = item as? JsonObject ?: return null
            DraftMedia(video = isVideo(fields.text("path") ?: return null), uploaded = fields)
        },
        at = first.at.toEpochMilli(),
        nextFree = false,
        editing = post.loaded(),
    )
}

/** Everything there is to know about a post with at least one part. */
fun PostGroup.loaded() = Loaded(
    group = group,
    channel = integration,
    state = first.state,
    version = version,
    check = calendarCheck,
    settings = settings,
    parts = posts.map { LoadedPart(it.id, it.content, it.delay ?: 0, it.image) },
    at = first.at.toEpochMilli(),
    repeatsEvery = first.intervalInDays,
    tags = first.tags.mapNotNull { it.tag?.name },
)

/** Something to put right before it can be saved. */
sealed interface Missing {
    data object Channel : Missing
    data object Words : Missing
    data object Upload : Missing
    data object Time : Missing
    data object Past : Missing
    data class Picture(val channel: String) : Missing
    data class TooMany(val channel: String, val most: Int) : Missing
    data class VideoAlone(val channel: String) : Missing
    data class NoVideo(val channel: String) : Missing
    data class OneVideo(val channel: String) : Missing
    data class Field(val channel: String, val label: String) : Missing
    data class Website(val channel: String) : Missing
}

/** The checks the phone can make by itself. The server makes the rest. */
fun Draft.missing(kind: SaveAs, channels: List<Channel>, phone: PhoneInfo, now: Instant = Instant.now()): List<Missing> = buildList {
    val chosen = this@missing.channels
    if (chosen.isEmpty()) add(Missing.Channel)
    if (media.any { it.uploaded == null }) add(Missing.Upload)
    if (media.isEmpty() && (chosen.map(::textOn).ifEmpty { listOf(text) }).any(String::isBlank)) add(Missing.Words)
    val at = time
    if (kind != SaveAs.NOW && at == null) add(Missing.Time)
    // the server would send a post that is already scheduled at once
    if (kind in setOf(SaveAs.SCHEDULE, SaveAs.UPDATE) && at?.isBefore(now) == true) add(Missing.Past)
    val videos = media.count { it.video }
    for (id in chosen) {
        val about = channels.firstOrNull { it.id == id }?.let { phone.about(it.identifier) }
        if (about == null) {
            // a post written on the website can still be changed here
            if (editing == null) add(Missing.Website(id))
            continue
        }
        // a draft may be unfinished, as on the website
        if (kind == SaveAs.DRAFT) continue
        if (about.needsMedia && media.isEmpty()) add(Missing.Picture(id))
        if (media.size > about.maxMedia) add(Missing.TooMany(id, about.maxMedia))
        when (about.video) {
            VideoRule.mixed -> Unit
            VideoRule.alone -> if (videos > 0 && media.size > 1) add(Missing.VideoAlone(id))
            VideoRule.none -> if (videos > 0) add(Missing.NoVideo(id))
            VideoRule.only -> if (videos != 1 || media.size != 1) add(Missing.OneVideo(id))
        }
        val settings = settingsOn(id, about)
        for (field in about.fields) {
            if (field.required && settings.text(field.setting).isNullOrBlank()) add(Missing.Field(id, field.label))
        }
    }
}

/** A channel's settings as they'd be saved: usual ones, then loaded ones, then the owner's. */
fun Draft.settingsOn(channel: String, about: PhoneChannel?): JsonObject =
    JsonObject((if (editing == null) about?.settings.orEmpty() else editing.settings) + settings[channel].orEmpty())

/** How much more can be written for one channel, counted as the server does. */
data class Room(val left: Int, val channel: String, val over: Boolean)

/** The channel with the least room, once it matters. */
fun roomLeft(draft: Draft, checks: List<PostCheck>?): Room? {
    val all = checks.orEmpty().filter { it.id in draft.channels }.mapNotNull { check ->
        val most = check.maximumCharacters ?: return@mapNotNull null
        val left = most - draft.textOn(check.id).length
        Room(left, check.id, left < 0 || check.tooLong) to (left < most * 3 / 10)
    }
    val (room, near) = all.firstOrNull { it.first.over } ?: all.minByOrNull { it.first.left } ?: return null
    return room.takeIf { it.over || near }
}

/** What the main button does. An update keeps the time, so a new time is a new schedule. */
fun Draft.mainAction(): SaveAs =
    if (editing?.state == PostState.QUEUE && editing.at == at) SaveAs.UPDATE else SaveAs.SCHEDULE

/** The body for POST /posts, or for the check before it. */
fun Draft.body(kind: SaveAs, channels: List<Channel>, phone: PhoneInfo, now: Instant = Instant.now()): JsonObject {
    val posts = this.channels.map { id ->
        val channel = channels.firstOrNull { it.id == id }
        val settings = settingsOn(id, channel?.let { phone.about(it.identifier) })
        buildJsonObject {
            put("integration", buildJsonObject { put("id", id) })
            put("group", editing?.group ?: "")
            // the server gives the comment automation with the settings, and takes it beside them
            put("automationId", settings.text(AUTOMATION) ?: "")
            put("settings", JsonObject(mapOf<String, JsonElement>("__type" to JsonPrimitive(channel?.identifier ?: "")) +
                (settings - AUTOMATION)))
            put("value", if (asIs) sameParts() else buildJsonArray { add(value(id)) })
            saveIds[id]?.let { put("calendarSaveId", it) }
            editing?.version?.let { put("calendarVersion", it) }
            editing?.check?.let { put("calendarCheck", it) }
        }
    }
    return buildJsonObject {
        put("type", kind.wire)
        put("shortLink", false)
        put("tags", buildJsonArray {
            for (tag in editing?.tags.orEmpty()) add(buildJsonObject { put("value", tag); put("label", tag) })
        })
        put("date", wireTime(if (kind == SaveAs.NOW) now else time ?: now))
        editing?.repeatsEvery?.let { put("inter", it) }
        put("posts", JsonArray(posts))
    }
}

private const val AUTOMATION = "automationId"

private fun Draft.sameParts() = buildJsonArray {
    for (part in editing?.parts.orEmpty()) add(buildJsonObject {
        put("id", part.id)
        put("content", part.content)
        put("delay", part.delay)
        put("image", part.image)
    })
}

private fun Draft.value(channel: String) = buildJsonObject {
    val part = editing?.parts?.first()
    part?.let { put("id", it.id) }
    val words = textOn(channel)
    // unchanged words go back exactly as they came
    put("content", part?.content?.takeIf { plainFrom(it) == words } ?: htmlFrom(words))
    put("delay", part?.delay ?: 0)
    put("image", JsonArray(media.mapNotNull(DraftMedia::wire)))
}

fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.contentOrNull

/**
 * The size a photo is sent in, as on the website: some channels refuse more
 * than 4 MB, or more than 1080 across. Never larger than it was.
 */
fun photoSize(width: Int, height: Int): Pair<Int, Int> {
    val scale = minOf(1.0, 1080.0 / width, 1920.0 / height)
    return (width * scale).roundToInt().coerceAtLeast(1) to (height * scale).roundToInt().coerceAtLeast(1)
}
