package com.kanosena.app.core

import java.io.File
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.job
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch

/**
 * Turns photos into posts: makes them ready, sends them one by one, asks for
 * the posts exactly once and follows them until they are written. Goes on by
 * itself after the owner pressed the button, also when the app was closed.
 * Everything here happens on the one thread of `scope`.
 */
class PhotoDesk(
    private val store: PhotoStore,
    private val scope: CoroutineScope,
    /** Makes a copy that every channel takes. Fails when it can't be read. */
    private val redraw: suspend (from: File, to: File) -> Unit,
    private val patience: Long = 20_000,
    private val now: () -> Instant = Instant::now,
    private val pause: suspend (Long) -> Unit = { delay(it) },
) {
    private val shown = MutableStateFlow(PhotoState())
    val state: StateFlow<PhotoState> = shown.asStateFlow()
    private val here get() = shown.value

    /** Posts were made, moved or taken away. */
    var changed: () -> Unit = {}

    /** The owner said yes to something: it has to arrive, also when the app is closed. */
    var pressed: () -> Unit = {}

    private var api: Api? = null
    private val loads = mutableMapOf<String, suspend (File) -> Unit>()
    private val work = mutableMapOf<String, Job>()
    private var watch: Job? = null

    // Whose

    /**
     * Another person or business shows nothing of the one before. What was
     * already pressed for another business of the same person is still sent.
     */
    fun open(owner: Owner, api: Api) {
        this.api = api
        val before = here.owner
        if (owner.person != before?.person) {
            stop()
            shown.value = PhotoState()
        } else if (owner.business.id != before.business.id) {
            shown.update { PhotoState(batches = it.batches, troubles = it.troubles, leftOut = it.leftOut, slow = it.slow, resumed = it.resumed) }
        }
        shown.update { it.copy(owner = owner) }
        store.owner = owner
    }

    /** After a restart in the background, before anyone looks. */
    fun reopen(api: Api) {
        if (here.owner == null) store.owner?.let { open(it, api) }
    }

    fun close() {
        stop()
        api = null
        shown.value = PhotoState()
        store.forgetAccount()
    }

    private fun stop() {
        work.values.forEach(Job::cancel)
        work.clear()
        watch?.cancel()
        watch = null
        loads.clear()
    }

    /** The server under the business a batch was made for, and only while the person who made it is the one signed in. */
    private fun api(batch: PhotoBatch): Api? = api?.takeIf { here.owner?.person == batch.person && it.isSignedIn }?.under(batch.business)

    /** The server under the business that is open. */
    private fun api(): Api? = here.owner?.let { api?.under(it.business.id) }

    // What there is

    /** Reads what is on the phone, goes on with it, and asks the server for the rest. */
    suspend fun refresh() {
        carryOn()
        loadSetup()
        val owner = here.owner ?: return
        val api = api() ?: return
        for (row in here.setup?.batches ?: return) {
            if (row.state == BatchState.UNDONE || here.answers[row.id]?.state == row.state) continue
            if (row.state == BatchState.WRITING || store.isNews(row, owner)) fetch(here.root(row.id), api)
        }
        for (batch in here.batches.filter { it.landed && it.business == owner.business.id }) {
            batch.press?.id?.let { if (it !in here.answers) fetch(it, api) }
        }
        follow()
    }

    suspend fun loadSetup() {
        val owner = here.owner ?: return
        if (here.setup == null) store.setup(owner)?.let { kept -> shown.update { it.copy(setup = kept) } }
        val result = try {
            Result.success((api() ?: return).photoSetup())
        } catch (it: Problem) {
            Result.failure(it)
        }
        if (here.owner?.business != owner.business) return
        result.onSuccess { new ->
            shown.update { it.copy(setup = new, setupProblem = null) }
            store.keep(new, owner)
        }.onFailure { problem ->
            // a server that has never heard of it
            val gone = problem is Problem.Broken && problem.status == 404
            shown.update { it.copy(setupProblem = problem as Problem, setup = it.setup.takeUnless { gone }) }
        }
    }

    /** The batch, and those that answer its questions with it. */
    private suspend fun fetch(id: String, api: Api) {
        val business = here.owner?.business?.id
        try {
            val top = api.photoPosts(id)
            if (top == null) {
                here.batches.filter { it.landed && it.press?.id == id }.forEach { forget(it.id) }
                return
            }
            val found = mutableListOf(top)
            var next = 0
            while (next < found.size) {
                for (again in found[next].again) if (found.none { it.id == again }) {
                    try {
                        api.photoPosts(again)?.let(found::add)
                    } catch (_: Problem) {
                        // the first one is shown without it for now
                    }
                }
                next++
            }
            if (here.owner?.business?.id == business) found.forEach(::keep)
        } catch (_: Problem) {
            // what we have stays, and it is asked again
        }
    }

    private fun keep(answer: PhotoAnswer) {
        val owner = here.owner ?: return
        val before = here.answers[answer.id]?.state
        val top = here.root(answer.id)
        shown.update { it.copy(answers = it.answers + (answer.id to answer)) }
        if (answer.state == BatchState.UNDONE) shown.update { state ->
            // those that answered it were undone with it
            state.copy(news = state.news - answer.id, answers = state.answers.filter { (id, other) ->
                id == answer.id || other.state == BatchState.UNDONE || state.root(id) != answer.id
            })
        }
        val finished = setOf(BatchState.DONE, BatchState.FAILED)
        if (answer.state !in finished || before in finished) return
        val isNew = top !in here.news && !store.wasLooked(answer.id, owner)
        if (isNew) shown.update { it.copy(news = listOf(top) + it.news) }
        if (before == BatchState.WRITING || isNew) changed()
    }

    /** It was on the screen: Home needn't mention it any more. */
    fun look(id: String) {
        val owner = here.owner ?: return
        val result = here.result(id) ?: return
        for (answer in result.answers.filter { it.state != BatchState.WRITING }) {
            store.look(answer.id, owner)
            if (answer.state != BatchState.FAILED) here.batchOf(answer.id)?.let { forget(it.id) }
        }
        if (result.state != BatchState.WRITING && id in here.news) shown.update { it.copy(news = it.news - id) }
    }

    // Making one

    /** A new batch, on the phone from its first photo. Each one writes itself to the file it is given. */
    fun begin(photos: List<suspend (File) -> Unit>): String? {
        val owner = here.owner ?: return null
        if (photos.isEmpty()) return null
        val batch = PhotoBatch(owner.person, owner.business.id, photos = photos.map { load ->
            PhotoBatch.Photo().also { loads[it.id] = load }
        })
        return add(batch)
    }

    /** The same photos again, for a post that was held back or a batch that didn't work. They are with the server already. */
    fun beginAgain(photos: List<Media>, note: String = "", channels: List<String>? = null, replaces: PhotoBatch.Place? = null, question: String? = null): String? {
        val owner = here.owner ?: return null
        if (photos.isEmpty()) return null
        return add(PhotoBatch(
            owner.person, owner.business.id, photos = photos.map { PhotoBatch.Photo(uploaded = it) },
            note = note, channels = channels, replaces = replaces, question = question,
        ))
    }

    private fun add(batch: PhotoBatch): String {
        shown.update { it.copy(batches = it.batches + batch) }
        try {
            store.keep(batch)
        } catch (_: IOException) {
            trouble(batch.id, Problem.Full())
        }
        start(batch.id)
        return batch.id
    }

    /** Changes what the owner can still change. After the button was pressed that is nothing. */
    fun change(id: String, to: (PhotoBatch) -> PhotoBatch) {
        if (here.batch(id)?.press == null) write(id) { to(it).copy(refusal = null) }
    }

    fun remove(photo: String, id: String) {
        val gone = here.batch(id)?.takeIf { it.press == null }?.photos?.firstOrNull { it.id == photo } ?: return
        loads.remove(photo)
        change(id) { batch -> batch.copy(photos = batch.photos.filter { it.id != photo }) }
        listOfNotNull(gone.source, gone.file).forEach { store.drop(it, id) }
    }

    /** The rest goes on without the photo that doesn't come. */
    fun goOnWithoutSlow(id: String) {
        val photo = here.slow[id] ?: return
        shown.update { it.copy(slow = it.slow - id) }
        if (here.batch(id)?.press != null) return
        work.remove(id)?.cancel()
        remove(photo, id)
        if (here.batch(id)?.photos?.isNotEmpty() == true) start(id)
    }

    fun throwAway(id: String) {
        if (here.batch(id)?.press == null) forget(id)
    }

    private fun forget(id: String) {
        work.remove(id)?.cancel()
        here.batch(id)?.photos?.forEach { loads.remove(it.id) }
        shown.update { state ->
            state.copy(
                batches = state.batches.filter { it.id != id }, troubles = state.troubles - id, leftOut = state.leftOut - id,
                slow = state.slow - id, resumed = state.resumed - id,
            )
        }
        store.remove(id)
    }

    /** On the phone first, and only then on the screen. False when there is no room for it. */
    private fun write(id: String, to: (PhotoBatch) -> PhotoBatch): Boolean {
        val old = here.batch(id) ?: return false
        val new = to(old)
        if (new == old) return true
        try {
            store.keep(new)
        } catch (_: IOException) {
            trouble(id, Problem.Full())
            return false
        }
        shown.update { state -> state.copy(batches = state.batches.map { if (it.id == id) new else it }) }
        return true
    }

    private fun trouble(id: String, problem: Problem?) = shown.update { it.copy(troubles = if (problem == null) it.troubles - id else it.troubles + (id to problem)) }

    /**
     * The owner's yes. Only ever called by their own press: what they saw is
     * fixed and written down before anything is asked of the server.
     */
    fun press(id: String) {
        val state = here
        val batch = state.batch(id) ?: return
        if (batch.press != null || state.missing(batch) != null) return
        // an answer goes where the first batch went, unless the owner chose otherwise
        val isAnswer = batch.replaces != null
        val press = PhotoBatch.Press(
            id = UUID.randomUUID().toString(), at = now().toEpochMilli(), zone = ZoneId.systemDefault().id, about = state.about(batch)?.trim(),
            channels = if (isAnswer && batch.channels == null) null else state.channels(batch),
            everyDays = if (isAnswer) batch.everyDays else state.everyDays(batch),
            askPeople = if (isAnswer) batch.askPeople else state.askPeople(batch),
        )
        if (!write(id) { it.copy(press = press, refusal = null) }) return
        pressed()
        start(id)
    }

    // Sending

    /** Everything on this phone that isn't finished yet. */
    fun carryOn() {
        val owner = here.owner ?: return
        val new = store.all(owner.person).filter { here.batch(it.id) == null }
        shown.update { state -> state.copy(batches = state.batches + new, resumed = state.resumed + new.filter { it.press != null && !it.landed }.map { it.id }) }
        for (batch in here.batches.filter { it.id !in work }) {
            // a photo that never got here is gone
            if (batch.press == null) {
                val left = batch.photos.filter { it.source != null || it.isReady || it.id in loads }
                if (left.isEmpty()) {
                    forget(batch.id)
                    continue
                }
                write(batch.id) { it.copy(photos = left) }
            }
            if (!batch.landed) start(batch.id)
            else if (now().toEpochMilli() - batch.made > 7 * LONGEST_WAIT) forget(batch.id)
        }
    }

    fun tryAgain(id: String) {
        work.remove(id)?.cancel()
        start(id)
    }

    /** There is a connection again: no reason to wait any longer. */
    fun hurry() = here.troubles.filterValues { it is Problem.Offline }.keys.forEach(::tryAgain)

    /** Waits until nothing more is being sent. */
    suspend fun finishWork() {
        while (work.isNotEmpty()) work.values.toList().joinAll()
    }

    /** What there is to show of a photo: our copy, or the one the server has. */
    fun picture(photo: PhotoBatch.Photo, id: String): Any? = (photo.file ?: photo.source)?.let { store.file(it, id) } ?: photo.uploaded?.path

    private fun start(id: String) {
        if (id in work) return
        trouble(id, null)
        val job = scope.launch(start = CoroutineStart.LAZY) {
            run(id)
            if (work[id] === currentCoroutineContext().job) work.remove(id)
        }
        work[id] = job
        job.start()
    }

    private suspend fun run(id: String) {
        var wait = 2_000L
        while (true) {
            val batch = here.batch(id)?.takeUnless { it.landed } ?: return
            try {
                val raw = batch.photos.firstOrNull { !it.isReady }
                if (raw != null) prepare(raw, id)
                else {
                    val api = api(batch) ?: return
                    val photo = batch.photos.firstOrNull { it.uploaded == null }
                    if (photo != null) upload(photo, id, api)
                    else if (batch.press == null) return
                    else ask(batch, api)
                }
                currentCoroutineContext().ensureActive()
                trouble(id, null)
                wait = 2_000
                if (here.batch(id)?.let { it.press == null && it.refusal != null } == true) return
            } catch (problem: Problem) {
                currentCoroutineContext().ensureActive()
                if (here.batch(id) == null) return
                if (problem is Problem.Told && here.batch(id)?.press != null) return refuse(id, Words.problem(problem))
                trouble(id, problem)
                if (problem is Problem.Told || problem is Problem.SignedOut || problem is Problem.NotYours || problem is Problem.Full) return
                pause(if (problem is Problem.TooMany) 60_000 else wait)
                wait = (wait * 2).coerceAtMost(15_000)
            }
        }
    }

    private suspend fun prepare(photo: PhotoBatch.Photo, id: String) {
        fun isWanted() = here.batch(id)?.photos?.any { it.id == photo.id } == true
        try {
            var source = photo.source
            if (source == null) {
                source = "in-${photo.id}"
                fetchPhoto(photo.id, id, store.file("$source.part", id))
                if (!isWanted()) return
                if (!store.file("$source.part", id).renameTo(store.file(source, id))) throw IOException("Couldn't keep the photo")
                if (!write(photo.id, id) { it.copy(source = source) }) throw Problem.Full()
            }
            val name = "${photo.id}.jpg"
            redraw(store.file(source, id), store.file(name, id))
            loads.remove(photo.id)
            if (!isWanted()) return store.drop(name, id)
            if (!write(photo.id, id) { it.copy(file = name, source = null) }) throw Problem.Full()
            store.drop(source, id)
        } catch (it: CancellationException) {
            throw it
        } catch (_: IOException) {
            if (store.isFull()) throw Problem.Full()
            // the rest can go without it, and the screen says so
            if (!isWanted()) return
            remove(photo.id, id)
            shown.update { it.copy(leftOut = it.leftOut + (id to (it.leftOut[id] ?: 0) + 1)) }
        }
    }

    /** A photo may still have to come from the owner's cloud. Nothing waits for it once it was left out. */
    private suspend fun fetchPhoto(photo: String, id: String, to: File) {
        val load = loads[photo] ?: throw IOException("The photo is gone")
        val late = scope.launch {
            delay(patience)
            if (here.batch(id)?.press == null) shown.update { it.copy(slow = it.slow + (id to photo)) }
        }
        val coming = scope.async {
            try {
                Result.success(load(to))
            } catch (it: IOException) {
                Result.failure(it)
            }
        }
        try {
            coming.await().getOrThrow()
        } finally {
            coming.cancel()
            late.cancel()
            if (here.slow[id] == photo) shown.update { it.copy(slow = it.slow - id) }
        }
    }

    private suspend fun upload(photo: PhotoBatch.Photo, id: String, api: Api) {
        val file = store.file(checkNotNull(photo.file), id)
        val saved = api.upload(file.name, "image/jpeg", file.length(), {}) { file.inputStream() }
        write(photo.id, id) { it.copy(uploaded = json.decodeFromJsonElement(Media.serializer(), saved)) }
    }

    private fun write(photo: String, id: String, to: (PhotoBatch.Photo) -> PhotoBatch.Photo) =
        write(id) { batch -> batch.copy(photos = batch.photos.map { if (it.id == photo) to(it) else it }) }

    /**
     * Asks for the posts. The server makes one batch for one id, however often
     * it hears it, and the id is written down before it is first used.
     */
    private suspend fun ask(batch: PhotoBatch, api: Api) {
        val press = batch.press ?: return
        val isOld = now().toEpochMilli() - press.at > LONGEST_WAIT
        if (press.tried || isOld) {
            api.photoPosts(press.id)?.let { return land(batch.id, it) }
            if (isOld) return refuse(batch.id, Words.PHOTOS_TOO_OLD)
        }
        if (!write(batch.id) { it.copy(press = press.copy(tried = true)) }) throw Problem.Full()
        val answer = api.makePosts(batch.body())
        val words = answer.message
        when {
            // one that broke off half way is no answer: it is asked for again
            answer.ok -> land(batch.id, api.photoAnswer(answer))
            answer.signedOut -> throw Problem.SignedOut()
            answer.notYours -> throw Problem.NotYours()
            answer.status == 409 || (answer.status == 404 && batch.replaces != null) -> {
                // someone has this id already: show it, or let the owner start again
                api.photoPosts(press.id)?.let { return land(batch.id, it) }
                if (batch.replaces == null) return refuse(batch.id, Words.PHOTOS_NOT_SENT)
                if (api.photoPosts(batch.replaces.batch) == null) return refuse(batch.id, Words.PHOTOS_STILL_HERE)
                giveBack(batch, batch.replaces.batch, words)
            }
            answer.status == 408 || answer.status == 425 -> throw Problem.Broken(answer.status)
            answer.status in 400..499 -> {
                // a photo the server no longer has goes up again
                if (answer.status == 400) write(batch.id) { old -> old.copy(photos = old.photos.map { if (it.file != null) it.copy(uploaded = null) else it }) }
                refuse(batch.id, words.takeIf { answer.status != 404 } ?: Words.PHOTOS_STILL_HERE)
            }
            // with a reason nothing was made, and trying by itself won't help
            answer.status == 503 && words != null -> {
                api.photoPosts(press.id)?.let { return land(batch.id, it) }
                refuse(batch.id, words)
            }
            else -> throw Problem.Broken(answer.status)
        }
    }

    /** The post it was for isn't waiting any more and nothing was made: back to the first batch, as it is now. */
    private fun giveBack(batch: PhotoBatch, first: String, words: String?) {
        val top = here.root(first)
        if (batch.business == here.owner?.business?.id) {
            shown.update { it.copy(
                remarks = it.remarks + (top to (words ?: Words.NOT_WAITING)), led = it.led + (batch.id to top),
                news = if (top in it.news) it.news else listOf(top) + it.news,
            ) }
            scope.launch { api()?.let { fetch(top, it) } }
        }
        forget(batch.id)
    }

    /** A real no. It is the owner's again, and pressing once more is a new yes with a new id. */
    private fun refuse(id: String, words: String) {
        write(id) { it.copy(press = null, refusal = words) }
        shown.update { it.copy(resumed = it.resumed - id) }
    }

    private fun land(id: String, answer: PhotoAnswer) {
        val batch = here.batch(id) ?: return
        write(id) { old -> old.copy(landed = true, photos = old.photos.map { it.copy(file = null) }) }
        batch.photos.mapNotNull { it.file }.forEach { store.drop(it, id) }
        shown.update { it.copy(resumed = it.resumed - id) }
        if (batch.business != here.owner?.business?.id) return
        // it takes the place of the post it is about
        batch.replaces?.let { place ->
            here.answers[place.batch]?.let { first ->
                val now = first.copy(posts = first.posts.filter { it.key != place.post }, again = (first.again + answer.id).distinct())
                shown.update { it.copy(answers = it.answers + (first.id to now)) }
            }
        }
        keep(answer)
        val top = here.root(answer.id)
        shown.update { it.copy(led = it.led + (id to top), remarks = it.remarks - top) }
        if (top != answer.id) scope.launch { api()?.let { fetch(top, it) } }
        follow()
    }

    // Following what is being written

    private fun follow() {
        if (watch != null || here.writing.isEmpty()) return
        val job = scope.launch(start = CoroutineStart.LAZY) {
            var wait = 3_000L
            while (here.writing.isNotEmpty()) {
                pause(wait)
                val owner = here.owner
                for (answer in here.writing) if (here.owner == owner) api()?.let { fetch(answer.id, it) }
                wait = (wait + 500).coerceAtMost(10_000)
            }
            watch = null
        }
        watch = job
        job.start()
    }

    // After

    /** Undoes it, or decides about one post. When it didn't work, the result says why. */
    suspend fun act(id: String, what: String) {
        val api = api() ?: return
        val top = here.root(id)
        shown.update { it.copy(remarks = it.remarks - top) }
        try {
            val answer = api.decide(id, what)
            // the calendar wouldn't let go of all of it, and says so
            if (answer.status == 503) answer.message?.let { throw Problem.Told(it) }
            // the answer is the batch as it is now; without one, ask
            val now = try {
                api.photoAnswer(answer)
            } catch (it: Problem.Broken) {
                if (!answer.ok) throw it
                null
            }
            if (now != null) keep(now) else fetch(id, api)
            if (here.answers[id]?.state == BatchState.UNDONE) here.batchOf(id)?.let { forget(it.id) }
        } catch (problem: Problem) {
            fetch(top, api)
            shown.update { it.copy(remarks = it.remarks + (top to Words.problem(problem))) }
        }
        changed()
    }

    suspend fun reload(id: String) {
        api()?.let { fetch(id, it) }
    }

    companion object {
        val LONGEST_WAIT = Duration.ofDays(1).toMillis()
    }
}
