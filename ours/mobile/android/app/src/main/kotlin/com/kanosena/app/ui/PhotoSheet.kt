package com.kanosena.app.ui

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.kanosena.app.AppModel
import com.kanosena.app.core.PhotoBatch
import com.kanosena.app.core.PhotoState
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Words
import kotlinx.coroutines.launch

/** The photos, a word from the owner if they like, and one button. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PhotoSheet(model: AppModel, state: PhotoState, batch: PhotoBatch, remark: String?) {
    val desk = model.photos
    val scope = rememberCoroutineScope()
    var changing by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    var looking by remember { mutableStateOf(false) }
    val about = remember { FocusRequester() }
    val note = remember { FocusRequester() }
    val large = LocalDensity.current.fontScale > 1.3f
    val setup = state.setup

    fun leave() {
        desk.throwAway(batch.id)
        model.back()
    }
    // without its last photo there is nothing left: that is closing it, and asked first where closing is
    fun without(remove: () -> Unit) = if (batch.photos.size > 1) remove() else if (batch.isTyped || batch.before != null) leaving = true else leave()
    fun close() = if (batch.isTyped || batch.before != null) leaving = true else leave()
    BackHandler(onBack = ::close)
    // nothing chosen works, and only they can say where to instead
    val nowhere = state.missing(batch) == PhotoState.Missing.CHANNELS && setup?.channels.orEmpty().any { it.why == null }
    LaunchedEffect(nowhere) { if (nowhere) changing = true }
    // the last photo was taken out
    LaunchedEffect(batch.photos.isEmpty()) { if (batch.photos.isEmpty() && batch.id !in state.leftOut) leave() }

    Column(Modifier.fillMaxSize().imePadding()) {
        BackBar(if (batch.photos.isEmpty()) "" else Words.photos(batch.photos.size), ::close, close = true)
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Column(Modifier.readingWidth().fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                if (batch.photos.isEmpty()) return@Column Note(Words.NONE_OPENED, danger = true)
                // without a connection they simply go later
                val trouble = state.troubles[batch.id]?.takeIf { it !is Problem.Offline }
                (batch.refusal ?: trouble?.let(Words::problem))?.let { Note(it, danger = true) }
                if (trouble != null) SoftButton(Words.AGAIN) { desk.tryAgain(batch.id) }
                batch.question?.let { Card(colour = colours.violetSoft) { Text(it, style = MaterialTheme.typography.titleSmall) } }
                state.owner?.takeIf { it.several }?.let { Text(Words.forBusiness(it.business.name), style = MaterialTheme.typography.titleSmall) }
                Tiles(model, batch, isWaiting = trouble !is Problem.Full) { photo -> without { desk.remove(photo, batch.id) } }
                val room = state.room(batch)
                // one alone has another picker
                val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(room.coerceIn(2, 100))) { model.addPhotos(it, batch.id) }
                val one = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { photo -> photo?.let { model.addPhotos(listOf(it), batch.id) } }
                if (room > 0) TextButton({
                    if (room == 1) one.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    else picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly, isOrderedSelection = true))
                }, Modifier.heightIn(min = 48.dp), contentPadding = PaddingValues(end = 12.dp)) { Text(Words.MORE_PHOTOS) }
                remark?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = colours.muted) }
                state.leftOut[batch.id]?.let { Text(Words.leftOut(it), style = MaterialTheme.typography.bodySmall, color = colours.problem) }
                if (batch.id in state.slow) Card {
                    Text(Words.SLOW_PHOTO, style = MaterialTheme.typography.bodyMedium)
                    SoftButton(Words.WITHOUT_IT, Modifier.padding(top = 10.dp)) { without { desk.goOnWithoutSlow(batch.id) } }
                }
                if (setup?.demo == true) ExampleLabel()
                setup?.about?.let { ask -> Question(batch.id, ask.question, Words.ABOUT_LIKE, batch.about.orEmpty(), ask.max, about) { words -> desk.change(batch.id) { it.copy(about = words) } } }
                Question(
                    batch.id, if (batch.question == null) Words.PHOTO_NOTE else if (batch.isOptional) Words.PHOTO_WORDS_OPTIONAL else Words.PHOTO_WORDS, Words.PHOTO_NOTE_LIKE, batch.note, setup?.noteMax ?: 500, note,
                ) { words -> desk.change(batch.id) { it.copy(note = words) } }
                if (setup != null) Going(model, state, batch) { changing = true }
                else state.setupProblem?.let { Trouble(it, looking) { scope.launch { looking = true; desk.loadSetup(); looking = false } } } ?: Loading(1)
                if (large) Afterwards(state, batch)
            }
        }
        // the largest text and the keyboard together leave no room for it
        if (!large || !WindowInsets.isImeVisible) {
            val missing = state.missing(batch)
            HorizontalDivider(color = colours.line)
            Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
                // not one of them could be opened: there is nothing to go on with
                if (batch.photos.isEmpty()) MainButton(Words.CLOSE, Modifier.fillMaxWidth(), onClick = ::leave) else MainButton(
                    if (missing == PhotoState.Missing.PHOTOS) Words.gettingReady(batch.readied, batch.photos.size) else Words.create(batch.replaces != null, state.askAll(batch) == true),
                    Modifier.fillMaxWidth(), enabled = missing == null || missing == PhotoState.Missing.ABOUT || missing == PhotoState.Missing.WORDS,
                ) {
                    // a question they have to answer first: straight to it
                    when (missing) {
                        PhotoState.Missing.ABOUT -> about.requestFocus()
                        PhotoState.Missing.WORDS -> note.requestFocus()
                        else -> desk.press(batch.id)
                    }
                }
                // the largest text and the keyboard leave no room for it here
                if (!large && batch.photos.isNotEmpty() && !WindowInsets.isImeVisible) Afterwards(state, batch)
            }
        }
    }
    if (changing) Choices(model, state, batch) { changing = false }
    if (leaving) Ask(Words.THROW_AWAY_TITLE, if (batch.before != null) Words.MAY_STAND else if (batch.question == null) Words.PHOTOS_STAY else Words.POST_WAITS, Words.THROW_AWAY, danger = true, no = Words.KEEP_WRITING, onClose = { leaving = false }, onYes = ::leave)
}

@Composable
private fun Afterwards(state: PhotoState, batch: PhotoBatch) = Text(Words.afterwards(batch.replaces != null, state.askAll(batch) == true), Modifier.fillMaxWidth(), style = MaterialTheme.typography.bodySmall, color = colours.muted, textAlign = TextAlign.Center)

/** A server without AI writes examples, and says so. */
@Composable
fun ExampleLabel() = Card(colour = colours.butter) { Text(Words.EXAMPLES, style = MaterialTheme.typography.titleSmall, color = colours.onButter) }

@Composable
private fun Tiles(model: AppModel, batch: PhotoBatch, isWaiting: Boolean, onRemove: (String) -> Unit) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        batch.photos.forEachIndexed { i, photo ->
            Box(Modifier.size(104.dp).clip(RoundedCornerShape(16.dp)).background(colours.line), Alignment.Center) {
                AsyncImage(model.photos.picture(photo, batch.id), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                if (!photo.isReady && isWaiting) CircularProgressIndicator(Modifier.size(28.dp).clearAndSetSemantics { }, color = colours.violetText, strokeWidth = 3.dp)
                if (batch.question == null) Box(
                    Modifier.align(Alignment.TopEnd).size(48.dp).clip(CircleShape)
                        .clickable(role = Role.Button) { onRemove(photo.id) }
                        .semantics { contentDescription = Words.takeOutPhoto(i + 1, batch.photos.size) },
                    Alignment.Center,
                ) { Icon(Icons.Close, null, Modifier.size(26.dp).clip(CircleShape).background(Color(0xCC121212)).padding(6.dp), tint = Color.White) }
            }
        }
    }
}

@Composable
private fun Question(id: String, title: String, example: String, from: String, most: Int, focus: FocusRequester, onChange: (String) -> Unit) {
    // the field needs its words at once, and the engine's come a moment later
    var words by remember(id) { mutableStateOf(from) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, Modifier.clearAndSetSemantics { }, style = MaterialTheme.typography.titleSmall)
        OutlinedTextField(
            words, { words = it.take(most); onChange(words) }, Modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = title },
            placeholder = { Text(example, color = colours.muted) }, minLines = 2, maxLines = 6, shape = MaterialTheme.shapes.medium,
        )
    }
}

/** Where to and how often, in one line each. */
@Composable
private fun Going(model: AppModel, state: PhotoState, batch: PhotoBatch, onChange: () -> Unit) {
    // an answer goes where the first ones went
    if (batch.replaces != null) return Text(Words.AS_BEFORE, style = MaterialTheme.typography.bodyMedium)
    val all = state.setup?.channels.orEmpty()
    val (off, channels) = state.places(batch).partition { it.why != null }
    val names = model.names(state)
    val now = rememberNow()
    Card {
        if (channels.isEmpty()) Text(if (all.any { it.why == null }) Words.CHOOSE_WHERE else Words.NO_PHOTO_CHANNEL, style = MaterialTheme.typography.titleSmall)
        else {
            Row(Modifier.clearAndSetSemantics { contentDescription = names.listed(channels) }, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                channels.take(6).forEach { ChannelMark(null, it.identifier, 28.dp) }
            }
            // two Pages have the same logo
            if (channels.any(names::hasTwin)) Text(Words.on(names.listed(channels)), Modifier.padding(top = 10.dp).clearAndSetSemantics { }, style = MaterialTheme.typography.titleSmall)
        }
        val today = now.atZone(model.zone).toLocalDate()
        Text(Words.often(state.everyDays(batch), state.from(batch, today), state.askAll(batch) == true, today), Modifier.padding(top = 10.dp), style = MaterialTheme.typography.bodyMedium)
        if (channels.any { model.isTest(it.identifier) }) TestLabel(Modifier.padding(top = 8.dp))
        off.forEach { Note(Words.wontGo(names.label(it), it.why.orEmpty()), modifier = Modifier.padding(top = 10.dp)) }
        SoftButton(Words.CHANGE, Modifier.padding(top = 10.dp).semantics { contentDescription = "${Words.CHANGE}. ${Words.CHANGE_WHY}" }, onClick = onChange)
    }
}

/** Where to, how often, and what to do with photos of people. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Choices(model: AppModel, state: PhotoState, batch: PhotoBatch, onClose: () -> Unit) {
    val setup = state.setup ?: return
    val chosen = state.channels(batch)
    fun change(to: (PhotoBatch) -> PhotoBatch) = model.photos.change(batch.id, to)
    ModalBottomSheet(onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = colours.ground) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).navigationBarsPadding()) {
            Heading(Words.WHERE)
            Card {
                setup.channels.forEach { channel ->
                    val on = channel.id in chosen
                    // one that stopped working can still be taken off
                    val isOpen = channel.why == null || on
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 56.dp).toggleable(on, isOpen, Role.Switch) { yes ->
                            change { it.copy(channels = if (yes) chosen + channel.id else chosen - channel.id) }
                        },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        ChannelMark(channel.picture, channel.identifier, 32.dp)
                        Column(Modifier.weight(1f).padding(horizontal = 12.dp, vertical = 6.dp)) {
                            Text(Words.channel(model.opened?.phone?.names.orEmpty(), channel.identifier, channel.name), style = MaterialTheme.typography.titleSmall)
                            channel.why?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = colours.muted) }
                            if (model.isTest(channel.identifier)) TestLabel(Modifier.padding(top = 4.dp))
                        }
                        Switch(on, null, enabled = isOpen)
                    }
                }
            }
            Heading(Words.HOW_OFTEN)
            Card {
                Column(Modifier.selectableGroup()) {
                    for (days in listOf(1, 2, 7)) Pick(Words.pace(days), state.everyDays(batch) == days) { change { it.copy(everyDays = days) } }
                }
            }
            state.askAll(batch)?.let { all ->
                Heading(Words.YOUR_YES)
                Card {
                    Turn(Words.ASK_ALL, all) { yes -> change { it.copy(askAll = yes) } }
                    Text(Words.ASK_ALL_WHY, style = MaterialTheme.typography.bodySmall, color = colours.muted)
                }
            }
            if (state.askAll(batch) != true) Heading(Words.PEOPLE)
            if (state.askAll(batch) != true) Card {
                Turn(Words.ASK_PEOPLE, state.askPeople(batch)) { yes -> change { it.copy(askPeople = yes) } }
                Text(Words.ASK_CHILDREN, style = MaterialTheme.typography.bodySmall, color = colours.muted)
            }
            TextButton(onClose, Modifier.align(Alignment.CenterHorizontally).padding(vertical = 8.dp)) { Text(Words.DONE) }
        }
    }
}
