package com.kanosena.app.core

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

// What each screen shows, worked out from the server's answers.

data class Home(
    /** Didn't go out in the last 30 days, newest first. */
    val failed: List<PostRow>,
    val reconnect: List<Channel>,
    val waiting: List<WaitingPost>,
    /** The server sends only the first of them. */
    val waitingInAll: Int,
    /** Written posts to approve on the website. */
    val written: Int,
    val next: List<PostRow>,
    val week: List<DayCount>,
    val noChannel: Boolean,
) {
    val attention get() = failed.size + reconnect.size
}

data class DayCount(val day: LocalDate, val posts: Int)

/** The calendar to load for Home: failed posts look back, the week looks forward. */
fun homeRange(now: Instant): Pair<Instant, Instant> = now.minus(Duration.ofDays(30)) to now.plus(Duration.ofDays(30))

fun homeOf(
    calendar: List<PostRow>, channels: List<Channel>, waiting: Waiting?, captions: Captions?, now: Instant, zone: ZoneId,
): Home {
    val today = now.atZone(zone).toLocalDate()
    val counted = calendar.filter { it.state == PostState.QUEUE || it.state == PostState.PUBLISHED }.groupingBy { it.day(zone) }.eachCount()
    return Home(
        failed = failedPosts(calendar, now),
        reconnect = channels.filter { it.needsConnecting && !it.disabled },
        waiting = waiting?.waiting.orEmpty().sortedBy { it.at },
        waitingInAll = waiting?.total ?: 0,
        written = captions?.week?.captions.orEmpty().count { it.status == "PENDING_APPROVAL" },
        next = calendar.filter { it.stateAt(now) == PostState.QUEUE && it.at > now }.sortedBy { it.at }.take(3),
        week = (0L..6L).map { today.plusDays(it) }.map { DayCount(it, counted[it] ?: 0) },
        noChannel = channels.isEmpty(),
    )
}

/**
 * For something a screen can do without: nothing, when the server says no to it.
 * A server that has a bad moment hasn't said so: then what it said before stays.
 */
suspend fun <T : Any> optional(before: T?, load: suspend () -> T): T? = try {
    load()
} catch (it: Problem) {
    if (it is Problem.Broken && it.status >= 500) before else if (it is Problem.Told || it is Problem.Broken) null else throw it
}

fun failedPosts(calendar: List<PostRow>, now: Instant): List<PostRow> = calendar
    .filter { it.state == PostState.ERROR && it.at > now.minus(Duration.ofDays(30)) }
    .sortedByDescending { it.at }

fun PostRow.day(zone: ZoneId): LocalDate = at.atZone(zone).toLocalDate()

/** A list under its days, in the order the posts come. */
fun byDay(posts: List<PostRow>, zone: ZoneId): List<Pair<LocalDate, List<PostRow>>> =
    posts.groupBy { it.day(zone) }.toList()

/** The next page can repeat a post when one was added meanwhile. */
fun joined(before: List<PostRow>, next: List<PostRow>): List<PostRow> = (before + next).distinctBy { it.key }

/**
 * A list once the server has moved, saved or deleted a post. `post` is null when it no longer belongs here.
 * By its id: the list may have its new group already, and the same line twice ends the app.
 */
fun List<PostRow>.settled(id: String, post: PostRow?): List<PostRow> {
    val rest = filter { it.id != id }
    return if (post == null) rest else (rest + post).sortedBy { it.at }
}

/** What comes after the last line isn't known until the next page is there. */
fun PostPage.settled(id: String, post: PostRow?) =
    copy(posts = posts.settled(id, post?.takeIf { new -> !more || posts.any { it.id != id && it.at >= new.at } }))

fun Waiting.without(id: String): Waiting {
    val rest = waiting.filter { it.id != id }
    return copy(waiting = rest, waitingTotal = waitingTotal - (waiting.size - rest.size))
}

/** The same line once the server has said yes to another time. A draft that is moved stays a draft. */
fun PostRow.moved(to: Instant) =
    (if (state == PostState.DRAFT) state else PostState.QUEUE).let { now ->
        val date = "${wireTime(to)}.000Z"
        copy(date = date, state = now, error = null, whole = whole?.copy(at = instant(date).toEpochMilli(), state = now))
    }

/** The same line once the server has said yes to a save of it. */
fun PostRow.saved(sent: Attempt, before: Loaded? = null): PostRow {
    val part = ((sent.body["posts"] as? JsonArray)?.firstOrNull() as? JsonObject)?.get("value")?.let { it as? JsonArray }?.firstOrNull() as? JsonObject
    return copy(
        content = part?.text("content") ?: content,
        date = sent.body.text("date")?.let { "$it.000Z" } ?: date,
        state = when (sent.kind) {
            SaveAs.DRAFT -> PostState.DRAFT
            SaveAs.UPDATE -> state
            SaveAs.SCHEDULE, SaveAs.NOW -> PostState.QUEUE
        },
        error = null,
        whole = before?.saved(sent),
    )
}

/** Six or fewer weeks, Monday first, with the days around the month to fill them. */
fun monthDays(month: YearMonth): List<LocalDate> {
    val first = month.atDay(1).let { it.minusDays(it.dayOfWeek.value - 1L) }
    val last = month.atEndOfMonth().let { it.plusDays(7L - it.dayOfWeek.value) }
    return generateSequence(first) { it.plusDays(1) }.takeWhile { it <= last }.toList()
}

fun weekOf(day: LocalDate): List<LocalDate> = (0L..6L).map { day.minusDays(day.dayOfWeek.value - 1L).plusDays(it) }

/** The first of these names that is a real time zone. */
fun zoneOf(vararg names: String?): ZoneId? = names.firstOrNull { it in ZoneId.getAvailableZoneIds() }?.let(ZoneId::of)

/** From the start of the first day to the end of the last, in the business's time zone. */
fun range(from: LocalDate, to: LocalDate, zone: ZoneId): Pair<Instant, Instant> =
    from.atStartOfDay(zone).toInstant() to to.plusDays(1).atStartOfDay(zone).toInstant().minusMillis(1)

/**
 * Two channels of the same kind can share a name. Then each gets its handle,
 * or a number when the handles don't tell them apart.
 */
fun channelLabels(channels: List<Channel>, names: Map<String, String>): Map<String, String> {
    val labels = mutableMapOf<String, String>()
    for (same in channels.groupBy { (names[it.identifier] ?: it.identifier) to it.name.trim().lowercase() }.values) {
        val handles = same.map { it.display?.trim().orEmpty() }
        val distinct = handles.none(String::isEmpty) && handles.map(String::lowercase).toSet().size == same.size
        val order = same.sortedBy { it.id }
        for (channel in same) labels[channel.id] = when {
            same.size == 1 -> channel.name
            distinct -> "${channel.name} (${channel.display?.trim()})"
            else -> order.indexOf(channel).let { if (it == 0) channel.name else "${channel.name} (${it + 1})" }
        }
    }
    return labels
}

/** "Facebook" while it is the only one of its kind, "Kanosena Farm Shop on Facebook" when there are more. */
fun channelTitles(channels: List<Channel>, names: Map<String, String>): Map<String, String> {
    val labels = channelLabels(channels, names)
    return channels.associate { channel ->
        val kind = names[channel.identifier]
        val alone = kind != null && channels.count { names[it.identifier] == kind } == 1
        channel.id to if (alone) kind else Words.channel(names, channel.identifier, labels[channel.id] ?: channel.name)
    }
}

/** "1.2.0" is older than "1.10". */
fun olderThan(version: String, oldest: String): Boolean {
    fun parts(text: String) = text.split('.').map { part -> part.takeWhile(Char::isDigit).toIntOrNull() ?: 0 }
    val (mine, needed) = parts(version) to parts(oldest)
    for (i in 0 until maxOf(mine.size, needed.size)) {
        val difference = mine.getOrElse(i) { 0 } - needed.getOrElse(i) { 0 }
        if (difference != 0) return difference < 0
    }
    return false
}

/** The one thing worth saying about the results, or null while there's too little to say. */
fun bestInsight(performance: Performance): InsightGroup? =
    if (!performance.enough) null
    else performance.dimensions.flatMap { it.groups }.filter { it.verdict == "better" }.maxByOrNull { it.ratio ?: 0.0 }
