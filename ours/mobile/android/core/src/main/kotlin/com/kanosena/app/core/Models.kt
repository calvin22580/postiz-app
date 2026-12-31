package com.kanosena.app.core

import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlin.math.roundToInt
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

// The server's answers, as far as the app uses them. Unknown parts are left
// out, so a newer server never breaks an older app.
val json = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = false
    encodeDefaults = true
}

@Serializable
data class User(
    val id: String, val email: String = "", val name: String? = null, val orgId: String? = null,
    /** What they chose in Settings on the website, if anything. */
    val timezoneName: String? = null,
)

@Serializable
data class Business(val id: String, val name: String)

@Serializable
data class Channels(val integrations: List<Channel> = emptyList())

@Serializable
data class Channel(
    val id: String,
    val name: String = "",
    val identifier: String = "",
    val picture: String? = null,
    val display: String? = null,
    val type: String = "social",
    val disabled: Boolean = false,
    val refreshNeeded: Boolean = false,
    val inBetweenSteps: Boolean = false,
    val analyticsDays: List<Int> = emptyList(),
) {
    /** It was connected once and has to be connected again on the website. */
    val needsConnecting get() = refreshNeeded || inBetweenSteps
    val works get() = !disabled && !needsConnecting
}

@Serializable
enum class PostState { QUEUE, PUBLISHED, ERROR, DRAFT }

/** One line of the calendar or a list. The server shortens these keys. */
@Serializable
data class PostRow(
    @SerialName("i") val id: String,
    @SerialName("c") val content: String = "",
    @SerialName("d") val date: String,
    @SerialName("s") val state: PostState,
    @SerialName("g") val group: String,
    @SerialName("u") val link: String? = null,
    @SerialName("iv") val repeatsEvery: Int? = null,
    @SerialName("ad") val firstDate: String? = null,
    @SerialName("cm") val madeBy: String? = null,
    @SerialName("n") val channel: RowChannel,
    val error: String? = null,
    /** All of it as the owner last had it in front of them. None for a line from the server, which has only the first words. */
    @Transient val whole: Loaded? = null,
) {
    val at: Instant get() = instant(date)

    /** A repeating post has the same id on each of its dates. */
    val key get() = "$id $date"
    val repeats get() = (repeatsEvery ?: 0) > 0

    /** A repeating post that went out before is still to go out on its later dates. */
    fun stateAt(now: Instant) = if (state == PostState.PUBLISHED && repeats && at > now) PostState.QUEUE else state

    /** What an AI assistant wrote is changed in full view, also once it is approved: the server never just moves it. */
    val movable get() = madeBy != "MCP" && state != PostState.PUBLISHED && !repeats
}

@Serializable
data class RowChannel(
    @SerialName("i") val id: String,
    @SerialName("pi") val identifier: String = "",
    @SerialName("n") val name: String = "",
    @SerialName("p") val picture: String? = null,
)

@Serializable
data class Calendar(@SerialName("p") val posts: List<PostRow> = emptyList())

@Serializable
data class PostPage(
    @SerialName("p") val posts: List<PostRow> = emptyList(),
    @SerialName("t") val total: Int = 0,
    @SerialName("pg") val page: Int = 0,
    @SerialName("hm") val more: Boolean = false,
)

/** One channel's post, with every part of it (a thread has several). */
@Serializable
data class PostGroup(
    val group: String,
    val posts: List<PostPart> = emptyList(),
    val integration: String = "",
    val settings: JsonObject = JsonObject(emptyMap()),
    val calendarCheck: String? = null,
    val siblings: List<PostGroup> = emptyList(),
) {
    val first get() = posts.first()

    /** The newest change, which a save sends back so nobody's edit is lost. */
    val version: String? get() = posts.mapNotNull { it.updatedAt }.maxByOrNull(::instant)
}

@Serializable
data class PostPart(
    val id: String,
    val state: PostState,
    val publishDate: String,
    val content: String = "",
    val delay: Int? = null,
    // sent back exactly as they came
    val image: JsonArray = JsonArray(emptyList()),
    val updatedAt: String? = null,
    val creationMethod: String? = null,
    val releaseURL: String? = null,
    val intervalInDays: Int? = null,
    val integration: PartChannel? = null,
    val tags: List<PostTag> = emptyList(),
) {
    val at: Instant get() = instant(publishDate)
    val media: List<Media> get() = image.mapNotNull { runCatching { json.decodeFromJsonElement(Media.serializer(), it) }.getOrNull() }
}

@Serializable
data class PostTag(val tag: TagName? = null)

@Serializable
data class TagName(val name: String)

@Serializable
data class PartChannel(
    val id: String,
    val name: String = "",
    val picture: String? = null,
    val providerIdentifier: String = "",
)

@Serializable
data class Media(
    val id: String,
    val path: String,
    val alt: String? = null,
    val thumbnail: String? = null,
    val originalName: String? = null,
) {
    val isVideo get() = isVideo(path)
}

fun isVideo(path: String) = path.substringBefore('?').endsWith(".mp4", ignoreCase = true)

@Serializable
data class MediaPage(val pages: Int = 0, val results: List<Media> = emptyList())

@Serializable
data class Unread(val total: Int = 0)

@Serializable
data class Notices(val lastReadNotifications: String? = null, val notifications: List<Notice> = emptyList())

@Serializable
data class Notice(val createdAt: String, val content: String) {
    val at: Instant get() = instant(createdAt)

    /** The photos that this is about, which the app can show itself. */
    val photos get() = Regex("""/photo-posts\?batch=([A-Za-z0-9-]+)""").find(content)?.groupValues?.get(1)

    /** Where a post that went out is, unless it only went to a test channel. */
    fun post(test: Collection<String>) = Regex("""^Your post has been published on .* at (https?://[^\s<"]+)""").find(content)?.groupValues?.get(1)?.takeUnless { isTest(test) }
    fun isTest(test: Collection<String>) = Regex("""^Your post has been published on (\S+)""").find(content)?.let { it.groupValues[1].lowercase() in test } == true

    /** Channels are connected on the website. Its page about plans is never led to. */
    val connects get() = Regex("""needs connecting again\..*/launches\s*$""").containsMatchIn(content)

    companion object {
        /** The photos in the `page` a notification came with. No other page is opened, and never the website. */
        fun photosOf(page: String?) = page?.let { Regex("""/photo-posts\?batch=([A-Za-z0-9-]+)""").matchEntire(it) }?.groupValues?.get(1)
    }
}

/** Drafts an AI assistant left for the owner. */
@Serializable
data class Waiting(val waiting: List<WaitingPost> = emptyList(), val waitingTotal: Int = 0) {
    /** The server sends only the first ones. */
    val total get() = maxOf(waitingTotal, waiting.size)
}

/** The owner looks at this person's posts first, and which ones wait for that. */
@Serializable
data class SignOff(val on: Boolean = false, val waits: Boolean = false, val marks: List<Mark> = emptyList()) {
    @Serializable
    data class Mark(val postId: String, val status: String = "", val mine: Boolean = false)

    /** After a save the server had already: it says that it is saved, and not that it waits. */
    fun holds(post: String?) = on && marks.any { it.status == "WAITING" && if (post != null) it.postId == post else waits && it.mine }
}

@Serializable
data class WaitingPost(
    val id: String,
    val group: String,
    val text: String = "",
    val image: String? = null,
    val publishDate: String,
    val channel: WaitingChannel,
) {
    val at: Instant get() = instant(publishDate)
}

@Serializable
data class WaitingChannel(
    val id: String,
    val name: String = "",
    val picture: String? = null,
    val identifier: String = "",
    val disabled: Boolean = false,
)

/** The week of written posts, which is approved on the website for now. */
@Serializable
data class Captions(val week: CaptionWeek? = null)

@Serializable
data class CaptionWeek(val captions: List<Caption> = emptyList())

@Serializable
data class Caption(val id: String, val status: String = "")

@Serializable
data class FreeTime(val date: String) {
    val at: Instant get() = instant(date)
}

/** What the server says about this app: GET /ours/phone. */
@Serializable
data class PhoneInfo(
    val on: Boolean = false,
    val oldest: String = "1.0.0",
    val timezone: String? = null,
    val notifications: PhoneNotifications = PhoneNotifications(),
    val channels: List<PhoneChannel> = emptyList(),
    val names: Map<String, String> = emptyMap(),
) {
    /** The kinds that send nothing anywhere. */
    val test get() = channels.filter { it.test }.flatMap { it.providers }

    /** Null means that kind of channel is written for on the website. */
    fun about(identifier: String) = channels.firstOrNull { identifier in it.providers }
}

@Serializable
data class PhoneNotifications(val iphone: Boolean = false, val android: Boolean = false)

@Serializable
data class PhoneChannel(
    val providers: List<String>,
    val maxMedia: Int = 1,
    val needsMedia: Boolean = false,
    val video: VideoRule = VideoRule.none,
    val settings: JsonObject = JsonObject(emptyMap()),
    val fields: List<PhoneField> = emptyList(),
    /** Nothing sent there is a real post. */
    val test: Boolean = false,
)

@Suppress("EnumEntryName") // the server's own words
@Serializable
enum class VideoRule { mixed, alone, none, only }

@Serializable
data class PhoneField(
    val setting: String,
    val label: String,
    // a string, so a kind of field this version doesn't know is still read
    val type: String,
    val options: List<Choice> = emptyList(),
    val list: String? = null,
    val required: Boolean = false,
    val maxLength: Int? = null,
)

@Serializable
data class Choice(val value: String, val label: String)

/** What the server thinks of a post before it is saved. */
@Serializable
data class PostCheck(
    val id: String,
    val name: String = "",
    val valid: Boolean = true,
    val settingsError: String? = null,
    // true when all is well, otherwise the reason
    val errors: JsonElement = JsonPrimitive(true),
    val emptyContent: Boolean = false,
    val tooLong: Boolean = false,
    val maximumCharacters: Int? = null,
) {
    val reason: String? get() = settingsError?.takeIf { !valid && it.isNotBlank() }
        ?: (errors as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.takeIf(String::isNotBlank)
}

/** One number on the Results screen. */
@Serializable
data class Metric(
    val label: String,
    val data: List<MetricDay> = emptyList(),
    val average: Boolean = false,
    val ratio: Boolean = false,
    val notDaily: Boolean = false,
    // how the days make one number: added up, unless this says otherwise
    val aggregation: String? = null,
    @kotlinx.serialization.SerialName("total") val given: JsonElement = JsonNull,
    val previous: Previous? = null,
) {
    @Serializable
    data class Previous(val total: JsonElement = JsonNull)

    val days get() = data.mapNotNull { day -> day.number?.let { day.date to it } }
    /** The server's own, or the same sum from the days when it sends none. */
    val total: Double? get() {
        given.asNumber()?.let { return it }
        val values = data.mapNotNull { it.number }
        return when {
            values.isEmpty() -> null
            aggregation == "latest" -> values.last()
            average || ratio || aggregation == "average" -> values.average()
            else -> values.sum()
        }
    }

    /** In whole per cent against as many days before, when the channel gives those. */
    val change: Int? get() {
        val before = previous?.total?.asNumber()?.takeIf { it > 0 } ?: return null
        return (((total ?: return null) - before) / before * 100).roundToInt()
    }
}

private fun JsonElement.asNumber() = (this as? JsonPrimitive)?.contentOrNull?.toDoubleOrNull()?.takeIf { it.isFinite() }

@Serializable
data class MetricDay(val date: String = "", val total: JsonElement = JsonNull) {
    val number get() = total.asNumber()
}

@Serializable
data class Performance(
    // "real", "simulated" (Sandbox channels) or null when there is nothing yet
    val source: String? = null,
    val measuredPosts: Int = 0,
    val minPosts: Int = 20,
    val enough: Boolean = false,
    val dimensions: List<Insight> = emptyList(),
)

@Serializable
data class Insight(val key: String, val title: String = "", val groups: List<InsightGroup> = emptyList())

@Serializable
data class InsightGroup(val label: String, val posts: Int = 0, val ratio: Double? = null, val verdict: String = "")

@Serializable
data class PlanInfo(val plan: Plan? = null)

@Serializable
data class Plan(val name: String = "", val status: String? = null, val trialEndsAt: String? = null)

/** The server's times are UTC, with or without saying so. */
fun instant(text: String): Instant =
    if (text.endsWith("Z") || ZONE.containsMatchIn(text)) java.time.OffsetDateTime.parse(text).toInstant()
    else LocalDateTime.parse(text).toInstant(ZoneOffset.UTC)

private val ZONE = Regex("[+-]\\d{2}:\\d{2}$")

/** As the calendar's save and move want it: UTC to the second, no zone. */
fun wireTime(at: Instant): String = at.atOffset(ZoneOffset.UTC).toLocalDateTime().withNano(0)
    .format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss"))
