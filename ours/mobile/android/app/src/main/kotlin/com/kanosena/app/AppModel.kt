package com.kanosena.app

import android.app.Application
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.kanosena.app.core.Api
import com.kanosena.app.core.Business
import com.kanosena.app.core.Captions
import com.kanosena.app.core.Channel
import com.kanosena.app.core.Draft
import com.kanosena.app.core.DraftMedia
import com.kanosena.app.core.Media
import com.kanosena.app.core.Names
import com.kanosena.app.core.Metric
import com.kanosena.app.core.Notices
import com.kanosena.app.core.Owner
import com.kanosena.app.core.Performance
import com.kanosena.app.core.PhoneInfo
import com.kanosena.app.core.PhotoSetup
import com.kanosena.app.core.PhotoState
import com.kanosena.app.core.PostGroup
import com.kanosena.app.core.PostPage
import com.kanosena.app.core.PostRow
import com.kanosena.app.core.PostState
import com.kanosena.app.core.Problem
import com.kanosena.app.core.ResultsFeed
import com.kanosena.app.core.ResultsStatus
import com.kanosena.app.core.SaveAs
import com.kanosena.app.core.Saved
import com.kanosena.app.core.Saver
import com.kanosena.app.core.SignedIn
import com.kanosena.app.core.Spot
import com.kanosena.app.core.Ticket
import com.kanosena.app.core.Waiting
import com.kanosena.app.core.Words
import com.kanosena.app.core.channelLabels
import com.kanosena.app.core.channelTitles
import com.kanosena.app.core.day
import com.kanosena.app.core.draftOf
import com.kanosena.app.core.homeRange
import com.kanosena.app.core.monthDays
import com.kanosena.app.core.olderThan
import com.kanosena.app.core.moved
import com.kanosena.app.core.optional
import com.kanosena.app.core.range
import com.kanosena.app.core.saved
import com.kanosena.app.core.settled
import com.kanosena.app.core.startOver
import com.kanosena.app.core.without
import com.kanosena.app.core.zoneOf
import java.io.File
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

enum class Stage { Opening, SignedOut, Ready, Old, Off, Stuck }

enum class Tab { Home, Calendar, Queue, Results }

enum class Queue(val state: String?, val holds: PostState?) {
    Scheduled("scheduled", PostState.QUEUE), Attention(null, null), Drafts("draft", PostState.DRAFT), Sent("published", PostState.PUBLISHED)
}

/** A page above the tabs. */
sealed interface Page {
    data class Post(val group: String) : Page
    data object Write : Page
    data class Approve(val group: String?) : Page
    data object Notices : Page
    data object Account : Page

    /** Photos on this phone, on their way to becoming posts. */
    data class Batch(val id: String, val remark: String? = null) : Page

    /** What became of them, as the server knows it. */
    data class Photos(val id: String) : Page
    data object LastPhotos : Page
}

@Serializable
data class Opened(
    val email: String,
    val businesses: List<Business>,
    val business: Business,
    val phone: PhoneInfo,
    val channels: List<Channel>,
    val person: String = "",
    /** The time zone they chose on the website. */
    val chosen: String? = null,
) {
    val zone: ZoneId? get() = zoneOf(chosen, phone.timezone)
}

data class Sending(val progress: Float = 0f, val failed: Boolean = false)

class AppModel(application: Application) : AndroidViewModel(application) {
    private val app = application as KanosenaApp

    /** The server under the business on the screen, whatever is being opened meanwhile. */
    val api get() = boards?.api ?: app.api
    val choices get() = app.choices

    /** What the channels are called where photos become posts. `also` has some that may be gone from the business. */
    fun names(state: PhotoState, also: List<Spot> = emptyList()) = Names(opened?.phone?.names.orEmpty(), state.setup?.channels.orEmpty() + also)
    val photos get() = app.photos

    /** The time zone the business works in, wherever the phone is: the same as on the website. */
    val zone: ZoneId get() = opened?.zone ?: ZoneId.systemDefault()

    var stage by mutableStateOf(Stage.Opening)
        private set
    var problem by mutableStateOf<Problem?>(null)
        private set
    var opened by mutableStateOf<Opened?>(null)
        private set
    var boards by mutableStateOf<Boards?>(null)
        private set
    var labels by mutableStateOf<Map<String, String>>(emptyMap())
        private set
    private var titles by mutableStateOf<Map<String, String>>(emptyMap())
    var unread by mutableStateOf(0)
        private set

    /** Said once at the bottom of the screen. */
    var said by mutableStateOf<String?>(null)
    var look by mutableStateOf(choices.look)
        private set

    var tab by mutableStateOf(Tab.Home)
    /** Goes up when the tab they are on is pressed again: its list goes back to the top. */
    var toTop by mutableStateOf(0)
    var queue by mutableStateOf(Queue.Scheduled)
    var day by mutableStateOf<LocalDate>(LocalDate.now())
    val pages = mutableStateListOf<Page>()

    /** Goes up after every change, so that open screens load again. */
    var changes by mutableStateOf(0)
        private set

    init {
        app.unlock()
        open()
        photos.changed = ::changed
        viewModelScope.launch { app.arrived.collect { changed() } }
    }

    // Opening and signing in

    /** Only the last one counts: an older one could put one business's name above another's posts. */
    private var opening: Job? = null

    /** What waited for a business to be on the screen, being done for the one that is. */
    private var begun: Job? = null

    fun open() {
        opening?.cancel()
        begun?.cancel()
        if (app.vault.token == null) {
            stage = Stage.SignedOut
            return
        }
        if (stage != Stage.Ready) stage = Stage.Opening
        opening = app.scope.launch {
            // what was there last time is on the screen while the server is asked.
            // Only the business the server is asked about: never one name above another's posts
            val before = if (stage == Stage.Ready) null
            else withContext(Dispatchers.IO) { app.kept.load("opened", Opened.serializer()) }?.value?.takeIf { it.business.id == app.vault.business }
            // anything pressed meanwhile is sent once the server has said who this is
            val answer = CompletableDeferred<Problem?>()
            var no: Problem? = Problem.Offline()
            app.api.held.until(answer)
            if (before != null) {
                tidy()
                show(before)
                begun = app.scope.launch { begin() }
            }
            try {
                val now = load()
                // the business on the screen isn't theirs any more, and they have another
                val moved = before != null && now != null && now.business.id != before.business.id
                if (moved) {
                    begun?.cancelAndJoin()
                    answer.complete(Problem.NotYours())
                    leave()
                }
                if (now != null) no = null
                answer.complete(no)
                if (now != null) ready(now, isFirst = before == null || moved)
                refreshPush()
            } catch (it: Problem.SignedOut) {
                no = it
                begun?.cancel()
                answer.complete(no)
                forget()
            } catch (it: Problem.NotYours) {
                no = it
                begun?.cancel()
                answer.complete(no)
                lost()
            } catch (it: Problem) {
                // what was there last time stays, or what came since
                if (before == null) {
                    problem = it
                    if (stage != Stage.Ready) stage = Stage.Stuck
                }
                no = it
            } finally {
                answer.complete(no)
                // nobody has said yet who this is: the next thing that is sent asks first
                if (no == null || stage != Stage.Ready) app.api.held.free(answer)
            }
        }
    }

    private suspend fun load(): Opened? = coroutineScope {
        val api = app.api
        val phone = api.phone()
        if (!phone.on) {
            stage = Stage.Off
            return@coroutineScope null
        }
        if (olderThan(BuildConfig.VERSION_NAME, phone.oldest)) {
            stage = Stage.Old
            return@coroutineScope null
        }
        val user = async { api.user() }
        val businesses = api.businesses()
        val wanted = app.vault.business ?: user.await().orgId
        val business = businesses.firstOrNull { it.id == wanted } ?: businesses.firstOrNull() ?: throw Problem.Broken(200)
        app.vault.choose(business.id)
        Opened(user.await().email, businesses, business, phone, api.under(business.id).channels(), user.await().id, user.await().timezoneName)
    }

    private fun show(now: Opened) {
        val before = zone
        opened = now
        if (zone != before) day = LocalDate.now(zone)
        if (boards?.business != now.business.id || zone != before) boards = Boards(now.business.id)
        labels = channelLabels(now.channels, now.phone.names)
        titles = channelTitles(now.channels, now.phone.names)
        problem = null
        if (now.person.isNotEmpty()) photos.open(Owner(now.person, now.business, now.businesses.size > 1, now.zone?.id), api)
        stage = Stage.Ready
    }

    private suspend fun ready(now: Opened, isFirst: Boolean) {
        if (isFirst) tidy()
        show(now)
        keep(now)
        if (isFirst) begin()
    }

    private suspend fun keep(now: Opened) = withContext(Dispatchers.IO) { app.kept.save("opened", Opened.serializer(), now) }

    /** Before anything can be pressed: a photo that is just being made ready isn't in any draft yet. */
    private suspend fun tidy() = withContext(Dispatchers.IO) {
        if (writing != null || sending.isNotEmpty()) return@withContext
        val drafts = app.drafts.all()
        if (writing == null && sending.isEmpty()) app.uploads.tidy(drafts.flatMap { it.media }.mapNotNull { it.file }.toSet() + listOfNotNull(choices.camera?.substringAfter(' ')))
    }

    /** What was waiting for a business to be on the screen. */
    private suspend fun begin() {
        readUnfinished()
        fromCamera()
        takeShared()
        showNews()
    }

    /** Waiting for a code. In memory only: when the system closes the app, it starts from the password again. */
    var ticket by mutableStateOf<Ticket?>(null)
        private set
    var signingIn by mutableStateOf(false)
        private set

    /** What went wrong, if anything did. */
    var notSignedIn by mutableStateOf<String?>(null)
        private set

    fun signIn(email: String, password: String) = signIn {
        when (val answer = app.api.signIn(email, password)) {
            is SignedIn.Session -> enter(answer.token)
            is SignedIn.Code -> ticket = answer.ticket
        }
    }

    fun signIn(code: String) = signIn { ticket?.let { enter(app.api.signIn(it, code)) } }

    // here and not on the screen: turning the phone halfway would lose the answer, and a recovery code works only once
    private fun signIn(ask: suspend () -> Unit) {
        if (signingIn) return
        signingIn = true
        notSignedIn = null
        viewModelScope.launch {
            try {
                ask()
            } catch (it: Problem) {
                if (it is Problem.Over) ticket = null
                notSignedIn = Words.problem(it)
            } finally {
                signingIn = false
            }
        }
    }

    /** They are typing it again. */
    fun signInAgain() {
        notSignedIn = null
    }

    fun backToPassword() {
        ticket = null
        notSignedIn = null
    }

    private fun enter(token: String) {
        // the one before couldn't be read, and this may be someone else
        if (app.vault.isShut) app.signedOut()
        app.vault.signIn(token)
        ticket = null
        choices.leaving = false
        stage = Stage.Opening
        open()
    }

    /** The unfinished posts stay on the phone for the next time. */
    private fun forget() {
        opening?.cancel()
        begun?.cancel()
        putAway()
        app.signedOut()
        opened = null
        boards = null
        pages.clear()
        tab = Tab.Home
        stage = Stage.SignedOut
    }

    /** That business isn't theirs any more: back to one that is, and nothing of the old one stays on screen. */
    private fun lost() {
        opening?.cancel()
        app.vault.choose(null)
        leave()
        open()
    }

    private fun leave() {
        putAway()
        pages.clear()
        tab = Tab.Home
        opened = null
        boards = null
        stage = Stage.Opening
    }

    fun signOut() {
        app.scope.launch {
            try {
                Push.token()?.let { api.stopNotifications(it) }
            } catch (it: Problem) {
                // otherwise this phone would go on telling them about the business
                if (it !is Problem.SignedOut) choices.leaving = true
            }
            forget()
        }
    }

    fun switchTo(business: Business) {
        app.vault.choose(business.id)
        leave()
        open()
    }

    fun look(to: String) {
        choices.look = to
        look = to
    }

    /** For anything a screen asks the server: a session that ended is handled here. */
    fun failed(it: Problem) {
        when (it) {
            is Problem.SignedOut -> { said = Words.problem(it); forget() }
            is Problem.NotYours -> { said = Words.problem(it); lost() }
            else -> said = Words.problem(it)
        }
    }

    /** For work that went on while the owner may have opened another business: that one isn't lost. */
    private fun failed(it: Problem, business: String?) {
        if (it is Problem.NotYours && business != opened?.business?.id) said = Words.problem(it) else failed(it)
    }

    fun changed() {
        changes++
    }

    private var today: LocalDate? = null

    /** The app goes out of sight. */
    fun left() {
        today = LocalDate.now(zone)
    }

    /** Back again. The calendar goes along with the day. */
    fun returned() {
        if (day == today) day = LocalDate.now(zone)
        today = null
        catchUp()
    }

    /** Everything may be old, and another time zone may have been chosen on the website. */
    private fun catchUp() {
        changed()
        val now = opened ?: return
        viewModelScope.launch {
            val chosen = try { app.api.user().timezoneName } catch (_: Problem) { return@launch }
            // someone else, or another business, meanwhile
            opened?.takeIf { it.person == now.person && it.chosen != chosen }?.copy(chosen = chosen)?.let {
                show(it)
                keep(it)
            }
        }
    }

    suspend fun refresh(board: Board<*>) {
        val wasOffline = board.problem is Problem.Offline
        board.refresh()?.let(::failed)
        // the signal is back: the rest may be old too
        if (wasOffline && board.problem == null) catchUp()
    }

    suspend fun refreshChannels() {
        val api = api
        val business = opened?.business?.id
        try {
            val channels = api.channels()
            if (opened?.business?.id != business) return
            opened = opened?.copy(channels = channels)
            labels = channelLabels(channels, opened?.phone?.names.orEmpty())
            titles = channelTitles(channels, opened?.phone?.names.orEmpty())
        } catch (it: Problem.SignedOut) {
            failed(it)
        } catch (_: Problem) {
            // the ones we have stay
        }
        try {
            val count = api.unread()
            if (opened?.business?.id == business) unread = count
        } catch (_: Problem) {
        }
    }

    /** What is sent there is never a real post. */
    fun isTest(identifier: String) = opened?.phone?.about(identifier)?.test == true

    fun channel(id: String) = opened?.channels?.firstOrNull { it.id == id }
    fun label(id: String) = titles[id] ?: Words.A_CHANNEL
    fun fullLabel(id: String) = channel(id)?.let { Words.channel(opened?.phone?.names.orEmpty(), it.identifier, labels[id] ?: it.name) } ?: Words.A_CHANNEL
    fun kind(id: String) = channel(id)?.let { opened?.phone?.names?.get(it.identifier) } ?: Words.THIS_CHANNEL

    // Lists

    inner class Boards(val business: String) {
        val api = app.api.under(business)
        val home: Board<HomeData> = Board(app.kept, "$business home", HomeData.serializer()) {
            coroutineScope {
                val before = home.value
                val (from, to) = homeRange(Instant.now())
                val calendar = async { api.calendar(from, to) }
                // both can be switched off for a business
                val waiting = async { optional(before?.waiting) { api.waiting() } }
                val captions = async { optional(before?.captions) { api.captions() } }
                HomeData(calendar.await(), waiting.await(), captions.await())
            }
        }
        val lists = Queue.entries.filter { it.state != null }.associateWith { list ->
            Board(app.kept, "$business ${list.state}", PostPage.serializer()) { api.posts(list.state!!, 0) }
        }
        val notices = Board(app.kept, "$business notices", Notices.serializer()) { api.notices().also { unread = 0 } }
        val resultsStatus = Board(app.kept, "$business post results", ResultsStatus.serializer()) { api.resultsStatus() }
        val postResults = ResultsFeed(api::postResults)
        val performance = Board(app.kept, "$business results", Performance.serializer()) { api.performance() }
        private val months = mutableMapOf<YearMonth, Board<List<PostRow>>>()
        private val numbers = mutableMapOf<String, Board<List<Metric>>>()

        /** One channel's own numbers over so many days. */
        fun numbers(channel: String, days: Int) = numbers.getOrPut("$channel $days") {
            Board(app.kept, "$business numbers $channel $days", ListSerializer(Metric.serializer())) { api.results(channel, days) }
        }

        /** Why a post didn't go out, in the server's words for owners: only the lists have them. */
        fun reason(group: String) = (home.value?.calendar.orEmpty() + months.values.flatMap { it.value.orEmpty() }).firstOrNull { it.group == group }?.error?.let { Words.named(Words.shown(it), opened?.phone?.names.orEmpty()) }

        /** A post as the lists have it. */
        fun row(which: (PostRow) -> Boolean) = (home.value?.calendar.orEmpty() + lists.values.flatMap { it.value?.posts.orEmpty() } + months.values.flatMap { it.value.orEmpty() })
            .firstOrNull(which)

        /**
         * The server has just moved, saved or deleted this post (then `post` is
         * null): the lists take a while to load again on a slow connection.
         */
        fun settled(id: String, post: PostRow?) {
            home.change { it.copy(calendar = it.calendar.settled(id, post), waiting = it.waiting?.without(id)) }
            lists.forEach { (queue, list) -> list.change { it.settled(id, post?.takeIf { now -> now.state == queue.holds }) } }
            months.forEach { (month, board) -> board.change { it.settled(id, post?.takeIf { now -> now.day(zone) in monthDays(month) }) } }
        }

        fun month(month: YearMonth) = months.getOrPut(month) {
            Board(app.kept, "$business $month", ListSerializer(PostRow.serializer())) {
                val days = monthDays(month)
                val (from, to) = range(days.first(), days.last(), zone)
                api.calendar(from, to)
            }
        }
    }

    // Pages

    fun go(page: Page) {
        pages += page
    }

    fun back() {
        pages.removeLastOrNull()
    }

    /** For work that ended after a while: the owner may be somewhere else by now. */
    fun close(page: Page) {
        pages.remove(page)
    }

    fun arrivedFrom(type: String, business: String?, photos: String? = null) {
        val now = opened
        // the app has only just been opened: it opens with this business
        if (now == null && business != null && business != app.vault.business) {
            app.vault.choose(business)
            if (stage != Stage.SignedOut) open()
        }
        if (now != null && business != null && business != now.business.id) {
            val other = now.businesses.firstOrNull { it.id == business } ?: return
            switchTo(other)
        } else {
            putAway()
            pages.clear()
        }
        if (photos != null) {
            tab = Tab.Home
            photosWanted = photos to business
            if (opened != null) app.scope.launch { showNews() }
        } else when (type) {
            "success" -> { tab = Tab.Queue; queue = Queue.Sent }
            "fail" -> { tab = Tab.Queue; queue = Queue.Attention }
            // Home shows them, with why
            Push.NOT_SENT -> tab = Tab.Home
            else -> {
                newsWanted = true
                if (opened != null) app.scope.launch { showNews() }
            }
        }
    }

    // Photos into posts

    /** Shared from another app, and not yet with the business they are for. */
    var waitingPhotos by mutableStateOf<List<Uri>>(emptyList())
        private set

    /** Straight to the sheet, or after signing in. */
    fun share(from: List<Uri>) {
        waitingPhotos = from
        if (stage == Stage.Ready && opened != null) app.scope.launch { takeShared() }
    }

    private suspend fun takeShared() {
        if (waitingPhotos.isEmpty()) return
        // what was known last time will do, and the question goes on behind it
        if (photos.state.value.setup == null) {
            val asked = app.scope.launch { photos.loadSetup() }
            val known = app.scope.launch { photos.state.first { it.setup?.on == true } }
            select {
                asked.onJoin { }
                known.onJoin { }
            }
            known.cancel()
        }
        // two may have waited for that
        val from = waitingPhotos.ifEmpty { return }
        waitingPhotos = emptyList()
        val state = photos.state.value
        // anything else that went wrong is told in the sheet, with the photos safe in it
        if (state.setup?.on == false || (state.setup == null && (state.setupProblem as? Problem.Broken)?.status == 404)) {
            said = Words.PHOTOS_OFF
            return
        }
        putAway()
        pages.clear()
        choosePhotos(from)
    }

    /** Copied to this phone at once: another app may take them back. */
    fun choosePhotos(from: List<Uri>) {
        val most = photos.state.value.setup?.most ?: PhotoSetup().most
        val id = photos.begin(from.take(most).map(::copying)) ?: return
        go(Page.Batch(id, Words.onlyFirst(most).takeIf { from.size > most }))
    }

    fun addPhotos(from: List<Uri>, to: String) = photos.add(from.map(::copying), to)

    private fun copying(photo: Uri): suspend (File) -> Unit = { to -> app.uploads.fetch(photo, to) }

    /** The server has them: from now on it is about what it made of them. */
    fun lead(from: Page.Batch, result: String) {
        val to = Page.Photos(result)
        pages.remove(to)
        val at = pages.indexOf(from)
        if (at >= 0) pages[at] = to
    }

    /** Goes on when the owner leaves the screen. */
    fun act(photos: String, what: String, done: () -> Unit) {
        app.scope.launch {
            this@AppModel.photos.act(photos, what)
            done()
        }
    }

    // tapped when the app wasn't ready yet
    private var newsWanted = false
    /** These photos, and whose they are. */
    private var photosWanted: Pair<String, String?>? = null

    /** "Your posts are ready" doesn't say which: it is the newest one that wasn't looked at. */
    private suspend fun showNews() {
        photosWanted?.let { (batch, business) ->
            photosWanted = null
            // not one of theirs any more: nothing of it to show
            if (pages.isEmpty() && (business == null || business == opened?.business?.id)) go(Page.Photos(batch))
            return
        }
        if (!newsWanted) return
        newsWanted = false
        withTimeoutOrNull(6_000) { photos.refresh() }
        if (pages.isNotEmpty()) return
        val new = photos.state.value.news.firstOrNull()
        go(if (new == null) Page.Notices else Page.Photos(new))
    }

    // Changing posts

    suspend fun load(group: String): PostGroup = api.post(group, boards?.row { it.group == group })

    fun move(post: PostRow, to: Instant, done: () -> Unit = {}) = act(done, api, Words.UNSURE_MOVED) {
        said = Words.MOVING
        it.move(post, to)
        settled(it, post.id, post.moved(to))
        Words.moved(to, Instant.now(), zone)
    }

    fun delete(post: PostRow, done: () -> Unit = {}) = act(done, api, Words.UNSURE_DELETED) {
        it.delete(post)
        settled(it, post.id, null)
        Words.DELETED
    }

    private fun settled(api: Api, id: String, post: PostRow?) {
        // unless they went to another business meanwhile
        boards?.takeIf { it.api === api }?.settled(id, post)
    }

    /** A post is being moved or deleted. */
    var acting by mutableStateOf(false)
        private set

    /** `unsure`: what to say when no answer came, because it may have worked. */
    private fun act(done: () -> Unit, api: Api, unsure: String, work: suspend (Api) -> String) {
        val business = opened?.business?.id
        acting = true
        app.scope.launch {
            try {
                said = work(api)
                done()
            } catch (it: Problem) {
                if (it is Problem.Offline) said = unsure else failed(it, business)
            } finally {
                acting = false
            }
            changed()
        }
    }

    // Writing

    var writing by mutableStateOf<Draft?>(null)
        private set
    var unfinished by mutableStateOf<List<Draft>>(emptyList())
        private set
    var saving by mutableStateOf(false)
        private set

    /** A saved post as it was opened: looking at it isn't unfinished work. */
    private var untouched: Draft? = null
    val sending = mutableStateMapOf<String, Sending>()
    private val uploads = mutableMapOf<String, Job>()
    private var savingId: String? = null

    // one at a time: a few large photos at once is more than a phone has room for
    private val preparing = Mutex()

    // one after the other, so the newest words are always the last ones written
    private val disk = Dispatchers.IO.limitedParallelism(1)

    private val me get() = opened?.person?.ifEmpty { null }

    private suspend fun readUnfinished() {
        val all = withContext(Dispatchers.IO) { app.drafts.all() }
        unfinished = all.filter { it.business == opened?.business?.id && (it.person == null || it.person == me) && it.id != writing?.id && it.id != savingId && (!it.isEmpty || it.unsure != null) }
    }

    /** A new post, for the channels used last. With only one that works it is already picked. */
    fun write(on: LocalDate? = null) {
        val now = opened ?: return
        val possible = now.channels.filter { it.works && now.phone.about(it.identifier) != null }.map { it.id }
        val last = choices.lastChannels(now.business.id).filter { it in possible }
        val time = on?.atTime(9, 0)?.atZone(zone)?.toInstant()?.takeIf { it > Instant.now() }
        resume(
            Draft(
                business = now.business.id,
                person = me,
                channels = last.ifEmpty { possible.singleOrNull()?.let(::listOf).orEmpty() },
                at = time?.toEpochMilli(),
                nextFree = time == null,
            )
        )
    }

    /** False when this post has to be changed on the website. */
    fun edit(post: PostGroup): Boolean {
        val business = opened?.business?.id ?: return false
        val draft = draftOf(post, business)?.copy(person = me) ?: return false
        // changes that were begun before, unless the post itself has moved on since
        val begun = unfinished.firstOrNull { it.editing?.group == post.group && it.editing?.version == post.version && !it.asIs }
        if (begun == null) untouched = draft
        // the server's check of a waiting post belongs to this sign-in
        resume(begun?.copy(editing = draft.editing) ?: draft)
        return true
    }

    fun resume(from: Draft) {
        val works = opened?.channels.orEmpty().filter { it.works }.map { it.id }
        val draft = if (from.unsure != null) from else from.copy(
            // a photo the phone was still making ready when the app was closed
            media = from.media.filter { it.file != null || it.uploaded != null || it.key in sending },
            channels = if (from.editing == null) from.channels.filter { it in works } else from.channels,
        )
        if (draft.media.size < from.media.size) said = Words.ADD_AGAIN
        writing = draft
        go(Page.Write)
        draft.media.filter { it.uploaded == null && it.file != null }.forEach(::upload)
        if (draft.nextFree && draft.unsure == null) findTime()
    }

    fun change(to: (Draft) -> Draft) {
        val draft = writing ?: return
        // a save that may have worked can only be sent again as it was
        if (draft.unsure != null || saving) return
        set(to(draft))
    }

    private fun set(draft: Draft) {
        writing = draft
        app.scope.launch(disk) {
            // only the newest words, however fast they come
            writing?.takeIf { it.id == draft.id }?.let(::keep)
        }
    }

    private fun keep(draft: Draft) {
        try {
            app.drafts.keep(draft)
        } catch (_: IOException) {
            app.scope.launch { said = Words.FULL }
        }
    }

    /** Changes a draft whether it is open or not. */
    private suspend fun update(id: String, to: (Draft) -> Draft) {
        val draft = writing
        if (draft?.id == id) return set(to(draft))
        withContext(disk) { app.drafts.all().firstOrNull { it.id == id }?.let { keep(to(it)) } }
        readUnfinished()
    }

    /** Back from the editor: the words stay on the phone. */
    fun leaveWriting() = putAway()

    private fun putAway() {
        val draft = writing ?: return
        writing = null
        close(Page.Write)
        draft.media.forEach { uploads.remove(it.key)?.cancel() }
        app.scope.launch {
            // a save on its way has written down what it needs, and this copy is older
            if (savingId != draft.id) withContext(disk) {
                if ((draft.isEmpty && draft.unsure == null) || draft == untouched) app.drafts.remove(draft) else keep(draft)
            }
            readUnfinished()
        }
    }

    fun discard(draft: Draft) {
        if (writing?.id == draft.id) {
            writing = null
            // the page under it may show a post that has changed since
            if (draft.editing == null) back() else pages.clear()
        }
        draft.media.forEach { uploads.remove(it.key)?.cancel() }
        app.scope.launch {
            withContext(disk) { app.drafts.remove(draft) }
            readUnfinished()
        }
    }

    fun findTime() {
        finding?.cancel()
        finding = app.scope.launch {
            val draft = writing ?: return@launch
            val business = opened?.business?.id
            noTime = null
            try {
                val time = api.freeTime(draft.channels.singleOrNull())
                change { if (it.id == draft.id && it.nextFree) it.copy(at = time.toEpochMilli()) else it }
            } catch (it: Problem) {
                // the owner can still pick one
                noTime = it
                if (it is Problem.SignedOut) failed(it, business)
            }
        }
    }

    private var finding: Job? = null

    /** Why the server gave no time. */
    private var noTime: Problem? = null

    /** An answer can take a minute, so not while one may still come. And a server that said no isn't asked over and over. */
    fun findTimeAgain() {
        if (finding?.isActive != true && (noTime == null || noTime is Problem.Offline)) findTime()
    }

    /**
     * Where the camera app writes. It can push this app out of memory, so what
     * it is for is written down, and picked up when the app opens again.
     */
    fun forCamera(video: Boolean): File? {
        val draft = writing ?: return null
        set(draft)
        return app.uploads.forCamera(video).also { choices.camera = "${draft.id} ${it.path}" }
    }

    fun fromCamera() {
        val (id, path) = choices.camera?.split(' ', limit = 2) ?: return
        choices.camera = null
        if (File(path).length() > 0) add(listOf(Uri.fromFile(File(path))), id)
    }

    /** In the order they were chosen. Until one is ready it holds its place, so the post can't go out without it. */
    fun add(from: List<Uri>, id: String? = writing?.id) {
        if (id == null) return
        val items = from.map { it to DraftMedia(video = app.uploads.isVideo(it)) }
        items.forEach { (_, item) -> sending[item.key] = Sending() }
        app.scope.launch {
            update(id) { it.copy(media = it.media + items.map { (_, item) -> item }) }
            for ((uri, item) in items) preparing.withLock {
                val file = try {
                    app.uploads.prepare(uri, item.video)
                } catch (it: CancellationException) {
                    throw it
                } catch (_: Exception) {
                    null
                } catch (_: OutOfMemoryError) {
                    null
                }
                sending.remove(item.key)
                if (file == null) said = Words.UNREADABLE
                val ready = item.copy(file = file?.path)
                update(id) { draft -> draft.copy(media = draft.media.mapNotNull { if (it.key != item.key) it else ready.takeIf { file != null } }) }
                if (file != null && writing?.media?.any { it.key == item.key } == true) upload(ready)
            }
        }
    }

    fun addSaved(items: List<Media>) = change { draft ->
        draft.copy(media = draft.media + items.map { item ->
            DraftMedia(
                video = item.isVideo,
                uploaded = JsonObject(buildMap {
                    put("id", JsonPrimitive(item.id))
                    put("path", JsonPrimitive(item.path))
                    item.alt?.let { put("alt", JsonPrimitive(it)) }
                    item.thumbnail?.let { put("thumbnail", JsonPrimitive(it)) }
                }),
            )
        })
    }

    fun upload(item: DraftMedia) {
        val id = writing?.id ?: return
        val business = opened?.business?.id
        val api = api
        if (uploads[item.key]?.isActive == true) return
        sending[item.key] = Sending()
        uploads[item.key] = app.scope.launch {
            try {
                val sent = app.uploads.send(api, item) { part -> app.scope.launch { sending[item.key]?.let { sending[item.key] = it.copy(progress = part) } } }
                update(id) { draft -> draft.copy(media = draft.media.map { if (it.key == item.key) it.copy(uploaded = sent) else it }) }
                sending.remove(item.key)
            } catch (it: CancellationException) {
                sending.remove(item.key)
                throw it
            } catch (it: IOException) {
                sending[item.key] = Sending(failed = true)
                if (it is Problem) failed(it, business) else said = Words.UNREADABLE
            }
        }
    }

    fun drop(item: DraftMedia) {
        uploads.remove(item.key)?.cancel()
        sending.remove(item.key)
        change { draft -> draft.copy(media = draft.media.filter { it.key != item.key }) }
    }

    fun startOver() {
        val draft = writing ?: return
        // an approval or "Post now" had nothing of its own: the post is still where it was
        if (draft.asIs) discard(draft) else set(draft.startOver())
    }

    /** Saves what is being written, and leaves the editor when it did. */
    fun save(kind: SaveAs, done: (Saved) -> Unit = {}) {
        val draft = writing ?: return
        save(draft, kind) { done(it) }
    }

    /** Also for a post that is approved, tried again or posted now as it is. */
    fun save(post: Draft, kind: SaveAs, done: (Saved) -> Unit) {
        val draft = post.copy(person = post.person ?: me)
        val api = api
        val now = opened ?: return
        // never into another business than the one it was written for
        if (saving || draft.business != now.business.id || draft.business != app.vault.business) return
        saving = true
        savingId = draft.id
        app.scope.launch {
            val saver = Saver(api) { kept ->
                withContext(disk) { app.drafts.keep(kept) }
                // from here on it may be saved: leaving the editor mustn't lose the ids
                if (writing?.id == kept.id) writing = kept
            }
            val (after, result) = try {
                // it may first wait for the server to say who this is, and they may leave the editor meanwhile
                if (!draft.asIs) withContext(disk) { keep(draft) }
                saver.save(draft, kind, now.channels, now.phone)
            } finally {
                saving = false
                savingId = null
            }
            val here = writing?.id == draft.id
            when (result) {
                is Saved.Yes -> {
                    if (here) writing = null
                    if (here) close(Page.Write)
                    // a saved post has a new address, so the page under the editor is out of date
                    draft.editing?.let { close(Page.Post(it.group)) }
                    withContext(disk) { app.drafts.remove(draft) }
                    if (draft.editing == null) choices.usedChannels(draft.business, draft.channels)
                    val sent = draft.unsure?.kind ?: kind
                    // one that repeats is on several days, and one that waits for the owner stays where it is
                    draft.editing?.takeIf { result.waiting == false && (it.repeatsEvery ?: 0) == 0 }?.let { old ->
                        val id = old.parts.first().id
                        settled(api, id, after.unsure?.let { boards?.row { row -> row.id == id }?.saved(it, old) })
                    }
                    // saved by an earlier press, and that answer doesn't say whether it waits for the owner
                    val waiting = result.waiting ?: if (sent == SaveAs.DRAFT) null else try {
                        api.signOff().holds(draft.editing?.parts?.first()?.id).takeIf { it }
                    } catch (_: Problem) {
                        null
                    }
                    said = Words.saved(sent, waiting, draft.time, Instant.now(), zone)
                    // the first scheduled post is when news about it means something
                    if (sent == SaveAs.SCHEDULE && waiting != true && !choices.asked && canNotify && !Push.allowed(app)) offerNews = true
                    sentNow++
                }
                is Saved.No -> {
                    // an approval or "Post now" had nothing of its own to keep
                    if (draft.asIs) {
                        withContext(disk) { app.drafts.remove(draft) }
                        if (here) {
                            writing = null
                            close(Page.Write)
                        }
                    } else if (here) writing = after
                    if (!here || draft.asIs) said = Words.notSaved(result, ::label)
                    if (result.signedOut) failed(Problem.SignedOut())
                }
                is Saved.Unsure -> {
                    if (here) writing = after else said = Words.UNSURE_HOME
                    if (result.signedOut) failed(Problem.SignedOut())
                }
            }
            done(result)
            readUnfinished()
            changed()
        }
    }

    /** A small buzz for each save. */
    var sentNow by mutableStateOf(0)
        private set

    // Notifications

    val canNotify get() = Push.built && opened?.phone?.notifications?.android == true
    var offerNews by mutableStateOf(false)

    fun refreshPush() {
        if (canNotify && Push.allowed(app)) app.scope.launch { Push.token()?.let(app::tokenChanged) }
    }
}
