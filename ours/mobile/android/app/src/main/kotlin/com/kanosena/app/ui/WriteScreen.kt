package com.kanosena.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.kanosena.app.AppModel
import com.kanosena.app.core.Draft
import com.kanosena.app.core.Missing
import com.kanosena.app.core.PostCheck
import com.kanosena.app.core.PostState
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Room
import com.kanosena.app.core.SaveAs
import com.kanosena.app.core.Saved
import com.kanosena.app.core.Words
import com.kanosena.app.core.body
import com.kanosena.app.core.mainAction
import com.kanosena.app.core.missing
import com.kanosena.app.core.roomLeft
import java.time.Instant
import kotlinx.coroutines.delay

@Composable
fun WriteScreen(model: AppModel) {
    val draft = model.writing ?: return
    val opened = model.opened ?: return
    val now = rememberNow()
    var pressed by rememberSaveable { mutableStateOf(false) }
    var wrong by remember { mutableStateOf<String?>(null) }
    var changedElsewhere by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf<String?>(null) }
    val checks = checked(model, draft)
    // a save that may have worked can only be sent again as it was
    val open = draft.unsure == null && !model.saving
    val main = draft.mainAction()
    // nothing connected yet: the words are kept on this phone until there is
    val nowhere = draft.editing == null && opened.channels.isEmpty()

    // the free time went by while the owner was writing
    LaunchedEffect(now) { if (open && draft.nextFree && draft.time?.isBefore(now) == true) model.findTimeAgain() }
    // nobody answered: a little later they may
    val noTime = open && !nowhere && draft.nextFree && draft.time == null
    val owner = LocalLifecycleOwner.current
    if (noTime) LaunchedEffect(owner) {
        owner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                delay(15_000)
                model.findTimeAgain()
            }
        }
    }

    fun save(kind: SaveAs) {
        wrong = null
        // a time that has gone by would go out at once
        if (draft.tooLate(Instant.now())) return
        pressed = kind != SaveAs.DRAFT
        val missing = draft.missing(kind, opened.channels, opened.phone)
        if (draft.unsure == null && missing.isNotEmpty()) {
            wrong = missing.joinToString("\n") { Words.missing(it, model::label) }
            return
        }
        model.save(kind) {
            if (it is Saved.No) {
                changedElsewhere = it.changed
                wrong = Words.notSaved(it, model::label)
            }
        }
    }

    Column(Modifier.imePadding()) {
        BackBar(if (draft.editing == null) Words.NEW_POST else Words.EDIT_POST, model::leaveWriting, close = true) {
            // a scheduled post stays scheduled, and an assistant's post stays waiting
            val state = draft.editing?.state
            if (!nowhere && draft.editing?.waiting != true && (state == null || state == PostState.DRAFT)) {
                TextButton({ save(SaveAs.DRAFT) }, enabled = open) { Text(Words.button(SaveAs.DRAFT, null, now, model.zone)) }
            }
        }
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.readingWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                if (nowhere) FirstChannel(model) else ChooseChannels(model, draft, open)
                WordsBox(draft.text, Words.WRITE_HERE, open, tall = true) { words -> wrong = null; model.change { it.copy(text = words) } }
                roomLeft(draft, checks)?.let { Count(it, model.kind(it.channel)) }
                MediaRow(model, draft, open)
                if (draft.channels.size > 1 || draft.channels.any { it in draft.textFor }) OtherWords(model, draft, open)
                draft.channels.forEach { id -> Fields(model, draft, id, open) }
                // the rest is said when a button is pressed
                if (!pressed && open) draft.missing(main, opened.channels, opened.phone, now)
                    .filter { it is Missing.TooMany || it is Missing.VideoAlone || it is Missing.NoVideo }
                    .forEach { Note(Words.missing(it, model::label)) }
                checks.orEmpty().filterNot { it.emptyContent }.mapNotNull { Words.check(it, model.label(it.id)) }.forEach { Note(it) }
                if (!nowhere) When(model, draft, now, open) { picking = true }
            }
        }
        HorizontalDivider(color = colours.line)
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val unsure = draft.unsure
            val problem = wrong
            if (problem != null) Note(problem, danger = true, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                if (changedElsewhere) TextButton({ asking = "discard" }) { Text(Words.DROP_CHANGES) }
            }
            if (unsure != null && !model.saving) {
                val late = draft.tooLate(now)
                Note(if (late) Words.UNSURE_PAST else Words.UNSURE, danger = true, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                // "Post now" was asked a while ago, so it is asked again
                if (!late) MainButton(Words.AGAIN, Modifier.fillMaxWidth(), Icons.Repeat) { if (unsure.kind == SaveAs.NOW) asking = "now" else save(unsure.kind) }
                TextButton({ asking = "over" }, Modifier.align(Alignment.CenterHorizontally)) { Text(Words.START_OVER) }
            } else if (nowhere) Note(Words.KEPT_HERE) else Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                MainButton(Words.button(main, draft.time, now, model.zone), Modifier.weight(1f), busy = model.saving) { save(main) }
            }
        }
    }
    fun close() { asking = null }
    if (picking) PickTime(draft.time, model.zone, Words.CHOOSE, { picking = false }) { at ->
        picking = false
        wrong = null
        model.change { it.copy(at = at.toEpochMilli(), nextFree = false) }
    }
    when (asking) {
        "now" -> {
            val again = draft.editing?.takeIf { it.state == PostState.ERROR }
            Ask(if (again != null) Words.AGAIN_TITLE else Words.NOW_TITLE, again?.let { Words.checkFirst(model.kind(it.channel)) } ?: Words.nowText(draft.channels.map(model::label)), Words.POST_NOW, onClose = ::close) { save(SaveAs.NOW) }
        }
        "over" -> Ask(Words.START_OVER_TITLE, Words.START_OVER_TEXT, Words.START_OVER_YES, onClose = ::close, onYes = model::startOver)
        "discard" -> Ask(Words.DROP_TITLE, Words.DROP_TEXT, Words.DROP_CHANGES, danger = true, onClose = ::close) { model.discard(draft) }
    }
}

/** What the server thinks of it, asked a moment after the last change. */
@Composable
private fun checked(model: AppModel, draft: Draft): List<PostCheck>? {
    var checks by remember { mutableStateOf<List<PostCheck>?>(null) }
    val opened = model.opened
    LaunchedEffect(draft.text, draft.textFor, draft.channels, draft.media, draft.settings) {
        if (opened == null || draft.channels.isEmpty()) {
            checks = null
            return@LaunchedEffect
        }
        checks = checks?.filter { it.id in draft.channels }
        if (draft.isEmpty || draft.unsure != null || draft.media.any { it.uploaded == null }) return@LaunchedEffect
        delay(700)
        try {
            checks = model.api.check(draft.body(SaveAs.SCHEDULE, opened.channels, opened.phone))
        } catch (_: Problem) {
            // the save itself is checked again
        }
    }
    return checks
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChooseChannels(model: AppModel, draft: Draft, open: Boolean) {
    val opened = model.opened ?: return
    if (draft.editing != null) {
        val id = draft.editing!!.channel
        Row(verticalAlignment = Alignment.CenterVertically) {
            ChannelMark(model.channel(id)?.picture, model.channel(id)?.identifier.orEmpty(), 36.dp)
            Text(model.label(id), Modifier.padding(start = 10.dp), style = MaterialTheme.typography.titleSmall)
        }
        if (model.isTest(model.channel(id)?.identifier.orEmpty())) TestLabel()
        return
    }
    val (possible, others) = opened.channels.filter { it.works }.partition { opened.phone.about(it.identifier) != null }
    val context = LocalContext.current
    Column {
        Text(Words.POST_TO, style = MaterialTheme.typography.labelMedium, color = colours.muted)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            possible.forEach { channel ->
                val on = channel.id in draft.channels
                FilterChip(
                    on, {
                        model.change { it.copy(channels = if (on) it.channels - channel.id else it.channels + channel.id) }
                        if (draft.nextFree) model.findTime()
                    }, { Text(model.label(channel.id), Modifier.padding(vertical = 6.dp)) }, enabled = open,
                    leadingIcon = { ChannelMark(channel.picture, channel.identifier, 26.dp) },
                    trailingIcon = if (on) ({ androidx.compose.material3.Icon(Icons.Check, null, Modifier.padding(2.dp)) }) else null,
                )
            }
        }
        if (possible.isEmpty()) Text(Words.NO_CHANNEL, style = MaterialTheme.typography.bodyMedium)
        if (possible.isEmpty() || others.isNotEmpty()) TextButton({ context.website("/launches") }) {
            Text(if (others.isEmpty()) Words.ON_WEBSITE else Words.othersOnWebsite(others.map { model.label(it.id) }))
        }
        if (draft.channels.any { model.isTest(model.channel(it)?.identifier.orEmpty()) }) TestLabel()
    }
}

@Composable
private fun WordsBox(text: String, hint: String, open: Boolean, tall: Boolean = false, onChange: (String) -> Unit) {
    OutlinedTextField(
        text, onChange, Modifier.fillMaxWidth(), enabled = open, label = { Text(hint) }, minLines = if (tall) 5 else 3,
        shape = MaterialTheme.shapes.medium, textStyle = MaterialTheme.typography.bodyLarge,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
    )
}

@Composable
private fun Count(room: Room, name: String) {
    Text(Words.left(room, name), Modifier.fillMaxWidth(), style = MaterialTheme.typography.bodySmall, color = if (room.over) colours.problem else colours.muted, textAlign = androidx.compose.ui.text.style.TextAlign.End)
}

@Composable
private fun OtherWords(model: AppModel, draft: Draft, open: Boolean) {
    Column {
        draft.channels.forEach { id ->
            val own = draft.textFor[id]
            if (own == null) TextButton({ model.change { it.copy(textFor = it.textFor + (id to it.text)) } }, enabled = open) { Text(Words.justFor(model.label(id))) }
            else {
                WordsBox(own, Words.wordsFor(model.label(id)), open) { words -> model.change { it.copy(textFor = it.textFor + (id to words)) } }
                TextButton({ model.change { it.copy(textFor = it.textFor - id) } }, enabled = open) { Text(Words.SAME_WORDS) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun When(model: AppModel, draft: Draft, now: Instant, open: Boolean, onPick: () -> Unit) {
    var sending by remember { mutableStateOf(false) }
    val opened = model.opened ?: return
    var wrong by remember { mutableStateOf<String?>(null) }
    Card {
        Text(Words.WHEN, style = MaterialTheme.typography.bodySmall, color = colours.muted)
        val time = draft.time
        val past = time != null && time < now && draft.unsure == null
        Text(
            if (time == null) Words.NO_TIME_YET else Words.capital(Words.at(time, now, model.zone)),
            style = MaterialTheme.typography.titleMedium, color = if (past) colours.problem else colours.ink,
        )
        draft.editing?.repeatsEvery?.takeIf { it > 0 }?.let { Text(Words.repeats(it), style = MaterialTheme.typography.bodySmall, color = colours.muted) }
        FlowRow(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (draft.editing == null) FilterChip(draft.nextFree, { model.change { it.copy(nextFree = true) }; model.findTime() }, { Text(Words.NEXT_FREE) }, enabled = open)
            FilterChip(!draft.nextFree, onPick, { Text(Words.PICK_TIME) }, enabled = open)
            if (draft.editing?.waiting != true) TextButton({
                val missing = draft.missing(SaveAs.NOW, opened.channels, opened.phone)
                wrong = missing.takeIf { it.isNotEmpty() }?.joinToString("\n") { Words.missing(it, model::label) }
                if (missing.isEmpty()) sending = true
            }, enabled = open) { Text(Words.POST_NOW) }
        }
        wrong?.let { Text(it, color = colours.problem, style = MaterialTheme.typography.bodySmall) }
    }
    if (sending) Ask(Words.NOW_TITLE, Words.nowText(draft.channels.map(model::label)), Words.POST_NOW, onClose = { sending = false }) {
        model.save(SaveAs.NOW) { if (it is Saved.No) wrong = Words.notSaved(it, model::label) }
    }
}
