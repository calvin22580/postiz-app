package com.kanosena.app.core

import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlin.math.abs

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

    /** "Tuesday 29 December", with the year only when it could be mistaken for another one. */
    fun longDay(day: LocalDate, today: LocalDate) =
        "${weekday(day)} ${day.dayOfMonth} ${MONTHS[day.monthValue - 1]}" + year(day, today)

    /** "Tue 29 Dec" */
    fun shortDay(day: LocalDate, today: LocalDate) =
        "${weekdayShort(day)} ${day.dayOfMonth} ${MONTHS[day.monthValue - 1].take(3)}" + year(day, today)

    private fun year(day: LocalDate, today: LocalDate) = if (day.year == today.year || abs(ChronoUnit.DAYS.between(today, day)) < 180) "" else " ${day.year}"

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
        PostState.ERROR -> "Didn’t go out ${at(post.at, now, zone)}"
        PostState.DRAFT -> if (post.madeBy == "MCP") "Waiting for your yes, planned for ${at(post.at, now, zone)}" else "Draft for ${at(post.at, now, zone)}"
    }

    /** The same under a heading that names the day. */
    fun lineThatDay(post: PostRow, now: Instant, zone: ZoneId): String = time(post.at, zone).let { time ->
        when (post.stateAt(now)) {
            PostState.QUEUE -> if (post.at > now) time else "Going out now"
            PostState.PUBLISHED -> "Went out at $time"
            PostState.ERROR -> "Didn’t go out at $time"
            PostState.DRAFT -> if (post.madeBy == "MCP") "$time, waiting for your yes" else "$time, draft"
        }
    }

    fun state(state: PostState) = when (state) {
        PostState.QUEUE -> "Scheduled"
        PostState.PUBLISHED -> "Sent"
        PostState.ERROR -> "Didn’t go out"
        PostState.DRAFT -> "Draft"
    }

    fun repeats(days: Int) = when (days) {
        1 -> "Repeats every day"
        7 -> "Repeats every week"
        else -> "Repeats every $days days"
    }

    const val NO_REASON = "It didn’t say why."
    const val TEST_CHANNEL = "Test channel, not a real post"
    fun viewOn(kind: String?) = if (kind == null) "View the post" else "View on $kind"

    // Saving

    fun button(kind: SaveAs, at: Instant?, now: Instant, zone: ZoneId) = when (kind) {
        SaveAs.SCHEDULE -> if (at == null) "Schedule" else "Schedule for ${stamp(at, now, zone).let { if (it.startsWith("To") || it.startsWith("Yes")) it.replaceFirstChar(Char::lowercaseChar) else it }}"
        SaveAs.UPDATE -> "Save changes"
        SaveAs.DRAFT -> "Save as draft"
        SaveAs.NOW -> "Post now"
    }

    const val WAITS_FOR_OWNER = "Saved. It goes out once your business’s owner says yes."
    const val SAVED_BEFORE = "It was saved. You’ll find it in Queue."

    fun saved(kind: SaveAs, waiting: Boolean?, at: Instant?, now: Instant, zone: ZoneId) = when {
        waiting == true -> WAITS_FOR_OWNER
        // whether it goes out by itself, nobody said
        waiting == null && (kind == SaveAs.SCHEDULE || kind == SaveAs.NOW) -> SAVED_BEFORE
        else -> saved(kind, at, now, zone)
    }

    private fun saved(kind: SaveAs, at: Instant?, now: Instant, zone: ZoneId) = when (kind) {
        SaveAs.SCHEDULE -> if (at == null) "Scheduled" else "Scheduled. It goes out ${at(at, now, zone)}"
        SaveAs.UPDATE -> "Changes saved"
        SaveAs.DRAFT -> "Saved as a draft"
        SaveAs.NOW -> "On its way"
    }

    const val UNSURE = "We couldn’t confirm it saved. Try again: it can’t be posted twice."
    const val START_OVER = "It isn’t in my queue. Save it as a new post"
    const val CHANGED = "This post was changed somewhere else since you opened it. Open it again to see the latest version."
    const val UNSURE_PAST = "We couldn’t confirm it saved, and its time has passed. Look in Queue and Calendar. If it isn’t there, save it again with a new time."
    const val FULL = "This phone is full, so what you write can’t be kept. Make some room, then try again."
    const val NOT_SAVED = "It wasn’t saved. Try again."

    /** Never that nothing was saved, when some of it was. */
    fun notSaved(no: Saved.No, label: (String) -> String) = when {
        no.saved.isNotEmpty() -> listOfNotNull("It’s saved for ${listed(no.saved.map(label))}, but not for the rest.", if (no.changed) CHANGED else no.reason).joinToString(" ")
        no.changed -> CHANGED
        else -> no.reason ?: NOT_SAVED
    }

    fun missing(problem: Missing, label: (String) -> String): String = when (problem) {
        Missing.Channel -> "Choose a channel."
        Missing.Words -> "Write something, or add a photo."
        Missing.Upload -> "Wait for your photos to finish uploading."
        Missing.Time -> "Choose when it goes out."
        Missing.Past -> "That time has passed. Choose a later one."
        is Missing.Picture -> "${label(problem.channel)} needs a photo or a video."
        is Missing.TooMany -> "${label(problem.channel)} takes ${if (problem.most == 1) "1 photo" else "up to ${problem.most} photos"}."
        is Missing.VideoAlone -> "${label(problem.channel)} takes a video by itself, without photos."
        is Missing.NoVideo -> "${label(problem.channel)} doesn’t take videos here."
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

    // A sentence about the plan page: the app leads nobody there
    private val PLAN_PAGE = Regex("""(?:^|(?<=[.!?])\s+|\n+)(?:[^.!?\n]|[.!?](?=\S))*\bPlan and usage\b(?:[^.!?\n]|[.!?](?=\S))*[.!?]?""")

    /** The server's own words, without the sentences that lead to the website's page about plans. */
    fun shown(words: String) = if (PLAN_PAGE.containsMatchIn(words)) words.replace(PLAN_PAGE, "").trim().ifEmpty { NOT_IN_PLAN } else words
    /** The server's reasons don't all end in a full stop. */
    fun full(words: String) = if (words.isEmpty() || words.last() in ".!?") words else "$words."
    const val NOT_IN_PLAN = "This isn’t included in your plan just now."
    const val WRONG_PASSWORD = "That email and password don’t match. Check them and try again."
    const val TOO_MANY_TRIES = "Too many tries. Wait a few minutes, then try again."
    const val OFFLINE = "You’re offline."
    const val BROKEN = "Something went wrong on our side. Try again in a moment."

    fun problem(problem: Throwable): String = when (problem) {
        is Problem.Told, is Problem.Over -> problem.message ?: BROKEN
        is Problem.TooMany -> TOO_MANY_TRIES
        is Problem.Full -> FULL_PHOTOS
        is Problem.Offline -> "We couldn’t reach Kanosena. Check your connection."
        is Problem.Changed -> CHANGED
        is Problem.SignedOut -> "You’ve been signed out. Sign in again."
        is Problem.NotYours -> "You can’t open that business any more."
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
        "We’ll say what works once ${performance.minPosts} posts have results. So far: ${performance.measuredPosts}."

    // How each post did
    const val YOUR_POSTS = "Your posts"
    const val POSTS = "Posts"
    const val WE_DONT_KNOW = "We don’t know"
    const val NO_POST_NUMBERS = "We don’t know its numbers yet."
    const val OWN_WAY = "Each platform counts these its own way, so see them for each channel."
    const val STILL_COUNTING = "We’re still getting some of your numbers. They’ll appear here by themselves."
    const val BEST_IS = "Best is the most likes, comments and shares together."
    const val REPEATS = "Repeats, latest time only"
    const val SHOW_MORE = "Show more"
    const val OVER_TIME = "The channel over time"
    const val NOTHING_WENT_OUT_TEXT = "Once a post has gone out, you’ll see here how many people saw it, liked it and commented."
    fun nothingWentOut(days: Int) = "Nothing went out in the last $days days"
    fun lookAt(days: Int) = "Look at $days days"
    fun sortedBy(sort: ResultsSort) = "Sorted by: ${sort(sort)}"
    fun sort(sort: ResultsSort) = when (sort) {
        ResultsSort.BEST -> "Best first"
        ResultsSort.VIEWS -> "Most views"
        ResultsSort.LIKES -> "Most likes"
        ResultsSort.COMMENTS -> "Most comments"
        ResultsSort.SHARES -> "Most shares"
        ResultsSort.CLICKS -> "Most clicks"
        ResultsSort.NEWEST -> "Newest first"
    }
    fun name(count: Count) = when (count) {
        Count.VIEWS -> "Views"
        Count.LIKES -> "Likes"
        Count.COMMENTS -> "Comments"
        Count.SHARES -> "Shares"
        Count.CLICKS -> "Clicks"
    }
    fun counted(value: Long) = "%,d".format(java.util.Locale.UK, value)
    fun counted(value: Long?) = value?.let(::counted) ?: WE_DONT_KNOW

    fun said(posts: Long) = if (posts == 1L) "1 post" else "${counted(posts)} posts"

    /** "126 likes": a number on its own says nothing to someone who hears it. */
    fun said(count: Count, value: Long?): String {
        val name = name(count).lowercase()
        return if (value == null) "$WE_DONT_KNOW the $name" else "${counted(value)} ${if (value == 1L) name.removeSuffix("s") else name}"
    }
    fun compared(value: Long, before: Long) = when {
        value == before -> "Same as before"
        value > before -> "Up from ${counted(before)}"
        else -> "Down from ${counted(before)}"
    }
    /** Only when some posts gave no number. */
    fun outOf(total: Total, counted: Long): String? =
        if (total.value == null || total.from >= counted) null else "From ${counted(total.from)} of ${said(counted)}"
    fun comparison(posts: PostResults.Posts, days: Int): String? = when {
        posts.repeated -> "A repeating post counts once, with its latest numbers, so we can’t compare with the $days days before."
        posts.before == null -> null
        posts.before > 0 -> "Compared with the $days days before. Newer posts have had less time to be seen, so their numbers can still go up."
        else -> "No posts went out in the $days days before, so there’s nothing to compare with yet."
    }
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
    const val WEBSITE_TEXT = "It has parts this app can’t show yet, and they’d be lost here."

    /** Above what was last loaded: "You're offline. Last updated today at 14:05." */
    fun stale(problem: Throwable, from: Instant, now: Instant, zone: ZoneId) =
        "${if (problem is Problem.Offline) OFFLINE else "We couldn’t update this."} Last updated ${at(from, now, zone)}."

    const val OLD_TITLE = "Time for an update"
    const val OLD_TEXT = "This version of the app is too old to work with Kanosena. Update it in the Play Store."
    const val OFF_TITLE = "Not open yet"
    const val OFF_TEXT = "The app isn’t switched on for your account. Everything still works on the website."
    const val STUCK_TITLE = "We can’t open your account"

    // Signing in

    const val WELCOME = "Welcome back"
    const val WHICH_ACCOUNT = "Use the account you made on kanosena.com."
    const val EMAIL = "Email"
    const val PASSWORD = "Password"
    const val SHOW = "Show"
    const val HIDE = "Hide"
    const val SIGN_IN = "Sign in"
    const val CODE_TITLE = "Enter your code"
    const val CODE_TEXT = "Open your authenticator app and type the 6-digit code for Kanosena."
    const val CODE = "Code"
    const val RECOVERY_TITLE = "Enter a recovery code"
    const val RECOVERY_TEXT = "Type one of the codes you saved when you turned on two-step login. Each one works once."
    const val RECOVERY_CODE = "Recovery code"
    const val USE_RECOVERY = "Use a recovery code"
    const val USE_APP_CODE = "Use my authenticator app"
    const val LOST_PHONE = "I’ve lost my phone and my codes"
    const val BACK_TO_SIGN_IN = "Back to sign in"
    const val START_AGAIN = "That took too long. Please sign in again."
    fun turnsOff(at: Instant, now: Instant, zone: ZoneId) = "Two-step login is due to turn off on ${stamp(at, now, zone)}. If you sign in with a code, it stays on."

    /** What an authenticator app shows, however it was typed or pasted. */
    fun isAppCode(typed: String) = typed.filterNot { it.isWhitespace() || it == '-' }.let { it.length == 6 && it.all { digit -> digit in '0'..'9' } }
    const val FORGOTTEN = "Forgotten your password?"

    // Home

    /** "Times are UK time", only while the phone's own clock says something else. */
    fun abroad(now: Instant, zone: ZoneId, phone: ZoneId = ZoneId.systemDefault()) = when {
        zone.rules.getOffset(now) == phone.rules.getOffset(now) -> null
        zone.id == "Europe/London" -> "Times are UK time"
        else -> "Times are for ${zone.id.substringAfterLast('/').replace('_', ' ')}"
    }

    /** By the clock where they are, not where the business is. */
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
    const val KEPT_HERE = "Your words are kept on this phone until a channel is connected."
    const val CONNECTED = "I’ve connected one"
    const val UNFINISHED = "Carry on writing"
    const val CARRY_ON = "Carry on"
    const val THROW_AWAY = "Throw away"
    const val THROW_AWAY_TITLE = "Throw this away?"
    const val THROW_AWAY_TEXT = "The words and photos you haven’t saved will be gone."
    const val UNSURE_SHORT = "We couldn’t confirm it saved."
    const val UNSURE_HOME = "We couldn’t confirm it saved. It’s on Home, where you can try again safely."
    const val ATTENTION = "Needs attention"
    const val RECONNECT = "Needs connecting again"
    const val RECONNECT_TEXT = "Posts can’t go out here until you connect it again on the website."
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

    // Photos into posts

    const val PHOTOS_TITLE = "Turn your photos into posts"
    const val PHOTOS_TEXT = "We write them and schedule them for you."
    const val PHOTOS_TEXT_ASK = "We write them, and you say yes to each."
    const val CHOOSE_PHOTOS = "Choose photos"
    const val MORE_PHOTOS = "Add more photos"
    const val LAST_PHOTOS = "Your last photos"
    fun lastPhotos(waiting: Int) = if (waiting == 0) LAST_PHOTOS else "$LAST_PHOTOS: ${needYou(waiting)}"
    fun photos(count: Int) = if (count == 1) "1 photo" else "$count photos"
    fun onlyFirst(most: Int) = "Only the first $most are used."
    fun forBusiness(name: String) = "For $name"
    fun takeOutPhoto(at: Int, of: Int) = "Take out photo $at of $of"
    fun leftOut(count: Int) = if (count == 1) "1 photo couldn’t be opened, so it’s left out." else "$count photos couldn’t be opened, so they’re left out."
    const val NONE_OPENED = "We couldn’t open any of these photos. Close this and choose them again."
    const val SLOW_PHOTO = "One photo is taking a while to reach this phone."
    const val WITHOUT_IT = "Go on without it"
    const val PHOTO_NOTE = "Anything to add? You can leave this empty."
    const val PHOTO_NOTE_LIKE = "Finished this one on Friday"
    const val PHOTO_WORDS = "A few words about it"
    const val PHOTO_WORDS_OPTIONAL = "A few words about it. You can leave this empty."
    const val ABOUT_LIKE = "We fit kitchens and bathrooms around Hove"
    const val AS_BEFORE = "It goes where your other posts from these photos go."
    const val CHANGE = "Change"
    const val CHANGE_WHY = "The channels and how often"
    const val NO_PHOTO_CHANNEL = "None of your channels can be used for this yet."
    const val CHOOSE_WHERE = "Choose where these go"
    fun wontGo(name: String, why: String) = "These posts won’t go to $name. ${full(why)}"
    fun pace(days: Int) = when (days) {
        1 -> "A post a day"
        2 -> "A post every other day"
        7 -> "A post a week"
        else -> "A post every $days days"
    }
    fun often(days: Int, from: LocalDate?, askAll: Boolean, today: LocalDate) =
        "${pace(days)}, from ${from?.let { shortDay(it, today) } ?: "your next free day"}${if (askAll) ", once you’ve said yes to each" else ""}"
    const val WHERE = "Where"
    const val HOW_OFTEN = "How often"
    const val PEOPLE = "People"
    const val ASK_PEOPLE = "Ask me first when someone’s face can be seen"
    const val ASK_CHILDREN = "We always ask about children."
    const val YOUR_YES = "Your yes"
    const val ASK_ALL = "Ask me before every post"
    const val ASK_ALL_WHY = "Nothing is scheduled until you’ve read it and pressed Schedule."
    fun create(isAnswer: Boolean, askAll: Boolean) = if (isAnswer) "Write my post" else if (askAll) "Create my posts" else "Create and schedule"
    fun afterwards(isAnswer: Boolean, askAll: Boolean) = when {
        isAnswer -> "You’ll read it before it is scheduled."
        askAll -> "You’ll read every post before it is scheduled."
        else -> "Nothing goes out before tomorrow, and you can undo it before then."
    }
    fun gettingReady(ready: Int, of: Int) = "Getting your photos ready, $ready of $of"
    const val KEEP_WRITING = "Keep writing"
    const val PHOTOS_STAY = "Your photos stay in your gallery."
    const val POST_WAITS = "The post keeps waiting for you."
    const val EXAMPLES = "Example posts. No AI looked at these photos, and nothing is published."

    const val SENDING_PHOTOS = "Sending your photos"
    fun sentPhotos(sent: Int, of: Int) = "$sent of $of"
    fun waitingToSend(problem: Problem?) = when (problem) {
        null -> "Keep this open for a moment."
        is Problem.Offline -> "There’s no connection right now. Your photos are safe on this phone, and go by themselves when there’s a signal."
        else -> problem(problem)
    }
    const val WRITING_POSTS = "Writing your posts"
    const val WILL_HEAR = "Back to work. We’ll tell you when they’re ready."
    const val WILL_FIND = "Back to work. You’ll find them on Home when they’re ready."
    const val TELL_ME = "Tell me when they’re ready"
    const val STOP_PHOTOS = "Stop, and schedule nothing"
    const val STOPPING = "Stopping…"

    const val CHANGE_SOMETHING = "Change something"
    const val MAY_STAND = "If your first try did reach us, its posts still stand: see “Your last photos”."
    const val FIRST_STAYS = "Your first try still stands: see “Your last photos”."
    const val PHOTOS_NOT_SENT = "These photos couldn’t be sent. Press the button to start again."
    const val PHOTOS_STILL_HERE = "These photos couldn’t be sent. They’re still on this phone."
    const val PHOTOS_TOO_OLD = "There was no connection for over a day, so nothing was made. Do you still want these posts?"
    const val CHANGES_TOO_OLD = "There was no connection for over a day, so your changes weren’t sent. Do you still want them?"
    const val FINE = "OK"
    const val PHOTO_GONE = "One of your photos isn’t on this phone any more. Press the button to go on without it."
    const val PHOTOS_NOT_YOURS = "These photos were for a business you no longer have access to, so nothing was made. You can use them for another one instead."
    const val ANSWER_NOT_YOURS = "Your answer was for a business you no longer have access to, so nothing was made."
    const val NOT_SENT_TITLE = "Your photos weren’t sent"
    const val NOT_SENT_TEXT = "Open Kanosena to see why."
    fun lost(count: Int) = if (count == 1) "The photo you chose wasn’t kept, because Kanosena was closed too soon. Choose it again."
        else "The $count photos you chose weren’t kept, because Kanosena was closed too soon. Choose them again."
    const val NOT_WAITING = "That one isn’t waiting any more, so nothing new was made."
    const val FULL_PHOTOS = "This phone is full. Make some room, then try again."
    const val SIGN_IN_FOR_PHOTOS = "Sign in first. Your photos are waiting here."
    const val PHOTOS_OFF = "Turning photos into posts isn’t switched on for your account yet."

    fun scheduled(count: Int) = if (count == 1) "1 post is scheduled" else "$count posts are scheduled"
    fun title(result: PhotoResult): String {
        val count = result.count(Fate.SCHEDULED)
        val out = result.goneOut
        return when {
            count > 0 -> scheduled(count)
            out > 0 -> if (out == 1) "1 post has gone out" else "$out posts have gone out"
            result.agreed.isNotEmpty() -> "Nothing is scheduled now"
            result.first.replaces != null -> "This one isn’t scheduled yet"
            result.needsYou.isNotEmpty() -> asks(result)
            else -> "Nothing is scheduled yet"
        }
    }

    /** What the owner is asked for: words, or for some of them only a yes. */
    fun asks(result: PhotoResult): String {
        val what = if (result.needsYou.all { it.post.held?.question == true }) "a quick answer" else "a quick look"
        return if (result.needsYou.size == 1) "1 post needs $what" else "${result.needsYou.size} posts need $what"
    }
    const val NONE_YET = "Nothing is scheduled yet."

    /** The ones that aren't scheduled, each by what became of it. */
    fun others(result: PhotoResult): String? = Fate.entries.mapNotNull { fate ->
        val count = result.count(fate)
        val one = count == 1
        when (fate) {
            Fate.SCHEDULED -> null
            // the title says it
            Fate.SENT -> "$count went out".takeIf { result.count(Fate.SCHEDULED) > 0 }
            Fate.FAILED -> "$count didn’t go out"
            Fate.REFUSED -> "$count couldn’t be scheduled"
            Fate.DRAFT -> if (one) "1 is back in drafts" else "$count are back in drafts"
            Fate.OTHER -> "$count to look at in the calendar"
        }.takeIf { count > 0 }
    }.joinToString().ifEmpty { null }

    /** What was in their note and is in none of the posts. */
    fun unsaid(words: List<String>, anyScheduled: Boolean): String {
        // "2 pm" stays on one line
        val quoted = words.map { "“${it.replace(' ', '\u00a0')}”" }
        val either = if (quoted.size < 2) quoted.joinToString() else "${quoted.dropLast(1).joinToString()} or ${quoted.last()}"
        return "None of these posts mentions $either, which was in your note. If one should, " +
            if (anyScheduled) "change it in your calendar." else "you can change it in your calendar once it’s scheduled."
    }
    fun missedBy(count: Int, why: String) = "${if (count == 1) "1 post isn’t" else "$count posts aren’t"} scheduled $why"
    fun notScheduled(why: String) = "Not scheduled $why"
    fun stillNotScheduled(why: String) = "Still not scheduled $why"
    fun tryThere(places: List<String>) = "Try ${listed(places)} again"
    fun channels(count: Int) = if (count == 1) "1 channel" else "$count channels"
    const val NOT_USED = "Not used"
    const val USE_ANYWAY = "Use it anyway"
    fun needYou(count: Int) = if (count == 1) "1 needs you" else "$count need you"
    fun atTheEnd(count: Int) = "${needYou(count)}, at the end."
    fun on(places: String) = "On $places"
    const val NEEDS_YOU = "Needs you"
    const val WRITING_ANSWER = "Writing the one you told us about"
    const val NOT_SHOWN = "We can’t show this just now. Try again in a moment."
    const val BY_AI = "Written by AI"
    const val READ_IN_FULL = "Read it in full"
    /** With long names there is no room for them on a button. */
    fun readFor(places: List<String>) = "Read the words for ${listed(places)}".takeIf { it.length <= 45 } ?: "Read the words for each"
    const val SHOW_LESS = "Show less"
    const val ADD_WORDS = "Add a few words"
    const val LEAVE_OUT = "Leave it out"
    const val LEAVE_ALL = "Leave them all out"
    const val LEAVE_ALL_TITLE = "Leave out all of these?"
    const val LEAVE_ALL_YES = "Yes, leave them out"
    const val CHANGED_MEANWHILE = "This changed since you opened it, so nothing was left out. Look at it again first."
    const val UNDO_ALL = "Undo all"
    const val UNDO_TITLE = "Take them all off your calendar?"
    const val UNDO_YES = "Yes, undo all"
    const val UNDO_NO = "Keep them"
    fun goneAlready(count: Int) = if (count == 1) "1 post had already gone out." else "$count posts had already gone out."
    const val UNDONE = "Undone"
    const val NOT_ALL_UNDONE = "Not all undone yet"
    fun stillThere(count: Int) =
        (if (count == 1) "1 post is still on your calendar." else "$count posts are still on your calendar.") + " Press the button to try again."
    const val REST_OFF = "The rest are off your calendar."
    const val NOTHING_GOES = "Nothing from these photos will go out."
    const val DIDNT_WORK = "That didn’t work"
    const val OUR_SIDE = "Something went wrong on our side. Nothing was scheduled."
    fun photoAt(at: Int, of: Int) = "Photo $at of $of"
    const val LARGER = "Shows it larger"
    const val PHOTO_FAILED = "This photo didn’t load."
    const val SEE_PHOTOS_FIRST = "You can schedule it once you’ve seen its photos."

    /** Why it isn't scheduled is said elsewhere, together with where it can be tried again. */
    fun placed(channel: PhotoChannel, now: Instant, zone: ZoneId): String {
        val time = channel.date?.let { at(instant(it), now, zone) }.orEmpty()
        return when (channel.state) {
            PlacedState.SCHEDULED -> "Goes out $time"
            PlacedState.SENT -> "Went out $time"
            PlacedState.FAILED -> if (channel.isRefused) "Not scheduled here" else "Didn’t go out $time"
            PlacedState.REMOVED -> "Taken off your calendar"
            PlacedState.DRAFT -> "Back in drafts"
            PlacedState.WAITING -> "Waiting for you"
            PlacedState.UNKNOWN -> "Open it in the calendar"
        }
    }

    /** One line of the last photos: "4 posts, 1 needs you". */
    fun outcome(row: PhotoRow, still: Int = 0) = when (row.state) {
        BatchState.WRITING -> "Writing the posts"
        BatchState.FAILED -> "Nothing was scheduled"
        BatchState.UNDONE -> if (still > 0) NOT_ALL_UNDONE else UNDONE
        else -> listOfNotNull(posts(row.posts).takeIf { row.posts > 0 }, needYou(row.needsYou).takeIf { row.needsYou > 0 })
            .joinToString().ifEmpty { "Nothing left to schedule" }
    }

    // The same batch on Home

    fun phoneCard(batch: PhotoBatch, state: PhotoState): Pair<String, String> {
        val resumed = batch.id in state.resumed
        val count = sentPhotos(batch.sent, batch.photos.size)
        val title = when {
            batch.press == null -> if (batch.refusal == null) "Carry on with your photos" else "Your photos weren’t sent"
            resumed -> "Your photos weren’t all sent yet"
            else -> SENDING_PHOTOS
        }
        val trouble = state.troubles[batch.id]
        return title to when {
            batch.refusal != null -> batch.refusal
            batch.press == null && batch.before != null -> MAY_STAND
            batch.press == null -> "${photos(batch.photos.size)}, nothing scheduled yet."
            trouble != null -> "$count. ${waitingToSend(trouble)}"
            resumed -> "Carrying on now: $count."
            else -> count
        }
    }

    fun writingFrom(photos: Int) = "From ${photos(photos)}. You’ll find them here when they’re ready."

    fun resultCard(result: PhotoResult, remark: String?, now: Instant, zone: ZoneId): Pair<String, String> {
        val failed = result.state == BatchState.FAILED
        val title = when {
            failed -> "Your photos didn’t turn into posts"
            result.planned.isEmpty() && result.needsYou.isNotEmpty() -> asks(result)
            else -> title(result)
        }
        return title to when {
            remark != null -> remark
            failed -> result.first.reason?.let(::shown) ?: "Nothing was scheduled."
            result.planned.isNotEmpty() && (result.needsYou.isNotEmpty() || others(result) != null) ->
                listOfNotNull(others(result), needYou(result.needsYou.size).takeIf { result.needsYou.isNotEmpty() }).joinToString()
            result.planned.isEmpty() && result.needsYou.isEmpty() && result.unused.isNotEmpty() -> "None of these photos was used."
            result.noneYet -> NONE_YET
            else -> result.firstAt?.let { "The first goes out ${at(it, now, zone)}." } ?: "Tap to look at them."
        }
    }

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
    fun daySaid(day: LocalDate, today: LocalDate, posts: List<PostRow>?): String {
        val failed = posts.orEmpty().count { it.state == PostState.ERROR }
        return listOfNotNull(
            // nothing yet while it loads
            dayHeading(day, today), posts?.let { if (it.isEmpty()) "no posts" else posts(it.size) }, if (failed > 0) "$failed didn’t go out" else null,
        ).joinToString(", ")
    }

    fun queue(list: Int) = listOf("Scheduled", ATTENTION, "Drafts", "Sent")[list]
    fun seeAll(count: Int?) = if (count == null) "See all" else "See all $count"
    const val NO_SCHEDULED = "Nothing scheduled"
    const val NO_SCHEDULED_TEXT = "Posts you schedule wait here until they go out."
    const val NO_ATTENTION = "All good"
    const val NO_ATTENTION_TEXT = "Every post in the last 30 days went out."
    const val NO_DRAFTS = "No drafts"
    const val NO_DRAFTS_TEXT = "Save a post as a draft to finish it later."
    const val NO_SENT = "Nothing sent yet"
    const val NO_SENT_TEXT = "Posts show here once they’ve gone out."

    // One post

    const val POST = "Post"
    const val NO_WORDS = "No words"

    /** An unfinished post without any: what there is of it. */
    fun unwritten(draft: Draft): String {
        val count = draft.media.size
        return if (count == 0 || draft.media.any { it.video }) "No words yet" else "${photos(count)}, no words yet"
    }
    const val PHOTO = "Photo"
    const val VIDEO = "Video"
    const val PLAY = "Play"
    const val NO_PICTURE = "A photo didn’t load, so you can’t see the whole post yet."
    const val THEN = "Then, in the same thread"
    const val ALSO_FOR = "Also going to"
    const val A_CHANNEL = "A channel that was removed"
    const val THIS_CHANNEL = "this channel"

    /** "Kanosena Farm Shop on Facebook" */
    fun channel(names: Map<String, String>, identifier: String, label: String) = names[identifier]?.takeIf { it != label }?.let { "$label on $it" } ?: label

    const val EDIT = "Edit"
    const val POST_GONE = "This post isn’t here any more"
    const val POST_GONE_TEXT = "It was changed or deleted since you opened the list."
    const val GO_BACK = "Go back"
    const val MOVE = "Move"
    const val MOVING = "Moving it…"
    const val DELETE = "Delete"
    const val DELETED = "Deleted"
    const val UNSURE_MOVED = "We couldn’t confirm it moved. Check your connection, then look at the calendar before you try again."
    const val UNSURE_DELETED = "We couldn’t confirm it was deleted. Check your connection, then try again."
    const val SCHEDULE = "Schedule"
    const val SCHEDULE_IT = "Schedule it"
    const val POST_NOW = "Post now"
    const val NEW_TIME = "Choose a new time"
    fun connect(name: String) = "Connect $name on the website"
    const val LOOK_AND_APPROVE = "Look and approve"
    const val SEE_RESULTS = "See your results"
    fun moved(to: Instant, now: Instant, zone: ZoneId) = "Moved to ${at(to, now, zone)}"
    const val NOW_TITLE = "Post it now?"
    fun nowText(labels: List<String>) = "It goes out straight away to ${listed(labels)}."
    const val AGAIN_TITLE = "Post it again now?"

    /** It is also marked as failed when the platform's answer was lost, and nothing on the way stops a second one. */
    fun checkFirst(channel: String) = "Check it isn’t on $channel already. If it is, this posts it twice."
    fun againText(reason: String?, channel: String) = listOfNotNull(reason?.ifBlank { null }, checkFirst(channel)).joinToString("\n\n")
    const val DELETE_TITLE = "Delete this post?"
    fun deleteText(label: String, repeats: Boolean, sent: Boolean) = when {
        sent && repeats -> "It won’t go out again on any later date. What has gone out stays on $label."
        sent -> "This only removes it from Kanosena. It stays on $label."
        else -> "It won’t go out to $label${if (repeats) ", now or on any later date" else ""}. You can’t undo this."
    }

    /** "Facebook, Instagram and Threads" */
    fun listed(names: List<String>) = if (names.size < 2) names.joinToString() else names.dropLast(1).joinToString() + " and " + names.last()

    // Choosing a time

    const val NEXT_STEP = "Next"
    const val OTHER_DAY = "Another day"
    const val CHOOSE = "Choose"
    const val ADD_AGAIN = "One of your photos wasn’t ready when the app closed. Add it again."
    const val PAST = "That time has passed."

    // Writing

    const val NEW_POST = "New post"
    const val EDIT_POST = "Edit post"
    const val POST_TO = "Post to"
    const val NO_CHANNEL = "None of your channels can be written for here yet."
    fun othersOnWebsite(labels: List<String>) = "Write for ${listed(labels)} on the website"
    const val WRITE_HERE = "What do you want to say?"
    fun left(room: Room, name: String) = if (room.over) "Too long for $name" else "${number(room.left.toDouble())} left for $name"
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
    const val NO_CAMERA = "There’s no camera app on this phone."
    const val UNREADABLE = "This phone can’t read that file. Try another one."
    const val NOT_UPLOADED = "This didn’t upload."
    const val DESCRIBE = "Describe it"
    const val DESCRIBE_WHY = "For people who can’t see it."
    const val EARLIER = "Earlier"
    const val FURTHER = "Later"
    const val TAKE_OUT = "Take it out"

    /** For a screen reader: "Photo 2 of 3, uploading. A box of apples". */
    fun mediaSaid(video: Boolean, at: Int, of: Int, failed: Boolean, sending: Boolean, alt: String?) =
        "${if (video) VIDEO else PHOTO} $at of $of" +
            (if (failed) ", it didn’t upload" else if (sending) ", uploading" else "") +
            (alt?.takeIf(String::isNotBlank)?.let { ". $it" } ?: "")

    fun chooseA(label: String) = "Choose a ${label.replaceFirstChar(Char::lowercaseChar)}"
    const val NOTHING_TO_CHOOSE = "Nothing to choose from"
    const val WHEN = "When"
    const val NO_TIME_YET = "Finding a free time"
    const val NEXT_FREE = "Next free time"
    const val PICK_TIME = "Pick a time"
    const val START_OVER_TITLE = "Is it really not there?"
    const val START_OVER_TEXT = "Look in Queue and Calendar first. If it did save, this makes a second post."
    const val START_OVER_YES = "It isn’t there"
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
    const val NOT_THIS_TEXT = "It won’t go out, and you can’t undo this."
    const val LATER = "Decide later"
    const val CHANGED_HERE = "This post has just changed. Here is the latest version."
    const val SEEN = "I’ve read it"
    const val ALL_ANSWERED = "All done"
    const val ALL_ANSWERED_TEXT = "Nothing is waiting for your yes."

    // Notifications

    const val NOTICES = "Notifications"
    const val NO_NOTICES = "No news"
    const val NO_NOTICES_TEXT = "We’ll tell you here when a post goes out, or doesn’t."
    /** Without the web addresses in it, and what only led to them. `names` are what the channels are called: the server has `linkedin-page`. */
    fun notice(content: String, names: Map<String, String> = emptyMap()): String {
        // the owner's own words come last, and stay as they are
        val (ours, post) = parts(content)
        return "${named(cleaned(ours), names)} ${readable(post)}".trim()
    }

    private fun cleaned(content: String) =
        shown(
            readable(content.replace(Regex("""(?i)(^|[.!?:]\s+)(?:see(?: them:)?|[^.!?:]*\bhere:)\s*https?://[^\s<"]+"""), "$1"))
                .replace(Regex("""(?i)\s*(?:\bat\s+)?https?://[^\s<"]+"""), "").replace(Regex("""\s+at (?:undefined|null)$"""), "")
                .replace(Regex("\\s+"), " ").trim().replace(Regex(":$"), "."),
        )

    /** What the server says itself, and the owner's own words after that, if there are any. */
    private fun parts(words: String): Pair<String, String> {
        val end = words.indexOf("The post: “").takeIf { it >= 0 } ?: words.length
        return words.take(end) to words.drop(end)
    }

    /** Some of the server's sentences have a channel's own name for itself, as in "posting on linkedin-page". The owner's words after them stay as they are. */
    fun named(words: String, names: Map<String, String>): String {
        val (ours, post) = parts(words)
        return ours.replace(CHANNEL_KIND) { it.groupValues[1] + (names[it.groupValues[2].lowercase()] ?: it.groupValues[2]) } + post
    }
    private val CHANNEL_KIND = Regex("""(?i)\b((?:post|posted|posting|comments|published|sent) (?:on|to) |refresh your )([a-z][a-z-]*)""")
    const val SEE_POST = "See the post"
    const val SEE_PHOTOS = "Look at them"
    const val NEWS = "Tell me when"
    const val NEWS_FAILED = "A post didn’t go out"
    const val NEWS_SENT = "A post went out"
    const val NEWS_OTHER = "Other news"
    const val NEWS_TITLE = "Shall we tell you when it goes out?"
    const val NEWS_TEXT = "And straight away if it doesn’t. You can change this in your account."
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
    const val HELP_FIRST = "Help with your first post"
    const val HELP_PROBLEM = "When a post doesn’t go out"
    const val PRIVACY = "Privacy"
    const val TERMS = "Terms"
    const val SOURCE = "Source code"
    const val DELETE_ACCOUNT = "Delete my account"
    fun version(name: String) = "Version $name"
    const val SIGN_OUT = "Sign out"
    const val SIGN_OUT_TITLE = "Sign out?"
    const val SIGN_OUT_TEXT = "Your scheduled posts still go out. Unfinished posts stay on this phone."
}
