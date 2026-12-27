package com.kanosena.app

import android.app.Application
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import com.kanosena.app.core.Business
import com.kanosena.app.core.Captions
import com.kanosena.app.core.Channel
import com.kanosena.app.core.Draft
import com.kanosena.app.core.DraftMedia
import com.kanosena.app.core.Media
import com.kanosena.app.core.Notices
import com.kanosena.app.core.Performance
import com.kanosena.app.core.PhoneInfo
import com.kanosena.app.core.PostGroup
import com.kanosena.app.core.PostPage
import com.kanosena.app.core.PostRow
import com.kanosena.app.core.Problem
import com.kanosena.app.core.SaveAs
import com.kanosena.app.core.Saved
import com.kanosena.app.core.Saver
import com.kanosena.app.core.Waiting
import com.kanosena.app.core.Words
import com.kanosena.app.core.channelLabels
import com.kanosena.app.core.draftOf
import com.kanosena.app.core.homeRange
import com.kanosena.app.core.monthDays
import com.kanosena.app.core.olderThan
import com.kanosena.app.core.range
import com.kanosena.app.core.startOver
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

enum class Stage { Opening, SignedOut, Ready, Old, Off, Stuck }

enum class Tab { Home, Calendar, Queue, Results }

enum class Queue(val state: String?) { Scheduled("scheduled"), Attention(null), Drafts("draft"), Sent("published") }

/** A page above the tabs. */
sealed interface Page {
    data class Post(val group: String) : Page
    data object Write : Page
    data class Approve(val group: String?) : Page
    data object Notices : Page
    data object Account : Page
}

@Serializable
data class Opened(
    val email: String,
    val businesses: List<Business>,
    val business: Business,
    val phone: PhoneInfo,
    val channels: List<Channel>,
)

data class Sending(val progress: Float = 0f, val failed: Boolean = false)

class AppModel(application: Application) : AndroidViewModel(application) {
    private val app = application as KanosenaApp
    val api get() = app.api
    val choices get() = app.choices
    val zone: ZoneId get() = ZoneId.systemDefault()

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
    var unread by mutableStateOf(0)
        private set

    /** Said once at the bottom of the screen. */
    var said by mutableStateOf<String?>(null)
    var look by mutableStateOf(choices.look)
        private set

    var tab by mutableStateOf(Tab.Home)
    var queue by mutableStateOf(Queue.Scheduled)
    var day by mutableStateOf<LocalDate>(LocalDate.now())
    val pages = mutableStateListOf<Page>()

    /** Goes up after every change, so that open screens load again. */
    var changes by mutableStateOf(0)
        private set

    init {
        open()
        app.scope.launch { app.arrived.collect { changed() } }
    }

    // Opening and signing in

    fun open() {
        if (app.vault.token == null) {
            stage = Stage.SignedOut
            return
        }
        if (stage != Stage.Ready) stage = Stage.Opening
        app.scope.launch {
            try {
                ready(load())
                refreshPush()
            } catch (it: Problem.SignedOut) {
                forget()
            } catch (it: Problem.NotYours) {
                app.vault.choose(null)
                open()
            } catch (it: Problem) {
                problem = it
                val before = withContext(Dispatchers.IO) { app.kept.load("opened", Opened.serializer()) }?.value
                if (stage != Stage.Ready) if (it is Problem.Offline && before != null) ready(before) else stage = Stage.Stuck
            }
        }
    }

    private suspend fun load(): Opened? = coroutineScope {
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
        Opened(user.await().email, businesses, business, phone, api.channels())
    }

    private suspend fun ready(now: Opened?) {
        if (now == null) return
        if (boards?.business != now.business.id) boards = Boards(now.business.id)
        opened = now
        labels = channelLabels(now.channels, now.phone.names)
        problem = null
        stage = Stage.Ready
        withContext(Dispatchers.IO) {
            app.kept.save("opened", Opened.serializer(), now)
            val drafts = app.drafts.all()
            if (writing == null) app.uploads.tidy(drafts.flatMap { it.media }.mapNotNull { it.file }.toSet())
        }
        readUnfinished()
    }

    suspend fun signIn(email: String, password: String): String? = try {
        app.vault.signIn(api.signIn(email, password))
        stage = Stage.Opening
        open()
        null
    } catch (it: Problem) {
        Words.problem(it)
    }

    /** The unfinished posts stay on the phone for the next time. */
    private fun forget() {
        app.vault.signOut()
        app.kept.clear()
        opened = null
        boards = null
        pages.clear()
        tab = Tab.Home
        writing = null
        stage = Stage.SignedOut
    }

    fun signOut() {
        app.scope.launch {
            try {
                Push.token()?.let { api.stopNotifications(it) }
            } catch (it: Problem) {
                if (it !is Problem.SignedOut) {
                    // otherwise this phone would go on telling them about the business
                    said = Words.SIGN_OUT_ONLINE
                    return@launch
                }
            }
            forget()
        }
    }

    fun switchTo(business: Business) {
        app.vault.choose(business.id)
        pages.clear()
        tab = Tab.Home
        opened = null
        stage = Stage.Opening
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
            is Problem.NotYours -> { said = Words.problem(it); app.vault.choose(null); open() }
            else -> said = Words.problem(it)
        }
    }

    fun changed() {
        changes++
    }

    suspend fun refresh(board: Board<*>) {
        board.refresh()?.let(::failed)
    }

    suspend fun refreshChannels() {
        try {
            val channels = api.channels()
            opened = opened?.copy(channels = channels)
            labels = channelLabels(channels, opened?.phone?.names.orEmpty())
        } catch (it: Problem.SignedOut) {
            failed(it)
        } catch (_: Problem) {
            // the ones we have stay
        }
        try {
            unread = api.unread()
        } catch (_: Problem) {
        }
    }

    /** What is sent there is never a real post. */
    fun isTest(identifier: String) = opened?.phone?.about(identifier)?.test == true

    fun channel(id: String) = opened?.channels?.firstOrNull { it.id == id }
    fun label(id: String) = channel(id)?.let { Words.channel(opened?.phone?.names.orEmpty(), it.identifier, labels[id] ?: it.name) } ?: Words.A_CHANNEL
    fun kind(id: String) = channel(id)?.let { opened?.phone?.names?.get(it.identifier) } ?: Words.THIS_CHANNEL

    // Lists

    inner class Boards(val business: String) {
        val home = Board(app.kept, "$business home", HomeData.serializer()) {
            coroutineScope {
                val (from, to) = homeRange(Instant.now())
                val calendar = async { api.calendar(from, to) }
                // both can be switched off for a business
                val waiting = async { optional<Waiting> { api.waiting() } }
                val captions = async { optional<Captions> { api.captions() } }
                HomeData(calendar.await(), waiting.await(), captions.await())
            }
        }
        val lists = Queue.entries.filter { it.state != null }.associateWith { list ->
            Board(app.kept, "$business ${list.state}", PostPage.serializer()) { api.posts(list.state!!, 0) }
        }
        val notices = Board(app.kept, "$business notices", Notices.serializer()) { api.notices().also { unread = 0 } }
        val performance = Board(app.kept, "$business results", Performance.serializer()) { api.performance() }
        private val months = mutableMapOf<YearMonth, Board<List<PostRow>>>()

        fun month(month: YearMonth) = months.getOrPut(month) {
            Board(app.kept, "$business $month", ListSerializer(PostRow.serializer())) {
                val days = monthDays(month)
                val (from, to) = range(days.first(), days.last(), zone)
                api.calendar(from, to)
            }
        }
    }

    private suspend fun <T> optional(load: suspend () -> T): T? = try {
        load()
    } catch (it: Problem) {
        if (it is Problem.Told || it is Problem.Broken) null else throw it
    }

    // Pages

    fun go(page: Page) {
        pages += page
    }

    fun back() {
        pages.removeLastOrNull()
    }

    fun arrivedFrom(type: String, business: String?) {
        val now = opened
        if (now != null && business != null && business != now.business.id) {
            val other = now.businesses.firstOrNull { it.id == business } ?: return
            switchTo(other)
        } else pages.clear()
        when (type) {
            "success" -> { tab = Tab.Queue; queue = Queue.Sent }
            "fail" -> { tab = Tab.Queue; queue = Queue.Attention }
            else -> go(Page.Notices)
        }
    }

    // Changing posts

    suspend fun load(group: String): PostGroup = api.post(group)

    fun move(post: PostRow, to: Instant, done: () -> Unit = {}) = act(done) {
        api.move(post, to)
        Words.moved(to, Instant.now(), zone)
    }

    fun delete(group: String, done: () -> Unit = {}) = act(done) {
        api.delete(group)
        Words.DELETED
    }

    private fun act(done: () -> Unit, work: suspend () -> String) {
        app.scope.launch {
            try {
                said = work()
                done()
            } catch (it: Problem) {
                failed(it)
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

    // one after the other, so the newest words are always the last ones written
    private val disk = Dispatchers.IO.limitedParallelism(1)

    private suspend fun readUnfinished() {
        val all = withContext(Dispatchers.IO) { app.drafts.all() }
        unfinished = all.filter { it.business == opened?.business?.id && it.id != writing?.id && (!it.isEmpty || it.unsure != null) }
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
                channels = last.ifEmpty { possible.singleOrNull()?.let(::listOf).orEmpty() },
                at = time?.toEpochMilli(),
                nextFree = time == null,
            )
        )
    }

    /** False when this post has to be changed on the website. */
    fun edit(post: PostGroup): Boolean {
        val business = opened?.business?.id ?: return false
        val draft = draftOf(post, business) ?: return false
        // changes that were begun before, unless the post itself has moved on since
        val begun = unfinished.firstOrNull { it.editing?.group == post.group && it.editing?.version == post.version && !it.asIs }
        if (begun == null) untouched = draft
        resume(begun ?: draft)
        return true
    }

    fun resume(draft: Draft) {
        writing = draft
        go(Page.Write)
        draft.media.filter { it.uploaded == null && it.file != null }.forEach(::upload)
        if (draft.nextFree) findTime()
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
            writing?.takeIf { it.id == draft.id }?.let(app.drafts::keep)
        }
    }

    /** Back from the editor: the words stay on the phone. */
    fun leaveWriting() {
        val draft = writing
        writing = null
        back()
        app.scope.launch {
            if (draft != null) withContext(disk) { if ((draft.isEmpty && draft.unsure == null) || draft == untouched) app.drafts.remove(draft) else app.drafts.keep(draft) }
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
        app.scope.launch {
            val draft = writing ?: return@launch
            try {
                val time = api.freeTime(draft.channels.singleOrNull())
                change { if (it.id == draft.id && it.nextFree) it.copy(at = time.toEpochMilli()) else it }
            } catch (it: Problem) {
                // the owner can still pick one
                if (it is Problem.SignedOut) failed(it)
            }
        }
    }

    fun forCamera(video: Boolean) = app.uploads.forCamera(video)

    fun add(from: List<Uri>) {
        val id = writing?.id ?: return
        for (uri in from) app.scope.launch {
            val item = try {
                app.uploads.prepare(uri)
            } catch (it: CancellationException) {
                throw it
            } catch (_: Exception) {
                said = Words.UNREADABLE
                return@launch
            }
            if (writing?.id != id) return@launch
            change { it.copy(media = it.media + item) }
            upload(item)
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
        if (uploads[item.key]?.isActive == true) return
        sending[item.key] = Sending()
        uploads[item.key] = app.scope.launch {
            try {
                val sent = app.uploads.send(api, item) { part -> app.scope.launch { sending[item.key]?.let { sending[item.key] = it.copy(progress = part) } } }
                change { draft -> draft.copy(media = draft.media.map { if (it.key == item.key) it.copy(uploaded = sent) else it }) }
                sending.remove(item.key)
            } catch (it: CancellationException) {
                sending.remove(item.key)
                throw it
            } catch (it: Exception) {
                sending[item.key] = Sending(failed = true)
                if (it is Problem) failed(it) else said = Words.UNREADABLE
            }
        }
    }

    fun drop(item: DraftMedia) {
        uploads.remove(item.key)?.cancel()
        change { draft -> draft.copy(media = draft.media.filter { it.key != item.key }) }
    }

    fun startOver() {
        writing?.let { set(it.startOver()) }
    }

    /** Saves what is being written. Gives why it didn't, or null when it did. */
    fun save(kind: SaveAs, done: (Saved) -> Unit = {}) {
        val draft = writing ?: return
        save(draft, kind) { after, result ->
            when {
                result != Saved.Yes -> writing = after
                // a saved post has a new address, so the page under this one is out of date
                draft.editing != null -> pages.clear()
                else -> back()
            }
            done(result)
        }
    }

    /** Also for a post that is approved, tried again or posted now as it is. */
    fun save(draft: Draft, kind: SaveAs, done: (Draft, Saved) -> Unit) {
        val now = opened ?: return
        // never into another business than the one it was written for
        if (saving || draft.business != now.business.id) return
        saving = true
        app.scope.launch {
            val saver = Saver(api) { withContext(disk) { app.drafts.keep(it) } }
            val (after, result) = try {
                saver.save(draft, kind, now.channels, now.phone)
            } finally {
                saving = false
            }
            if (result == Saved.Yes) {
                if (writing?.id == draft.id) writing = null
                withContext(disk) { app.drafts.remove(draft) }
                if (draft.editing == null) choices.usedChannels(draft.business, draft.channels)
                val sent = draft.unsure?.kind ?: kind
                said = Words.saved(sent, draft.time, Instant.now(), zone)
                // the first scheduled post is when news about it means something
                if (sent == SaveAs.SCHEDULE && !choices.asked && canNotify && !Push.allowed(app)) offerNews = true
                sentNow++
            }
            done(after, result)
            if ((result as? Saved.No)?.signedOut == true || (result as? Saved.Unsure)?.signedOut == true) failed(Problem.SignedOut())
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
