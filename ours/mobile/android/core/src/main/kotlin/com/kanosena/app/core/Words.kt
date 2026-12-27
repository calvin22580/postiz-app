package com.kanosena.app.core

import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId

/** Everything the app says, in one place, so that other languages can follow. */
object Words {
    private val DAYS = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    private val MONTHS = listOf(
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December",
    )

    // Times

    fun time(at: Instant, zone: ZoneId): String = at.atZone(zone).let { "%02d:%02d".format(java.util.Locale.ROOT, it.hour, it.minute) }

    fun weekday(day: LocalDate) = DAYS[day.dayOfWeek.value - 1]
    fun weekdayShort(day: LocalDate) = weekday(day).take(3)
    fun month(month: YearMonth) = "${MONTHS[month.monthValue - 1]} ${month.year}"

    /** "Tuesday 29 December", with the year only when it's another one. */
    fun longDay(day: LocalDate, today: LocalDate) =
        "${weekday(day)} ${day.dayOfMonth} ${MONTHS[day.monthValue - 1]}" + year(day, today)

    /** "Tue 29 Dec" */
    fun shortDay(day: LocalDate, today: LocalDate) =
        "${weekdayShort(day)} ${day.dayOfMonth} ${MONTHS[day.monthValue - 1].take(3)}" + year(day, today)

    private fun year(day: LocalDate, today: LocalDate) = if (day.year == today.year || near(day, today) != null) "" else " ${day.year}"

    private fun near(day: LocalDate, today: LocalDate) = when (day) {
        today -> "today"
        today.plusDays(1) -> "tomorrow"
        today.minusDays(1) -> "yesterday"
        else -> null
    }

    /** Above a day's posts: "Tomorrow, Tuesday 29 December". */
    fun dayHeading(day: LocalDate, today: LocalDate) =
        near(day, today)?.let { "${capital(it)}, ${longDay(day, today)}" } ?: longDay(day, today)

    /** In a sentence: "today at 12:30", "Tue 29 Dec at 09:00". */
    fun at(at: Instant, now: Instant, zone: ZoneId): String {
        val today = now.atZone(zone).toLocalDate()
        val day = at.atZone(zone).toLocalDate()
        return "${near(day, today) ?: shortDay(day, today)} at ${time(at, zone)}"
    }

    /** On a button or a label: "Tue 29 Dec, 09:00". */
    fun stamp(at: Instant, now: Instant, zone: ZoneId): String {
        val today = now.atZone(zone).toLocalDate()
        val day = at.atZone(zone).toLocalDate()
        return "${near(day, today)?.let(::capital) ?: shortDay(day, today)}, ${time(at, zone)}"
    }

    fun capital(text: String) = text.replaceFirstChar(Char::uppercaseChar)
    fun posts(count: Int) = if (count == 1) "1 post" else "$count posts"

    // Posts

    fun line(post: PostRow, now: Instant, zone: ZoneId): String = when (post.state) {
        PostState.QUEUE -> if (post.at > now) "Goes out ${at(post.at, now, zone)}" else "Going out now"
        PostState.PUBLISHED -> "Went out ${at(post.at, now, zone)}"
        PostState.ERROR -> "Didn't go out ${at(post.at, now, zone)}"
        PostState.DRAFT -> if (post.madeBy == "MCP") "Waiting for your yes, planned for ${at(post.at, now, zone)}" else "Draft for ${at(post.at, now, zone)}"
    }

    fun state(state: PostState) = when (state) {
        PostState.QUEUE -> "Scheduled"
        PostState.PUBLISHED -> "Sent"
        PostState.ERROR -> "Didn't go out"
        PostState.DRAFT -> "Draft"
    }

    fun repeats(days: Int) = when (days) {
        1 -> "Repeats every day"
        7 -> "Repeats every week"
        else -> "Repeats every $days days"
    }

    const val NO_REASON = "It didn't say why."
    const val TEST_CHANNEL = "Test channel, not a real post"
    fun viewOn(kind: String?) = if (kind == null) "View the post" else "View on $kind"
    fun kind(names: Map<String, String>, identifier: String) = names[identifier] ?: "this channel"

    // Saving

    fun button(kind: SaveAs, at: Instant?, now: Instant, zone: ZoneId) = when (kind) {
        SaveAs.SCHEDULE -> if (at == null) "Schedule" else "Schedule for ${stamp(at, now, zone).let { if (it.startsWith("To") || it.startsWith("Yes")) it.replaceFirstChar(Char::lowercaseChar) else it }}"
        SaveAs.UPDATE -> "Save changes"
        SaveAs.DRAFT -> "Save as draft"
        SaveAs.NOW -> "Post now"
    }

    fun saved(kind: SaveAs, at: Instant?, now: Instant, zone: ZoneId) = when (kind) {
        SaveAs.SCHEDULE -> if (at == null) "Scheduled" else "Scheduled. It goes out ${at(at, now, zone)}"
        SaveAs.UPDATE -> "Changes saved"
        SaveAs.DRAFT -> "Saved as a draft"
        SaveAs.NOW -> "On its way"
    }

    const val UNSURE = "We couldn't confirm it saved. Try again: it can't be posted twice."
    const val START_OVER = "It isn't in my queue. Save it as a new post"
    const val CHANGED = "This post was changed somewhere else since you opened it. Open it again to see the latest version."
    const val NOT_SAVED = "It wasn't saved. Try again."

    fun missing(problem: Missing, label: (String) -> String): String = when (problem) {
        Missing.Channel -> "Choose a channel."
        Missing.Words -> "Write something, or add a photo."
        Missing.Upload -> "Wait for your photos to finish uploading."
        Missing.Time -> "Choose when it goes out."
        Missing.Past -> "That time has passed. Choose a later one."
        is Missing.Picture -> "${label(problem.channel)} needs a photo or a video."
        is Missing.TooMany -> "${label(problem.channel)} takes ${if (problem.most == 1) "1 photo" else "up to ${problem.most} photos"}."
        is Missing.VideoAlone -> "${label(problem.channel)} takes a video by itself, without photos."
        is Missing.NoVideo -> "${label(problem.channel)} doesn't take videos here."
        is Missing.OneVideo -> "${label(problem.channel)} needs one video."
        is Missing.Field -> "${label(problem.channel)}: choose a ${problem.label.replaceFirstChar(Char::lowercaseChar)}."
        is Missing.Website -> "Posts for ${label(problem.channel)} are written on the website."
    }

    fun check(problem: PostCheck, label: String): String? = when {
        problem.tooLong && problem.maximumCharacters != null -> "$label: too long, the most is ${number(problem.maximumCharacters.toDouble())} characters."
        problem.emptyContent -> "$label: write something, or add a photo."
        problem.reason != null -> "$label: ${problem.reason}"
        !problem.valid -> "$label: something is missing."
        else -> null
    }

    // Problems

    const val TOO_MANY_TRIES = "Too many tries. Wait a few minutes, then try again."
    const val OFFLINE = "You're offline."
    const val BROKEN = "Something went wrong on our side. Try again in a moment."

    fun problem(problem: Throwable): String = when (problem) {
        is Problem.Told -> problem.message ?: BROKEN
        is Problem.Offline -> "We couldn't reach Kanosena. Check your connection."
        is Problem.Changed -> CHANGED
        is Problem.SignedOut -> "You've been signed out. Sign in again."
        is Problem.NotYours -> "You can't open that business any more."
        else -> BROKEN
    }

    // Results

    fun number(value: Double): String = when {
        value >= 1_000_000 -> "%.1fm".format(java.util.Locale.UK, value / 1_000_000)
        value % 1.0 == 0.0 -> "%,d".format(java.util.Locale.UK, value.toLong())
        else -> "%,.1f".format(java.util.Locale.UK, value)
    }

    fun insight(group: InsightGroup) = "Your posts about “${group.label}” did best"
    fun notEnough(performance: Performance) =
        "We'll say what works once ${performance.minPosts} posts have results. So far: ${performance.measuredPosts}."
    const val MADE_UP = "Made-up numbers from your test channel"
}
