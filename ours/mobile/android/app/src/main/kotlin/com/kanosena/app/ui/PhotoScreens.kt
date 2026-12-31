package com.kanosena.app.ui

import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import com.kanosena.app.AppModel
import com.kanosena.app.Page
import com.kanosena.app.Push
import com.kanosena.app.core.BatchState
import com.kanosena.app.core.Fate
import com.kanosena.app.core.Media
import com.kanosena.app.core.Names
import com.kanosena.app.core.PhotoBatch
import com.kanosena.app.core.PhotoChannel
import com.kanosena.app.core.PhotoPost
import com.kanosena.app.core.PhotoResult
import com.kanosena.app.core.PlacedState
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Words
import com.kanosena.app.core.instant
import com.kanosena.app.core.readable
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** One batch of this phone, from its photos until the server has it. */
@Composable
fun BatchScreen(model: AppModel, page: Page.Batch) {
    val state by model.photos.state.collectAsStateWithLifecycle()
    val batch = state.batch(page.id)
    val led = state.led[page.id]
    LaunchedEffect(led, batch == null) { if (led != null) model.lead(page, led) else if (batch == null) model.close(page) }
    when {
        led != null || batch == null -> Unit
        batch.press == null -> PhotoSheet(model, state, batch, page.remark)
        else -> Waiting(model, batch, state.troubles[batch.id])
    }
}

/** What the server made of the photos. */
@Composable
fun PhotosScreen(model: AppModel, from: String) {
    val state by model.photos.state.collectAsStateWithLifecycle()
    // a notification can be about an answer: it is shown with its question
    val id = state.root(from)
    val scope = rememberCoroutineScope()
    var looked by remember { mutableStateOf(false) }
    val result = state.result(id)
    LaunchedEffect(id) {
        looked = false
        if (result == null) model.photos.reload(id)
        looked = true
    }
    when {
        result == null -> Column {
            BackBar("", model::back)
            Column(Modifier.padding(16.dp)) {
                if (looked) Note(Words.NOT_SHOWN) { SoftButton(Words.AGAIN, Modifier.padding(top = 10.dp)) { scope.launch { model.photos.reload(id) } } }
                else Loading()
            }
        }
        result.state == BatchState.WRITING -> Waiting(model, null, null, state.remarks[id]) { model.act(id, "undo", it) }
        else -> Outcome(model, result, model.names(state, result.answers.flatMap { it.posts }.flatMap { it.channels }), state.remarks[id])
    }
}

/** After the button: first the photos go, then the posts are written. */
@Composable
private fun Waiting(model: AppModel, batch: PhotoBatch?, trouble: Problem?, remark: String? = null, onStop: (done: () -> Unit) -> Unit = {}) {
    val context = LocalContext.current
    var allowed by remember { mutableStateOf(Push.allowed(context)) }
    var asked by remember { mutableStateOf(model.choices.asked) }
    var stopping by remember { mutableStateOf(false) }
    // back from the phone's settings
    LifecycleResumeEffect(Unit) {
        allowed = Push.allowed(context)
        if (allowed) model.refreshPush()
        onPauseOrDispose { }
    }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        allowed = it
        if (it) model.refreshPush()
    }
    Column(Modifier.fillMaxSize()) {
        BackBar("", model::back, close = true)
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 28.dp, vertical = 40.dp),
            Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally,
        ) {
            Icon(if (batch == null) Icons.Draft else Icons.Photo, null, Modifier.size(44.dp), tint = colours.violetText)
            Text(if (batch == null) Words.WRITING_POSTS else Words.SENDING_PHOTOS, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
            if (batch != null) {
                val count = Words.sentPhotos(batch.sent, batch.photos.size)
                LinearProgressIndicator({ batch.sent / batch.photos.size.coerceAtLeast(1).toFloat() }, Modifier.widthIn(max = 260.dp).fillMaxWidth().clearAndSetSemantics { }, colours.violet, colours.violetSoft, drawStopIndicator = {})
                Text(count, style = MaterialTheme.typography.titleSmall)
                Text(Words.waitingToSend(trouble), color = colours.muted, textAlign = TextAlign.Center)
                if (trouble != null && trouble !is Problem.Offline) SoftButton(Words.AGAIN) { model.photos.tryAgain(batch.id) }
                if (trouble != null) TextButton({ model.photos.takeBack(batch.id) }, Modifier.heightIn(min = 48.dp)) { Text(Words.CHANGE_SOMETHING) }
            } else {
                val hears = model.canNotify && allowed && model.choices.other
                Text(if (hears) Words.WILL_HEAR else Words.WILL_FIND, color = colours.muted, textAlign = TextAlign.Center)
                remark?.let { Note(it, danger = true) }
                if (model.canNotify && !allowed && !asked) SoftButton(Words.TELL_ME) {
                    asked = true
                    model.choices.asked = true
                    if (Build.VERSION.SDK_INT >= 33) ask.launch(android.Manifest.permission.POST_NOTIFICATIONS) else Push.settings(context)
                }
                TextButton({ stopping = true; onStop { stopping = false } }, Modifier.heightIn(min = 48.dp), enabled = !stopping) { Text(if (stopping) Words.STOPPING else Words.STOP_PHOTOS, textAlign = TextAlign.Center) }
            }
        }
    }
}

/** What became of the photos, and what still needs the owner. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Outcome(model: AppModel, result: PhotoResult, names: Names, remark: String?) {
    val now = rememberNow()
    val scope = rememberCoroutineScope()
    var pulled by remember { mutableStateOf(false) }
    var undoing by remember { mutableStateOf(false) }
    val leaves = result.canLeaveAll
    // what they were asked is no longer what it would do
    LaunchedEffect(leaves) { undoing = false }
    // the ones being read in full
    var reading by rememberSaveable { mutableStateOf(emptySet<String>()) }
    // tried once more, and what was left out and is wanted after all
    var retried by remember { mutableStateOf(emptySet<String>()) }
    var wanted by rememberSaveable { mutableStateOf(emptySet<String>()) }
    var busy by remember { mutableStateOf<String?>(null) }
    var looking by remember { mutableStateOf<Media?>(null) }
    // not when it only came as the screen was closing: then Home still has to tell them
    LaunchedEffect(result.id, result.answers.map { it.state }) {
        delay(1000)
        model.photos.look(result.id)
    }
    // one of them may have been moved, changed or deleted since
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(model.changes) { owner.repeatOnLifecycle(Lifecycle.State.STARTED) { model.photos.reload(result.id) } }

    fun act(batch: String, what: String) {
        busy = "$batch/$what"
        model.act(batch, what) { busy = null }
    }
    fun read(id: String) { reading = if (id in reading) reading - id else reading + id }
    val held: @Composable (PhotoResult.Piece, Boolean) -> Unit = { piece, says ->
        // each keeps its own photos that were seen
        key(piece.id) {
            Held(piece.post, names, says, isByAi(result, piece.post), busy, "${piece.batch}/posts/${piece.post.key}/schedule", { looking = it }, {
                model.photos.beginAgain(
                    piece.post.photos, replaces = PhotoBatch.Place(piece.batch, piece.post.key), question = piece.post.held?.reason, isOptional = piece.post.held?.unused == true,
                )?.let { model.go(Page.Batch(it)) }
            }) { what -> act(piece.batch, "posts/${piece.post.key}/$what") }
        }
    }

    Column {
        BackBar("", model::back, close = true)
        PullToRefreshBox(pulled, {
            scope.launch {
                pulled = true
                model.photos.reload(result.id)
                pulled = false
            }
        }, Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.fillMaxSize().readingWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(16.dp), Arrangement.spacedBy(12.dp)) {
                remark?.let { Note(it, danger = true) }
                when (result.state) {
                    BatchState.UNDONE -> Undone(result, busy != null) { act(result.id, "undo") }
                    BatchState.FAILED -> Failed(model, result)
                    else -> {
                        Top(result, names, now, model.zone)
                        if (result.unsaid.isNotEmpty()) Note(Words.unsaid(result.unsaid, result.count(Fate.SCHEDULED) > 0))
                        if (result.first.demo) ExampleLabel()
                        val told = names.told(result)
                        told.forEach { (why, count) -> Note(Words.missedBy(count, why)) }
                        result.planned.forEach { piece ->
                            val missed = names.missed(piece.post)
                            val why = if (piece.id in retried) missed.map(Words::stillNotScheduled) else (missed - told.keys).map(Words::notScheduled)
                            Planned(
                                model, piece.post, names, why, isByAi(result, piece.post), now, piece.id in reading, busy != null, { looking = it }, { read(piece.id) },
                            ) {
                                retried -= piece.id
                                busy = piece.id
                                model.act(piece.batch, "posts/${piece.post.key}/schedule") {
                                    busy = null
                                    retried += piece.id
                                }
                            }
                        }
                        repeat(result.writing) {
                            Card(Modifier.semantics(mergeDescendants = true) { }) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    CircularProgressIndicator(Modifier.size(24.dp).clearAndSetSemantics { }, color = colours.violetText, strokeWidth = 3.dp)
                                    Text(Words.WRITING_ANSWER, Modifier.padding(start = 12.dp), style = MaterialTheme.typography.bodyMedium)
                                }
                            }
                        }
                        result.failures.forEach { Note(it.reason?.let(Words::shown) ?: Words.OUR_SIDE, danger = true) }
                        if (result.needsYou.isNotEmpty()) Heading("${Words.NEEDS_YOU} (${result.needsYou.size})")
                        // the reason several of them share is said once
                        result.needsYou.forEachIndexed { i, piece -> held(piece, piece.post.held?.reason != result.needsYou.getOrNull(i - 1)?.post?.held?.reason) }
                        if (result.unused.isNotEmpty()) Heading(Words.NOT_USED)
                        result.unused.forEach { piece -> if (piece.id in wanted) held(piece, true) else NotUsed(piece.post) { wanted += piece.id } }
                        if (leaves || result.canUndo) SoftButton(if (leaves) Words.LEAVE_ALL else Words.UNDO_ALL, Modifier.fillMaxWidth().padding(top = 8.dp), danger = true, enabled = busy == null) { undoing = true }
                    }
                }
            }
        }
    }
    looking?.let { WholePhoto(it) { looking = null } }
    if (undoing) Ask(
        if (leaves) Words.LEAVE_ALL_TITLE else Words.UNDO_TITLE, if (result.goneOut > 0) Words.goneAlready(result.goneOut) else Words.NOTHING_GOES,
        if (leaves) Words.LEAVE_ALL_YES else Words.UNDO_YES,
        danger = true, no = Words.UNDO_NO, onClose = { undoing = false },
    ) { act(result.id, "undo") }
}

/** Examples say what they are above all of them. */
private fun isByAi(result: PhotoResult, post: PhotoPost) = !result.first.demo && post.channels.any { !it.text.isNullOrBlank() }

/** Nobody should have to guess who wrote it. */
@Composable
private fun WrittenByAi(modifier: Modifier = Modifier) = Text(Words.BY_AI, modifier, style = MaterialTheme.typography.bodySmall, color = colours.muted)

@Composable
private fun Top(result: PhotoResult, names: Names, now: Instant, zone: ZoneId) {
    val planned = result.planned
    val places = names.listed(planned.flatMap { it.post.channels }.filter { it.date != null && it.state != PlacedState.REMOVED })
    Column {
        Text(Words.title(result), Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineLarge)
        if (result.noneYet && result.first.replaces == null) Text(Words.NONE_YET, Modifier.padding(top = 4.dp), color = colours.muted, style = MaterialTheme.typography.bodyMedium)
        Words.others(result)?.let { Text(it, Modifier.padding(top = 4.dp), style = MaterialTheme.typography.titleSmall) }
        if (places.isNotEmpty()) Text(Words.on(places), Modifier.padding(top = 4.dp), color = colours.muted, style = MaterialTheme.typography.bodyMedium)
        if (places.isNotEmpty()) Abroad(now, zone, Modifier.padding(top = 4.dp))
        if (planned.isNotEmpty() && result.needsYou.isNotEmpty()) Text(Words.atTheEnd(result.needsYou.size), color = colours.muted, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun Planned(
    model: AppModel, post: PhotoPost, names: Names, missed: List<String>, byAi: Boolean, now: Instant, open: Boolean, busy: Boolean,
    onLook: (Media) -> Unit, onRead: () -> Unit, onAgain: () -> Unit,
) = Card {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (open) WholePhotos(post.photos, onLook) else BesidePhoto(post) {
            Text(readable(post.channels.firstOrNull()?.text.orEmpty()).trim(), it, style = MaterialTheme.typography.bodyMedium, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
        if (byAi) WrittenByAi()
        post.channels.forEach { channel ->
            Placed(model, channel, names, now)
            if (open) channel.text?.takeIf { it.isNotBlank() }?.let { FullText(it) }
        }
        missed.forEach { Text(it, style = MaterialTheme.typography.bodyMedium) }
        // under each other where the text is large
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Read(open, names.more(post), onRead)
            if (post.toRetry.isNotEmpty()) TextButton(onAgain, Modifier.offset(x = (-12).dp), enabled = !busy) { Text(Words.tryThere(names.of(post.toRetry))) }
        }
    }
}

/** Large text goes under the photo: beside it there is room for a word a line. */
@Composable
private fun BesidePhoto(post: PhotoPost, content: @Composable (Modifier) -> Unit) =
    if (LocalDensity.current.fontScale > 1.3f) Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SmallPhoto(post)
        content(Modifier.fillMaxWidth())
    } else Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        SmallPhoto(post)
        content(Modifier.weight(1f))
    }

/** The first of its photos, and how many more there are. */
@Composable
private fun SmallPhoto(post: PhotoPost) {
    val photo = post.photos.firstOrNull() ?: return
    Box(Modifier.size(76.dp).clip(RoundedCornerShape(12.dp)).background(colours.line).semantics(mergeDescendants = true) { contentDescription = Words.photos(post.photos.size) }) {
        AsyncImage(photo.path, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        if (post.photos.size > 1) TextAtMost(1.2f) {
            Text(
                "+${post.photos.size - 1}", Modifier.align(Alignment.BottomEnd).padding(4.dp).clip(CircleShape).background(Color(0xCC121212)).padding(horizontal = 6.dp, vertical = 2.dp).clearAndSetSemantics { },
                color = Color.White, style = MaterialTheme.typography.labelSmall,
            )
        }
    }
}

/** Left out for a reason that needs no answer. */
@Composable
private fun NotUsed(post: PhotoPost, onUse: () -> Unit) = Card {
    BesidePhoto(post) {
        Column(it) {
            Text(Words.shown(post.held?.reason.orEmpty()), style = MaterialTheme.typography.bodyMedium)
            TextButton(onUse, Modifier.offset(x = (-12).dp).heightIn(min = 48.dp)) { Text(Words.USE_ANYWAY) }
        }
    }
}

/** Its words begin where the text above them does. */
@Composable
private fun Read(open: Boolean, more: String, onClick: () -> Unit) = TextButton(onClick, Modifier.offset(x = (-12).dp)) { Text(if (open) Words.SHOW_LESS else more) }

@Composable
private fun FullText(words: String) = SelectionContainer { Text(readable(words).trim(), style = MaterialTheme.typography.bodyMedium) }

/** Where one of them goes, and when. */
@Composable
private fun Placed(model: AppModel, channel: PhotoChannel, names: Names, now: Instant) {
    val group = channel.group?.takeIf { channel.state != PlacedState.REMOVED && channel.state != PlacedState.UNKNOWN }
    Column(
        Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small)
            .then(if (group == null) Modifier else Modifier.clickable { model.go(Page.Post(group)) })
            .semantics(mergeDescendants = true) { }.heightIn(min = 48.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            ChannelMark(channel.picture, channel.identifier, 32.dp)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text(names.of(channel), style = MaterialTheme.typography.titleSmall)
                Text(Words.placed(channel, now, model.zone), style = MaterialTheme.typography.bodySmall, color = if (channel.state == PlacedState.FAILED) colours.problem else colours.muted)
            }
            if (group != null) Icon(Icons.Next, null, Modifier.size(20.dp), tint = colours.muted)
        }
        if (model.isTest(channel.identifier)) TestLabel(Modifier.padding(top = 6.dp))
    }
}

/** Whole, photos and words: what they say yes to is what goes out. */
@Composable
private fun Held(
    post: PhotoPost, names: Names, says: Boolean, byAi: Boolean, busy: String?, scheduling: String,
    onLook: (Media) -> Unit, onWords: () -> Unit, onAct: (String) -> Unit,
) = Card {
    // photos that were on the screen: only then can they be said yes to
    var seen by remember { mutableStateOf(emptySet<String>()) }
    val isSeen = post.photos.all { it.path in seen }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        post.held?.reason?.takeIf { says }?.let { Text(Words.shown(it), style = MaterialTheme.typography.titleSmall) }
        WholePhotos(post.photos, onLook) { seen = seen + it.path }
        post.wordings.forEach { (channels, words) ->
            Column {
                Text(Words.listed(names.of(channels)), style = MaterialTheme.typography.labelMedium, color = colours.muted)
                FullText(words)
            }
        }
        if (byAi) WrittenByAi()
        if (post.held?.question == true) MainButton(Words.ADD_WORDS, Modifier.fillMaxWidth(), enabled = busy == null, onClick = onWords)
        else {
            MainButton(Words.SCHEDULE, Modifier.fillMaxWidth(), enabled = busy == null && isSeen, busy = busy == scheduling) { onAct("schedule") }
            if (!isSeen) Text(Words.SEE_PHOTOS_FIRST, style = MaterialTheme.typography.bodySmall, color = colours.muted)
        }
        SoftButton(Words.LEAVE_OUT, Modifier.fillMaxWidth(), enabled = busy == null) { onAct("leave") }
    }
}

@Composable
private fun Failed(model: AppModel, result: PhotoResult) = Card {
    Text(Words.DIDNT_WORK, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium)
    Text(result.first.reason?.let(Words::shown) ?: Words.OUR_SIDE, Modifier.padding(top = 8.dp), style = MaterialTheme.typography.bodyMedium)
    val batch = model.photos.state.value.batchOf(result.id) ?: return@Card
    MainButton(Words.AGAIN, Modifier.fillMaxWidth().padding(top = 14.dp)) {
        model.photos.beginAgain(batch.photos.mapNotNull { it.uploaded }, batch.note, batch.press, batch.replaces, batch.question, batch.isOptional)?.let { model.go(Page.Batch(it)) }
    }
}

@Composable
private fun Undone(result: PhotoResult, busy: Boolean, onUndo: () -> Unit) = Card {
    val gone = result.first.gone ?: 0
    Text(if (result.still > 0) Words.NOT_ALL_UNDONE else Words.UNDONE, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium)
    Text(
        if (result.still > 0) Words.stillThere(result.still) else if (gone > 0) "${Words.goneAlready(gone)} ${Words.REST_OFF}" else Words.NOTHING_GOES,
        Modifier.padding(top = 8.dp), style = MaterialTheme.typography.bodyMedium,
    )
    if (result.still > 0) MainButton(Words.UNDO_ALL, Modifier.fillMaxWidth().padding(top = 14.dp), busy = busy, onClick = onUndo)
}

/** The last batches the server remembers, to look at again or undo. */
@Composable
fun LastPhotosScreen(model: AppModel) {
    val state by model.photos.state.collectAsStateWithLifecycle()
    val now = rememberNow()
    LaunchedEffect(model.changes) { model.photos.refresh() }
    Column {
        BackBar(Words.LAST_PHOTOS, model::back)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
            state.past.forEach { row ->
                Card(Modifier.readingWidth().semantics(mergeDescendants = true) { }, { model.go(Page.Photos(row.id)) }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(Words.photos(row.photos), style = MaterialTheme.typography.titleSmall)
                            Text(Words.outcome(row, state.result(row.id)?.still ?: 0), style = MaterialTheme.typography.bodySmall, color = colours.muted)
                            row.startedAt?.let { Text(Words.stamp(instant(it), now, model.zone), style = MaterialTheme.typography.bodySmall, color = colours.muted) }
                        }
                        Icon(Icons.Next, null, Modifier.size(20.dp), tint = colours.muted)
                    }
                }
            }
        }
    }
}

/** Every photo of a post, fitted and never cut: a face or a number plate can be right at the edge. */
@Composable
private fun WholePhotos(photos: List<Media>, onLook: (Media) -> Unit, onSeen: (Media) -> Unit = {}) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    photos.forEachIndexed { i, photo ->
        // how wide it is for its height, and 0 when it can't be shown
        var shape by rememberSaveable(photo.path) { mutableStateOf<Float?>(null) }
        var tries by remember(photo.path) { mutableStateOf(0) }
        val known = shape?.takeIf { it > 0 }
        if (shape == 0f) Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(colours.line).heightIn(min = 180.dp).padding(12.dp), Arrangement.Center, Alignment.CenterHorizontally,
        ) {
            Text("${Words.photoAt(i + 1, photos.size)}. ${Words.PHOTO_FAILED}", style = MaterialTheme.typography.bodySmall, color = colours.muted, textAlign = TextAlign.Center)
            TextButton({ shape = null; tries++ }, Modifier.heightIn(min = 48.dp)) { Text(Words.AGAIN) }
        } else Box(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (known != null) Color.Transparent else colours.line).heightIn(min = if (known != null) 48.dp else 180.dp)
                .clickable(onClickLabel = Words.LARGER) { onLook(photo) }.semantics(mergeDescendants = true) { contentDescription = Words.photoAt(i + 1, photos.size) },
            Alignment.Center,
        ) {
            key(tries) {
                AsyncImage(
                    photo.path, null, Modifier.heightIn(max = 380.dp).then(if (known == null) Modifier else Modifier.aspectRatio(known)).clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Fit,
                    onSuccess = { shape = it.painter.intrinsicSize.run { width / height }; onSeen(photo) }, onError = { shape = 0f },
                )
            }
        }
    }
}

/** One photo on the whole screen. Pinching makes it larger still. */
@Composable
private fun WholePhoto(photo: Media, onClose: () -> Unit) = Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
    var size by remember { mutableStateOf(1f) }
    var moved by remember { mutableStateOf(Offset.Zero) }
    var room by remember { mutableStateOf(IntSize.Zero) }
    fun show(scale: Float, move: Offset) {
        size = scale.coerceIn(1f, 5f)
        val x = room.width * (size - 1) / 2
        val y = room.height * (size - 1) / 2
        moved = Offset(move.x.coerceIn(-x, x), move.y.coerceIn(-y, y))
    }
    // what is between the fingers stays there
    val pinch = rememberTransformableState { at: Offset, zoom: Float, pan: Offset, _: Float ->
        val from = if (at == Offset.Unspecified) Offset.Zero else at - Offset(room.width / 2f, room.height / 2f)
        show(size * zoom, from + (moved - from) * zoom + pan)
    }
    Box(Modifier.fillMaxSize().background(Color.Black).onSizeChanged { room = it }) {
        AsyncImage(
            ImageRequest.Builder(LocalContext.current).data(photo.path).size(2400).build(), Words.PHOTO,
            Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures(onDoubleTap = { if (size > 1) show(1f, Offset.Zero) else show(2.5f, Offset.Zero) }) }
                .transformable(pinch).graphicsLayer(scaleX = size, scaleY = size, translationX = moved.x, translationY = moved.y),
            contentScale = ContentScale.Fit,
        )
        IconButton(onClose, Modifier.align(Alignment.TopEnd).safeDrawingPadding().padding(8.dp).size(48.dp).clip(CircleShape).background(Color(0xCC121212))) {
            Icon(Icons.Close, Words.CLOSE, tint = Color.White)
        }
    }
}
