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

    fun line(post: PostRow, now: Instant, zone: ZoneId): String = when (post.stateAt(now)) {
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
    const val UNSURE_PAST = "We couldn't confirm it saved, and its time has passed. Look in Queue and Calendar. If it isn't there, save it again with a new time."
    const val FULL = "This phone is full, so what you write can't be kept. Make some room, then try again."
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

    /** A 0 to 1 share, or a number that already is per cent, is shown as one. */
    fun number(metric: Metric): String {
        val value = metric.total ?: return "–"
        val percent = if (metric.ratio) value * 100 else if (metric.average) value else return number(value)
        return "%,.1f".format(java.util.Locale.UK, percent).removeSuffix(".0") + "%"
    }
    fun change(percent: Int, days: Int) = when {
        percent == 0 -> "Same as the $days days before"
        percent > 0 -> "Up $percent% on the $days days before"
        else -> "Down ${-percent}% on the $days days before"
    }

    fun insight(group: InsightGroup) = "Best so far: ${group.label}"
    fun notEnough(performance: Performance) =
        "We'll say what works once ${performance.minPosts} posts have results. So far: ${performance.measuredPosts}."
    const val MADE_UP = "Made-up numbers from your test channel"
    const val NO_DIFFERENCE = "Nothing stands out yet"
    const val TOO_EARLY = "Too early to say what works"
    fun basedOn(posts: Int) = "Based on ${posts(posts)}."
    const val EACH_CHANNEL = "Each channel"
    fun days(count: Int) = "$count days"
    const val NO_RESULTS = "No results yet"
    const val NO_RESULTS_TEXT = "Your numbers show here once a channel that shares them is connected."
    const val NO_NUMBERS = "No numbers for these days"
    const val NO_NUMBERS_TEXT = "They show up a day or two after your first posts go out."

    // Getting around

    const val HOME = "Home"
    const val CALENDAR = "Calendar"
    const val QUEUE = "Queue"
    const val RESULTS = "Results"
    const val WRITE = "Write a post"
    const val BACK = "Back"
    const val CLOSE = "Close"
    const val CANCEL = "Cancel"
    const val DONE = "Done"
    const val OPEN = "Open"
    const val AGAIN = "Try again"
    const val WAIT = "One moment"
    const val LOADING = "Loading"
    const val ON_WEBSITE = "Open the website"
    const val WEBSITE_TITLE = "Change this one on the website"
    const val WEBSITE_TEXT = "It has parts this app can't show yet, and they'd be lost here."

    /** Above what was last loaded: "You're offline. Last updated today at 14:05." */
    fun stale(problem: Throwable, from: Instant, now: Instant, zone: ZoneId) =
        "${if (problem is Problem.Offline) OFFLINE else "We couldn't update this."} Last updated ${at(from, now, zone)}."

    const val OLD_TITLE = "Time for an update"
    const val OLD_TEXT = "This version of the app is too old to work with Kanosena. Update it in the Play Store."
    const val OFF_TITLE = "Not open yet"
    const val OFF_TEXT = "The app isn't switched on for your account. Everything still works on the website."
    const val STUCK_TITLE = "We can't open your account"

    // Signing in

    const val WELCOME = "Welcome back"
    const val WHICH_ACCOUNT = "Use the account you made on kanosena.com."
    const val EMAIL = "Email"
    const val PASSWORD = "Password"
    const val SHOW = "Show"
    const val HIDE = "Hide"
    const val SIGN_IN = "Sign in"
    const val FORGOTTEN = "Forgotten your password?"

    // Home

    fun greeting(now: Instant, zone: ZoneId) = when (now.atZone(zone).hour) {
        in 4..11 -> "Good morning"
        in 12..17 -> "Good afternoon"
        else -> "Good evening"
    }

    /** Two letters for a business without a picture. */
    fun initials(name: String) = name.trim().split(Regex("\\s+")).filter(String::isNotEmpty).take(2)
        .joinToString("") { word -> word.substring(0, word.offsetByCodePoints(0, 1)).uppercase(java.util.Locale.UK) }

    fun unread(count: Int) = "Notifications, $count new"
    const val CONNECT_TITLE = "Connect your first channel"
    const val CONNECT_TEXT = "It takes a minute on the website. Then you can plan everything from here."
    const val CONNECT = "Connect a channel"
    const val CONNECTED = "I've connected one"
    const val UNFINISHED = "Carry on writing"
    const val CARRY_ON = "Carry on"
    const val THROW_AWAY = "Throw away"
    const val THROW_AWAY_TITLE = "Throw this away?"
    const val THROW_AWAY_TEXT = "The words and photos you haven't saved will be gone."
    const val UNSURE_SHORT = "We couldn't confirm it saved."
    const val UNSURE_HOME = "We couldn't confirm it saved. It's on Home, where you can try again safely."
    const val ATTENTION = "Needs attention"
    const val RECONNECT = "Needs connecting again"
    const val RECONNECT_TEXT = "Posts can't go out here until you connect it again on the website."
    fun waiting(count: Int) = if (count == 1) "1 post waiting for your yes" else "$count posts waiting for your yes"
    fun planned(at: Instant, now: Instant, zone: ZoneId) = "Planned for ${at(at, now, zone)}"
    fun lookThrough(count: Int) = if (count == 1) "Look at it" else "Look through all $count"
    fun written(count: Int) = if (count == 1) "1 post we wrote for your week is ready to approve on the website."
        else "$count posts we wrote for your week are ready to approve on the website."
    const val NEXT = "Next to go out"
    const val THIS_WEEK = "This week"
    fun dayName(day: LocalDate, today: LocalDate) = near(day, today)?.let(::capital) ?: shortDay(day, today)
    const val ADD = "Add"
    fun addOn(day: String) = "Add a post, $day"

    // Calendar and queue

    const val TODAY = "Today"
    const val WEEK = "Week"
    const val MONTH = "Month"
    const val WEEK_BEFORE = "The week before"
    const val WEEK_AFTER = "The week after"
    const val MONTH_BEFORE = "The month before"
    const val MONTH_AFTER = "The month after"
    const val CHOOSE_CHANNEL = "Show one channel"
    const val ALL_CHANNELS = "All channels"
    const val CHOSEN = "Chosen"
    fun onlyShowing(label: String) = "Only showing $label"
    const val NOTHING_PLANNED = "Nothing planned"
    const val NOTHING_PLANNED_TEXT = "A good day for a post?"
    const val NOTHING_THEN = "Nothing went out"
    const val NOTHING_THEN_TEXT = "There were no posts on this day."

    /** For a screen reader: "Tuesday 29 December, 2 posts, 1 didn't go out". */
    fun daySaid(day: LocalDate, today: LocalDate, posts: List<PostRow>): String {
        val failed = posts.count { it.state == PostState.ERROR }
        return listOfNotNull(
            dayHeading(day, today), if (posts.isEmpty()) "no posts" else posts(posts.size), if (failed > 0) "$failed didn't go out" else null,
        ).joinToString(", ")
    }

    fun queue(list: Int) = listOf("Scheduled", ATTENTION, "Drafts", "Sent")[list]
    const val NO_SCHEDULED = "Nothing scheduled"
    const val NO_SCHEDULED_TEXT = "Posts you schedule wait here until they go out."
    const val NO_ATTENTION = "All good"
    const val NO_ATTENTION_TEXT = "Every post in the last 30 days went out."
    const val NO_DRAFTS = "No drafts"
    const val NO_DRAFTS_TEXT = "Save a post as a draft to finish it later."
    const val NO_SENT = "Nothing sent yet"
    const val NO_SENT_TEXT = "Posts show here once they've gone out."

    // One post

    const val POST = "Post"
    const val NO_WORDS = "No words"
    const val PHOTO = "Photo"
    const val VIDEO = "Video"
    const val PLAY = "Play"
    const val NO_PICTURE = "A photo didn't load, so you can't see the whole post yet."
    const val THEN = "Then, in the same thread"
    const val ALSO_FOR = "Also going to"
    const val A_CHANNEL = "A channel that was removed"
    const val THIS_CHANNEL = "this channel"

    /** "Kanosena Farm Shop on Facebook" */
    fun channel(names: Map<String, String>, identifier: String, label: String) = names[identifier]?.let { "$label on $it" } ?: label

    const val EDIT = "Edit"
    const val MOVE = "Move"
    const val DELETE = "Delete"
    const val DELETED = "Deleted"
    const val SCHEDULE = "Schedule"
    const val SCHEDULE_IT = "Schedule it"
    const val POST_NOW = "Post now"
    const val TRY_AGAIN_AT = "Choose a new time"
    const val LOOK_AND_APPROVE = "Look and approve"
    const val SEE_RESULTS = "See your results"
    fun moved(to: Instant, now: Instant, zone: ZoneId) = "Moved to ${at(to, now, zone)}"
    const val NOW_TITLE = "Post it now?"
    fun nowText(labels: List<String>) = "It goes out straight away to ${listed(labels)}."
    const val DELETE_TITLE = "Delete this post?"
    fun deleteText(label: String, repeats: Boolean, sent: Boolean) = when {
        sent && repeats -> "It won't go out again on any later date. What has gone out stays on $label."
        sent -> "This only removes it from Kanosena. It stays on $label."
        else -> "It won't go out to $label${if (repeats) ", now or on any later date" else ""}. You can't undo this."
    }

    /** "Facebook, Instagram and Threads" */
    fun listed(names: List<String>) = if (names.size < 2) names.joinToString() else names.dropLast(1).joinToString() + " and " + names.last()

    // Choosing a time

    const val NEXT_STEP = "Next"
    const val OTHER_DAY = "Another day"
    const val CHOOSE = "Choose"
    const val ADD_AGAIN = "One of your photos wasn't ready when the app closed. Add it again."
    const val PAST = "That time has passed."

    // Writing

    const val NEW_POST = "New post"
    const val EDIT_POST = "Edit post"
    const val POST_TO = "Post to"
    const val NO_CHANNEL = "None of your channels can be written for here yet."
    fun othersOnWebsite(labels: List<String>) = "Write for ${listed(labels)} on the website"
    const val WRITE_HERE = "What do you want to say?"
    fun count(length: Int, most: Int) = "${number(length.toDouble())} of ${number(most.toDouble())}"
    fun justFor(label: String) = "Change it just for $label"
    fun wordsFor(label: String) = "Just for $label"
    const val SAME_WORDS = "Use the same words again"
    const val ADD_MEDIA = "Add photos or videos"
    const val FROM_PHONE = "From this phone"
    const val TAKE_PHOTO = "Take a photo"
    const val TAKE_VIDEO = "Record a video"
    const val FROM_LIBRARY = "Your Kanosena library"
    const val EMPTY_LIBRARY = "Nothing here yet. Photos you add to posts are kept here."
    fun addChosen(count: Int) = if (count == 0) "Add" else "Add $count"
    const val NO_CAMERA = "There's no camera app on this phone."
    const val UNREADABLE = "This phone can't read that file. Try another one."
    const val NOT_UPLOADED = "This didn't upload."
    const val DESCRIBE = "Describe it"
    const val DESCRIBE_WHY = "For people who can't see it."
    const val EARLIER = "Earlier"
    const val FURTHER = "Later"
    const val TAKE_OUT = "Take it out"

    /** For a screen reader: "Photo 2 of 3, uploading. A box of apples". */
    fun mediaSaid(video: Boolean, at: Int, of: Int, failed: Boolean, sending: Boolean, alt: String?) =
        "${if (video) VIDEO else PHOTO} $at of $of" +
            (if (failed) ", it didn't upload" else if (sending) ", uploading" else "") +
            (alt?.takeIf(String::isNotBlank)?.let { ". $it" } ?: "")

    fun chooseA(label: String) = "Choose a ${label.replaceFirstChar(Char::lowercaseChar)}"
    const val NOTHING_TO_CHOOSE = "Nothing to choose from"
    const val WHEN = "When"
    const val NO_TIME_YET = "Finding a free time"
    const val NEXT_FREE = "Next free time"
    const val PICK_TIME = "Pick a time"
    const val START_OVER_TITLE = "Is it really not there?"
    const val START_OVER_TEXT = "Look in Queue and Calendar first. If it did save, this makes a second post."
    const val START_OVER_YES = "It isn't there"
    const val DROP_CHANGES = "Drop my changes"
    const val DROP_TITLE = "Drop your changes?"
    const val DROP_TEXT = "The post stays as it was saved."

    // Approving

    const val APPROVE_TITLE = "Waiting for your yes"
    fun waitingLeft(count: Int) = "$count waiting for your yes"
    const val APPROVE = "Approve"
    const val IF_APPROVED = "If you approve, it goes out"
    const val TIME_PASSED = "Its time has passed. Choose a new one"
    const val CHANGE_TIME = "Change"
    const val NOT_THIS_ONE = "Not this one"
    const val NOT_THIS_TITLE = "Delete this draft?"
    const val NOT_THIS_TEXT = "It won't go out, and you can't undo this."
    const val LATER = "Decide later"
    const val CHANGED_HERE = "This post has just changed. Here is the latest version."
    const val SEEN = "I've read it"
    const val ALL_ANSWERED = "All done"
    const val ALL_ANSWERED_TEXT = "Nothing is waiting for your yes."

    // Notifications

    const val NOTICES = "Notifications"
    const val NO_NOTICES = "No news"
    const val NO_NOTICES_TEXT = "We'll tell you here when a post goes out, or doesn't."
    /** Without the web addresses in it, as the server does for a lock screen. */
    fun notice(content: String) =
        readable(content.replace(Regex("(?i)\\s*(?:\\bat\\s+)?https?://[^\\s<\"]+"), "")).replace(Regex("\\s+"), " ").trim()
    const val NEWS = "Tell me when"
    const val NEWS_FAILED = "A post didn't go out"
    const val NEWS_SENT = "A post went out"
    const val NEWS_OTHER = "Other news"
    const val NEWS_TITLE = "Shall we tell you when it goes out?"
    const val NEWS_TEXT = "And straight away if it doesn't. You can change this in your account."
    const val NEWS_YES = "Yes, tell me"
    const val NOT_NOW = "Not now"
    const val NEWS_OFF = "Notifications are off for Kanosena on this phone."
    const val PHONE_SETTINGS = "Open phone settings"

    // Account

    const val ACCOUNT = "Account"
    const val BUSINESSES = "Your businesses"
    const val CHANNELS = "Channels"
    const val CONNECTED_NOW = "Connected"
    const val PAUSED = "Paused"
    const val MANAGE_CHANNELS = "Change them on the website"
    const val LOOK = "Appearance"
    const val LOOK_PHONE = "Same as my phone"
    const val LOOK_LIGHT = "Light"
    const val LOOK_DARK = "Dark"
    const val MORE = "More"
    const val HELP = "Email us for help"
    const val PRIVACY = "Privacy"
    const val TERMS = "Terms"
    const val SOURCE = "Source code"
    const val DELETE_ACCOUNT = "Delete my account"
    fun version(name: String) = "Version $name"
    const val SIGN_OUT = "Sign out"
    const val SIGN_OUT_TITLE = "Sign out?"
    const val SIGN_OUT_TEXT = "Your scheduled posts still go out. Unfinished posts stay on this phone."
}
