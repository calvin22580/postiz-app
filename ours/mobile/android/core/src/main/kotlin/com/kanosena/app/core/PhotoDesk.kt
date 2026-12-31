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

    /** The server said no to what the owner had said yes to. */
    var refused: (PhotoBatch) -> Unit = {}

    /** Nobody is looking while the app is closed, so nothing is followed then. */
    var isVisible = true
        set(value) {
            field = value
            if (value) follow() else unfollow()
        }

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
            unfollow()
            shown.update { PhotoState(batches = it.batches, troubles = it.troubles, leftOut = it.leftOut, slow = it.slow, resumed = it.resumed, notice = it.notice) }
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
        unfollow()
        loads.clear()
    }

    private fun unfollow() {
        watch?.cancel()
        watch = null
    }

    /** Asked for one of them, an answer is never kept for another. */
    private fun isOpen(asked: Owner) = here.owner?.let { it.person == asked.person && it.business.id == asked.business.id } == true

    /** The server under the business a batch was made for, and only while the person who made it is the one signed in. */
    private fun api(batch: PhotoBatch): Api? = api?.takeIf { here.owner?.person == batch.person && batch.business.isNotEmpty() && it.isSignedIn }?.under(batch.business)

    /** The server under the business that is open. */
    private fun api(): Api? = here.owner?.let { api?.under(it.business.id) }

    // What there is

    /** Reads what is on the phone, goes on with it, and asks the server for the rest. */
    suspend fun refresh() {
        carryOn()
        val owner = here.owner ?: return
        val api = api() ?: return
        loadSetup()
        if (!isOpen(owner)) return
        for (row in here.setup?.batches ?: return) {
            val isWanted = if (row.state == BatchState.UNDONE) {
                // read once, and again while some of it is still on the calendar
                row.replaces == null && (row.id !in here.answers || (here.result(row.id)?.still ?: 0) > 0)
            } else here.answers[row.id]?.state != row.state && (row.state == BatchState.WRITING || store.isNews(row, owner))
            if (isWanted) fetch(here.root(row.id), owner, api)
            if (!isOpen(owner)) return
        }
        for (batch in here.batches.filter { it.landed && it.business == owner.business.id }) {
            val id = batch.press?.id ?: continue
            if (id !in here.answers) fetch(id, owner, api)
            if (!isOpen(owner)) return
            // an answer is shown with the questions it is one to
            here.root(id).let { if (it != id && it !in here.answers) fetch(it, owner, api) }
            if (!isOpen(owner)) return
        }
        follow()
    }

    suspend fun loadSetup() {
        val owner = here.owner ?: return
        val api = api() ?: return
        if (here.setup == null) store.setup(owner)?.takeIf { isFor(owner, it.organizationId) }?.let { kept -> shown.update { it.copy(setup = kept) } }
        val result = try {
            Result.success(api.photoSetup())
        } catch (it: Problem) {
            Result.failure(it)
        }
        if (!isOpen(owner)) return
        result.onSuccess { new ->
            if (!isFor(owner, new.organizationId)) return
            shown.update { it.copy(setup = new, setupProblem = null) }
            store.keep(new, owner)
        }.onFailure { problem ->
            // a server that has never heard of it
            val gone = problem is Problem.Broken && problem.status == 404
            shown.update { it.copy(setupProblem = problem as Problem, setup = it.setup.takeUnless { gone }) }
        }
    }

    private fun isFor(owner: Owner, business: String?) = business == null || business == owner.business.id

    /** The batch, and those that answer its questions with it. The problem, when it couldn't be read. */
    private suspend fun fetch(id: String, owner: Owner, api: Api): Problem? {
        try {
            val top = api.photoPosts(id)
            if (!isOpen(owner)) return null
            if (top == null) {
                // it isn't there any more, so there is nothing to wait for
                shown.update { it.copy(answers = it.answers - id, news = it.news - id) }
                here.batches.filter { it.landed && it.press?.id == id }.forEach { forget(it.id) }
                return null
            }
            val found = mutableListOf(top)
            var next = 0
            while (next < found.size) {
                for (again in found[next].again) if (found.none { it.id == again }) {
                    try {
                        api.photoPosts(again)?.let(found::add)
                    } catch (problem: Problem) {
                        // without one we never saw, the count would be too low: then what we had stays
                        if (again !in here.answers) throw problem
                    }
                }
                next++
            }
            if (isOpen(owner)) found.forEach { keep(it, owner) }
        } catch (problem: Problem) {
            // what we have stays, and it is asked again
            return problem
        }
        return null
    }

    private fun keep(answer: PhotoAnswer, owner: Owner) {
        if (!isOpen(owner) || !isFor(owner, answer.organizationId)) return
        val before = here.answers[answer.id]?.state
        shown.update { it.copy(answers = it.answers + (answer.id to answer)) }
        // only now, as it says itself what it is an answer to
        val top = here.root(answer.id)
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
    fun beginAgain(
        photos: List<Media>, note: String = "", press: PhotoBatch.Press? = null, replaces: PhotoBatch.Place? = null, question: String? = null, isOptional: Boolean = false,
    ): String? {
        val owner = here.owner ?: return null
        if (photos.isEmpty()) return null
        return add(PhotoBatch(
            owner.person, owner.business.id, photos = photos.map { PhotoBatch.Photo(uploaded = it) },
            note = note, channels = press?.channels, everyDays = press?.everyDays, askPeople = press?.askPeople, askAll = press?.askAll,
            replaces = replaces, question = question, isOptional = isOptional,
        ))
    }

    private fun add(batch: PhotoBatch): String {
        shown.update { it.copy(batches = it.batches + batch) }
        try {
            store.keep(batch)
            start(batch.id)
        } catch (_: IOException) {
            trouble(batch.id, Problem.Full())
        }
        // a channel may have stopped working since it was last asked
        scope.launch { loadSetup() }
        return batch.id
    }

    /** Changes what the owner can still change. After the button was pressed that is nothing. */
    fun change(id: String, to: (PhotoBatch) -> PhotoBatch) {
        val old = here.batch(id)?.takeIf { it.press == null } ?: return
        val new = to(old).copy(refusal = null)
        try {
            write(id) { new }
        } catch (_: Problem.Full) {
            // it is on the screen, and written down with the next change that fits
            show(new)
        }
    }

    /** More for the same pile, after the ones it has. */
    fun add(photos: List<suspend (File) -> Unit>, id: String) {
        val batch = here.batch(id) ?: return
        val new = photos.take(here.room(batch)).associateBy { PhotoBatch.Photo() }
        if (new.isEmpty()) return
        new.forEach { (photo, load) -> loads[photo.id] = load }
        try {
            write(id) { it.copy(photos = it.photos + new.keys, refusal = null) }
        } catch (_: Problem.Full) {
            return new.keys.forEach { loads.remove(it.id) }
        }
        start(id)
    }

    fun remove(photo: String, id: String) {
        val gone = here.batch(id)?.takeIf { it.press == null }?.photos?.firstOrNull { it.id == photo } ?: return
        try {
            write(id) { batch -> batch.copy(photos = batch.photos.filter { it.id != photo }, refusal = null) }
        } catch (_: Problem.Full) {
            return
        }
        loads.remove(photo)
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

    /** On the phone first, and only then on the screen. When there is no room for it nothing has changed, and it says so. */
    private fun write(id: String, to: (PhotoBatch) -> PhotoBatch) {
        val old = here.batch(id) ?: return
        val new = to(old)
        if (new == old) return
        try {
            store.keep(new)
        } catch (_: IOException) {
            throw Problem.Full().also { trouble(id, it) }
        }
        show(new)
    }

    private fun show(batch: PhotoBatch) = shown.update { state -> state.copy(batches = state.batches.map { if (it.id == batch.id) batch else it }) }

    private fun trouble(id: String, problem: Problem?) = shown.update { it.copy(troubles = if (problem == null) it.troubles - id else it.troubles + (id to problem)) }

    /**
     * The owner's yes. Only ever called by their own press: what they saw is
     * fixed and written down before anything is asked of the server.
     */
    fun press(id: String) {
        val state = here
        val batch = state.batch(id) ?: return
        if (batch.press != null || state.missing(batch) != null) return
        // an answer goes where, and as often as, the first batch did
        val isFirst = batch.replaces == null
        val new = PhotoBatch.Press(
            id = UUID.randomUUID().toString(), at = now().toEpochMilli(), zone = here.owner?.zone ?: ZoneId.systemDefault().id, about = state.about(batch)?.trim(),
            channels = if (isFirst) state.channels(batch) else null,
            everyDays = if (isFirst) state.everyDays(batch) else null,
            askPeople = if (isFirst) state.askPeople(batch) else null,
            askAll = if (isFirst) state.askAll(batch) else null,
        )
        // the same photos and choices are the same batch, however often they are pressed
        val old = batch.before?.takeIf { batch.copy(press = new.copy(id = it.press.id, zone = it.press.zone, instead = it.press.instead)).body() == it.body }
        try {
            write(id) { it.copy(press = old?.press?.copy(at = new.at) ?: new, refusal = null) }
        } catch (_: Problem.Full) {
            return
        }
        pressed()
        start(id)
    }

    /**
     * The owner wants to change something, or doesn't want it any more, before
     * the server has answered. It may have arrived: that is asked before
     * anything else is sent.
     */
    fun takeBack(id: String) {
        val batch = here.batch(id) ?: return
        val press = batch.press?.takeUnless { batch.landed } ?: return
        work.remove(id)?.cancel()
        try {
            write(id) { it.copy(press = null, before = if (press.tried) PhotoBatch.Before(press, batch.body()) else batch.before) }
            trouble(id, null)
        } catch (_: Problem.Full) {
            start(id)
        }
        shown.update { it.copy(resumed = it.resumed - id) }
    }

    // Sending

    /** Everything on this phone that isn't finished yet. */
    fun carryOn() {
        val owner = here.owner ?: return
        val new = store.all(owner.person).filter { here.batch(it.id) == null }
        shown.update { state -> state.copy(batches = state.batches + new, resumed = state.resumed + new.filter { it.press != null && !it.landed }.map { it.id }) }
        for (batch in here.batches.filter { it.id !in work }) {
            try {
                // a yes was for the business it was given under, and never for another
                if (batch.business.isEmpty()) write(batch.id) { it.copy(business = owner.business.id, press = null) }
                // a photo that never got here is gone
                if (batch.press == null) {
                    val left = batch.photos.filter { it.source != null || it.isReady || it.id in loads }
                    val lost = batch.photos.size - left.size
                    if (left.isEmpty()) {
                        // the sheet is saying why
                        if (lost == 0 && batch.id in here.leftOut) continue
                        forget(batch.id)
                        if (lost > 0) shown.update { it.copy(notice = Words.lost(lost)) }
                        continue
                    }
                    write(batch.id) { it.copy(photos = left) }
                    if (lost > 0) leftOut(batch.id, lost)
                }
            } catch (_: Problem.Full) {
                continue
            }
            if (!batch.landed) start(batch.id)
            else if (now().toEpochMilli() - batch.made > 7 * LONGEST_WAIT) forget(batch.id)
        }
        // what was planned before may have ended without it: signed out, or a full phone
        if (here.isUnfinished) pressed()
    }

    private fun leftOut(id: String, count: Int) = shown.update { it.copy(leftOut = it.leftOut + (id to (it.leftOut[id] ?: 0) + count)) }

    fun readNotice() = shown.update { it.copy(notice = null) }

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
                // straight round again only when something came of it
                if (here.batch(id) == batch) throw Problem.Broken(0)
                trouble(id, null)
                wait = 2_000
                // the server said no: the owner decides again
                if (batch.press != null && here.batch(id)?.press == null) return
            } catch (problem: Problem) {
                currentCoroutineContext().ensureActive()
                val pressed = (here.batch(id) ?: return).press != null
                try {
                    if (problem is Problem.Told && pressed) return refuse(id, Words.problem(problem))
                    if (problem is Problem.NotYours) if (giveUp(id)) continue else return
                } catch (_: Problem.Full) {
                    return
                }
                trouble(id, problem)
                if (problem is Problem.Told || problem is Problem.SignedOut || problem is Problem.Full) return
                pause(if (problem is Problem.TooMany) 60_000 else wait)
                wait = (wait * 2).coerceAtMost(15_000)
            }
        }
    }

    private suspend fun prepare(photo: PhotoBatch.Photo, id: String) {
        fun isWanted() = here.batch(id)?.photos?.any { it.id == photo.id } == true
        try {
            var source = photo.source
            // it can still be had: the copy from an earlier try may have been cut short
            if (source == null || photo.id in loads) {
                source = "in-${photo.id}"
                // on a full phone the batch has no folder yet
                val part = store.file("$source.part", id).apply { parentFile?.mkdirs() }
                val whole = store.file(source, id)
                try {
                    fetchPhoto(photo.id, id, part)
                    if (!isWanted()) return
                    if (!part.renameTo(whole)) throw IOException("Couldn't keep the photo")
                } catch (it: CancellationException) {
                    throw it
                } catch (it: Exception) {
                    // the gallery may not lend it twice. Only a copy that came in whole has this name
                    if (whole.length() == 0L) throw it
                    part.delete()
                    if (!isWanted()) return
                }
                write(photo.id, id) { it.copy(source = source) }
            }
            val name = "${photo.id}.jpg"
            redraw(store.file(source, id), store.file(name, id))
            if (!isWanted()) return store.drop(name, id)
            write(photo.id, id) { it.copy(file = name, source = null) }
            loads.remove(photo.id)
            store.drop(source, id)
        } catch (it: CancellationException) {
            throw it
        } catch (it: Problem) {
            throw it
        } catch (_: Exception) {
            // whatever the app it came from throws
            if (store.isFull()) throw Problem.Full()
            // the rest can go without it, and the screen says so
            if (isWanted()) leaveOut(photo, id)
        }
    }

    private fun leaveOut(photo: PhotoBatch.Photo, id: String) {
        write(id) { batch ->
            val left = batch.copy(photos = batch.photos.filter { it.id != photo.id })
            // what they said yes to had it: they decide about the rest again
            if (batch.press == null) left else left.copy(press = null, refusal = Words.PHOTO_GONE)
        }
        loads.remove(photo.id)
        listOfNotNull(photo.source, photo.file).forEach { store.drop(it, id) }
        leftOut(id, 1)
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
            } catch (it: CancellationException) {
                throw it
            } catch (it: Exception) {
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
        val file = store.file(photo.file.orEmpty(), id)
        if (!file.isFile) return leaveOut(photo, id)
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
        var press = batch.press ?: return
        val before = batch.before?.press
        if (before != null && before.id != press.id && !press.tried) {
            // made with something the owner has changed since: only what they see now counts
            val arrived = api.photoPosts(before.id)
            // but a question is answered once
            if (arrived != null && batch.replaces != null) return land(batch.id, arrived)
            press = press.copy(instead = arrived?.id ?: before.instead)
        }
        val isOld = now().toEpochMilli() - press.at > LONGEST_WAIT
        if (press.tried || isOld) {
            api.photoPosts(press.id)?.let { return land(batch.id, it) }
            if (isOld) return refuse(batch.id, (if (press.instead == null) Words.PHOTOS_TOO_OLD else Words.CHANGES_TOO_OLD) + firstStays(press, api))
        }
        write(batch.id) { it.copy(press = press.copy(tried = true)) }
        val answer = api.makePosts(batch.copy(press = press).body())
        val words = answer.told
        when {
            // one that broke off half way is no answer: it is asked for again
            answer.ok -> land(batch.id, api.photoAnswer(answer))
            answer.signedOut -> throw Problem.SignedOut()
            answer.notYours -> throw Problem.NotYours()
            answer.status == 409 || (answer.status == 404 && batch.replaces != null) -> {
                // someone has this id already: show it, or let the owner start again
                api.photoPosts(press.id)?.let { return land(batch.id, it) }
                if (batch.replaces == null) return refuse(batch.id, (words?.takeIf { press.instead != null } ?: Words.PHOTOS_NOT_SENT) + firstStays(press, api))
                if (api.photoPosts(batch.replaces.batch) == null) return refuse(batch.id, Words.PHOTOS_STILL_HERE)
                giveBack(batch, batch.replaces.batch, words)
            }
            answer.status == 408 || answer.status == 425 -> throw Problem.Broken(answer.status)
            answer.status in 400..499 -> {
                // a photo the server no longer has goes up again
                if (answer.status == 400) write(batch.id) { old -> old.copy(photos = old.photos.map { if (it.file != null) it.copy(uploaded = null) else it }) }
                refuse(batch.id, (words ?: Words.PHOTOS_STILL_HERE) + firstStays(press, api))
            }
            // with a reason nothing was made, and trying by itself won't help
            answer.status == 503 && words != null -> {
                api.photoPosts(press.id)?.let { return land(batch.id, it) }
                refuse(batch.id, words + firstStays(press, api))
            }
            else -> throw Problem.Broken(answer.status)
        }
    }

    /** Refused, so the one before still stands, unless it failed or was undone. */
    private suspend fun firstStays(press: PhotoBatch.Press, api: Api): String {
        val first = try {
            press.instead?.let { api.photoPosts(it) }
        } catch (_: Problem) {
            null
        }
        return if (first?.state == BatchState.WRITING || first?.state == BatchState.DONE) " ${Words.FIRST_STAYS}" else ""
    }

    /**
     * The post it was for isn't waiting any more and nothing was made: back to
     * the first batch, as it is now. While nobody is looking at that, the
     * reason and what they typed are kept until they do.
     */
    private fun giveBack(batch: PhotoBatch, first: String, words: String?) {
        val why = words ?: Words.NOT_WAITING
        val owner = here.owner
        if (!isVisible || batch.business != owner?.business?.id) return refuse(batch.id, why)
        val top = here.root(first)
        shown.update { it.copy(
            remarks = it.remarks + (top to why), led = it.led + (batch.id to top),
            news = if (top in it.news) it.news else listOf(top) + it.news,
        ) }
        api()?.let { api -> scope.launch { fetch(top, owner, api) } }
        forget(batch.id)
    }

    /** A real no. It is the owner's again, and pressing once more is a new yes with a new id. */
    private fun refuse(id: String, words: String) {
        val before = here.batch(id)
        write(id) { it.copy(press = null, refusal = words) }
        shown.update { it.copy(resumed = it.resumed - id) }
        if (before?.press != null) refused(before)
    }

    /**
     * The business it was for isn't theirs any more. The photos are the
     * owner's again, for the business they have open or open next. True when
     * they can go on with them now.
     */
    private fun giveUp(id: String): Boolean {
        val batch = here.batch(id) ?: return false
        val open = here.owner?.business?.id?.takeIf { it != batch.business }.orEmpty()
        write(id) {
            it.copy(
                business = open, photos = it.photos.filter { photo -> photo.file != null || photo.source != null }.map { photo -> photo.copy(uploaded = null) },
                press = null, before = null, replaces = null, question = null, isOptional = false, channels = null, about = null, refusal = Words.PHOTOS_NOT_YOURS,
            )
        }
        shown.update { it.copy(resumed = it.resumed - id) }
        val isEmpty = here.batch(id)?.photos?.isEmpty() == true
        if (isEmpty) {
            forget(id)
            shown.update { it.copy(notice = Words.ANSWER_NOT_YOURS) }
        }
        if (batch.press != null) refused(batch.copy(business = open))
        return open.isNotEmpty() && !isEmpty
    }

    private fun land(id: String, answer: PhotoAnswer) {
        val batch = here.batch(id) ?: return
        // the photos aren't needed any more, and make room to write it down
        batch.photos.mapNotNull { it.file }.forEach { store.drop(it, id) }
        write(id) { old ->
            // it can be the one from before the owner took it back
            old.copy(landed = true, press = old.before?.press?.takeIf { it.id == answer.id } ?: old.press, before = null, photos = old.photos.map { it.copy(file = null) })
        }
        shown.update { it.copy(resumed = it.resumed - id) }
        val owner = here.owner?.takeIf { it.business.id == batch.business } ?: return
        // it takes the place of the post it is about
        batch.replaces?.let { place ->
            here.answers[place.batch]?.let { first ->
                val now = first.copy(posts = first.posts.filter { it.key != place.post }, again = (first.again + answer.id).distinct())
                shown.update { it.copy(answers = it.answers + (first.id to now)) }
            }
        }
        keep(answer, owner)
        val top = here.root(answer.id)
        shown.update { it.copy(led = it.led + (id to top), remarks = it.remarks - top) }
        val api = api()
        if (top != answer.id && api != null) scope.launch { fetch(top, owner, api) }
        follow()
    }

    // Following what is being written

    private fun follow() {
        if (!isVisible || watch != null || here.writing.isEmpty()) return
        val owner = here.owner ?: return
        val api = api() ?: return
        val job = scope.launch(start = CoroutineStart.LAZY) {
            var wait = 3_000L
            var goesOn = true
            while (goesOn && isOpen(owner) && here.writing.isNotEmpty()) {
                pause(wait)
                for (answer in here.writing) if (goesOn && isOpen(owner)) {
                    val problem = fetch(answer.id, owner, api)
                    goesOn = problem !is Problem.SignedOut && problem !is Problem.NotYours
                }
                wait = (wait + 500).coerceAtMost(10_000)
            }
            if (watch === currentCoroutineContext().job) watch = null
        }
        watch = job
        job.start()
    }

    // After

    /** Undoes it, or decides about one post. When it didn't work, the result says why. */
    suspend fun act(id: String, what: String) {
        val owner = here.owner ?: return
        val api = api() ?: return
        val top = here.root(id)
        shown.update { it.copy(remarks = it.remarks - top) }
        // they said yes to leaving out what isn't scheduled: by now one of them may be
        if (what == "undo" && here.result(top)?.canLeaveAll == true) {
            val lost = fetch(top, owner, api)
            if (!isOpen(owner)) return
            if (here.answers[top]?.state != BatchState.UNDONE && (lost != null || here.result(top)?.canLeaveAll != true)) {
                shown.update { it.copy(remarks = it.remarks + (top to (lost?.let(Words::problem) ?: Words.CHANGED_MEANWHILE))) }
                return
            }
        }
        var problem: Problem? = null
        try {
            val answer = api.decide(id, what)
            if (!answer.signedOut && !answer.notYours) answer.told?.let { throw Problem.Told(it) }
            // the answer is the batch as it is now; without one, ask
            val now = try {
                api.photoAnswer(answer)
            } catch (it: Problem.Broken) {
                if (!answer.ok) throw it
                null
            }
            if (now != null) keep(now, owner) else fetch(id, owner, api)
        } catch (it: Problem) {
            problem = it
            fetch(top, owner, api)
        }
        // they are looking at something else by now
        if (!isOpen(owner)) return
        // not when only the answer was lost
        if (problem != null && (problem is Problem.Told || !isDone(id, what))) shown.update { it.copy(remarks = it.remarks + (top to Words.problem(problem))) }
        if (here.answers[id]?.state == BatchState.UNDONE) here.batchOf(id)?.let { forget(it.id) }
        changed()
    }

    private fun isDone(id: String, what: String): Boolean {
        val answer = here.answers[id] ?: return false
        if (what == "undo") return answer.state == BatchState.UNDONE && (answer.still ?: 0) == 0
        val post = answer.posts.firstOrNull { what.startsWith("posts/${it.key}/") } ?: return true
        return post.held == null && !post.isRefused
    }

    suspend fun reload(id: String) {
        val owner = here.owner ?: return
        api()?.let { fetch(id, owner, it) }
    }

    companion object {
        val LONGEST_WAIT = Duration.ofDays(1).toMillis()
    }
}
