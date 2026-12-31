package com.kanosena.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
import com.kanosena.app.Page
import com.kanosena.app.core.Media
import com.kanosena.app.core.PostGroup
import com.kanosena.app.core.PostRow
import com.kanosena.app.core.PostState
import com.kanosena.app.core.Problem
import com.kanosena.app.core.RowChannel
import com.kanosena.app.core.SaveAs
import com.kanosena.app.core.Saved
import com.kanosena.app.core.Words
import com.kanosena.app.core.instant
import com.kanosena.app.core.loaded
import com.kanosena.app.core.readable
import com.kanosena.app.core.sameAgain
import java.time.Instant

/** What a loaded post looks like in a list, for its words and for moving it. */
fun PostGroup.row(model: AppModel, error: String?) = PostRow(
    id = first.id, content = first.content, date = first.publishDate, state = first.state, group = group, link = first.releaseURL,
    repeatsEvery = first.intervalInDays, madeBy = first.creationMethod, error = error,
    channel = RowChannel(integration, first.integration?.providerIdentifier.orEmpty(), first.integration?.name.orEmpty(), first.integration?.picture),
    whole = loaded(),
)

/** An assistant wrote it, and it waits for the owner's yes. */
private val PostGroup.isWaiting get() = first.state == PostState.DRAFT && calendarCheck != null

/** One thing it is waiting for, before changing or moving it. */
private val PostGroup.hasMain get() = first.state == PostState.DRAFT || first.state == PostState.ERROR

/** Exactly how it reads: every part of it, with whole pictures. */
@Composable
fun WholePost(post: PostGroup, model: AppModel, onPicture: (Media, Boolean) -> Unit = { _, _ -> }, onPlay: (Media) -> Unit) {
    val channel = post.first.integration
    Card {
        Row(verticalAlignment = Alignment.CenterVertically) {
            ChannelMark(channel?.picture, channel?.providerIdentifier.orEmpty(), modifier = Modifier)
            Column(Modifier.padding(start = 12.dp)) {
                Text(channel?.name ?: Words.A_CHANNEL, style = MaterialTheme.typography.titleMedium)
                Text(model.kind(post.integration), style = MaterialTheme.typography.bodySmall, color = colours.muted)
            }
        }
        post.posts.forEachIndexed { i, part ->
            if (i > 0) Text(Words.THEN, Modifier.padding(top = 16.dp), style = MaterialTheme.typography.labelMedium, color = colours.muted)
            val words = readable(part.content).trim()
            if (words.isNotEmpty()) SelectionContainer { Text(words, Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodyLarge) }
            if (part.media.isNotEmpty()) Pictures(part.media, onPlay, Modifier.padding(top = 12.dp), onPicture)
        }
        if (model.isTest(channel?.providerIdentifier.orEmpty())) TestLabel(Modifier.padding(top = 12.dp))
    }
}

@Composable
fun PostScreen(model: AppModel, group: String) {
    val busy = model.saving || model.acting
    var post by remember { mutableStateOf<PostGroup?>(null) }
    var problem by remember { mutableStateOf<Problem?>(null) }
    var again by remember { mutableStateOf(0) }
    var asking by remember { mutableStateOf<String?>(null) }
    var playing by remember { mutableStateOf<Media?>(null) }
    var saveProblem by remember { mutableStateOf<String?>(null) }
    val now = rememberNow()
    val context = LocalContext.current
    val error = model.boards?.reason(group)

    LaunchedEffect(group, again) {
        try {
            problem = null
            post = model.load(group)
        } catch (it: Problem) {
            problem = it
            if (it is Problem.SignedOut || it is Problem.NotYours) model.failed(it)
        }
    }
    fun edit() { if (post?.let(model::edit) != true) asking = "website" }
    val loaded = post?.takeIf { it.posts.isNotEmpty() }
    Column {
        BackBar(Words.POST, model::back)
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.readingWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (loaded == null) {
                    if (problem?.isGone == true) Empty(Words.POST_GONE, Words.POST_GONE_TEXT, Icons.Calendar, Words.GO_BACK) { model.changed(); model.back() }
                    else problem?.let { Trouble(it) { again++ } } ?: Loading(1)
                    return@Column
                }
                val row = loaded.row(model, error)
                val state = loaded.first.state
                // any time they choose would fail again until it is connected
                val connectsFirst = model.channel(loaded.integration)?.needsConnecting == true

                Row(Modifier.semantics(mergeDescendants = true) { }) {
                    Note(Words.line(row, now, model.zone), when (state) {
                        PostState.QUEUE -> Icons.Clock
                        PostState.PUBLISHED -> Icons.Check
                        PostState.ERROR -> Icons.Alert
                        PostState.DRAFT -> Icons.Draft
                    }, danger = state == PostState.ERROR) {
                        if (state == PostState.ERROR) Text(error ?: Words.NO_REASON, Modifier.padding(start = 30.dp, top = 4.dp), style = MaterialTheme.typography.bodySmall)
                        if (row.repeats) Text(Words.repeats(row.repeatsEvery!!), Modifier.padding(start = 30.dp, top = 4.dp), style = MaterialTheme.typography.bodySmall)
                    }
                }
                saveProblem?.let { Note(it, danger = true) }
                WholePost(loaded, model) { playing = it }

                if (loaded.siblings.isNotEmpty()) {
                    Heading(Words.ALSO_FOR)
                    loaded.siblings.filter { it.posts.isNotEmpty() }.forEach { other ->
                        Card(onClick = { model.go(Page.Post(other.group)) }) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                ChannelMark(model.channel(other.integration)?.picture, model.channel(other.integration)?.identifier.orEmpty(), 32.dp)
                                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                                    Text(model.label(other.integration), style = MaterialTheme.typography.titleSmall)
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        StateMark(other.first.state)
                                        Text(Words.state(other.first.state), Modifier.padding(start = 5.dp), style = MaterialTheme.typography.bodySmall, color = colours.muted)
                                    }
                                }
                            }
                        }
                    }
                }

                val wide = Modifier.fillMaxWidth()
                if (state == PostState.PUBLISHED) {
                    loaded.first.releaseURL?.takeIf { it.startsWith("https://") }?.let { link ->
                        MainButton(Words.viewOn(model.opened?.phone?.names?.get(row.channel.identifier)), wide, Icons.Out) { context.website(link) }
                    }
                    SoftButton(Words.SEE_RESULTS, wide, Icons.Results) { model.pages.clear(); model.tab = com.kanosena.app.Tab.Results }
                } else {
                    if (loaded.hasMain) SoftButton(Words.EDIT, wide, Icons.Draft, enabled = !busy) { edit() }
                    if (state == PostState.ERROR) { if (row.movable && !connectsFirst) SoftButton(Words.NEW_TIME, wide, Icons.Calendar, enabled = !busy) { asking = "again" } }
                    else if (!loaded.isWaiting) SoftButton(Words.POST_NOW, wide, Icons.Send, enabled = !busy) { asking = "now" }
                }
                SoftButton(Words.DELETE, wide, Icons.Bin, danger = true, enabled = !busy) { asking = "delete" }
                if (state == PostState.PUBLISHED) Spacer(Modifier.navigationBarsPadding())
            }
        }
        // what they most likely came for, always within reach of a thumb: the photo above it can be taller than the screen
        if (loaded != null && loaded.first.state != PostState.PUBLISHED) {
            HorizontalDivider(color = colours.line)
            Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp), Arrangement.spacedBy(8.dp)) {
                val wide = Modifier.fillMaxWidth()
                val state = loaded.first.state
                if (loaded.isWaiting) MainButton(Words.LOOK_AND_APPROVE, wide, Icons.Check) { model.go(Page.Approve(loaded.group)) }
                else if (state == PostState.ERROR && model.channel(loaded.integration)?.needsConnecting == true) MainButton(Words.connect(model.kind(loaded.integration)), wide, Icons.Out) { context.website("/launches") }
                else if (state == PostState.ERROR) MainButton(Words.AGAIN, wide, Icons.Repeat, busy = busy) { asking = "now" }
                else if (state == PostState.DRAFT) MainButton(Words.SCHEDULE_IT, wide, Icons.Clock, busy = busy) { asking = "again" }
                else {
                    val changes: @Composable (Modifier) -> Unit = { each ->
                        SoftButton(Words.EDIT, each, Icons.Draft, enabled = !busy) { edit() }
                        if (loaded.row(model, error).movable) SoftButton(Words.MOVE, each, Icons.Calendar, enabled = !busy) { asking = "move" }
                    }
                    if (LocalDensity.current.fontScale > 1.3f) changes(wide) else Row(wide, Arrangement.spacedBy(10.dp)) { changes(Modifier.weight(1f)) }
                }
            }
        }
    }
    if (loaded != null) {
        val row = loaded.row(model, error)
        val state = loaded.first.state
        val name = model.label(loaded.integration)
        val platform = model.kind(loaded.integration)
        fun send(kind: SaveAs, at: Instant?) {
            val same = sameAgain(loaded, model.opened?.business?.id ?: return) ?: return
            model.save(at?.let { same.copy(at = it.toEpochMilli()) } ?: same, kind) { result ->
                when (result) {
                    is Saved.Yes -> Unit
                    is Saved.No -> { saveProblem = Words.notSaved(result, model::label); if (result.changed) again++ }
                    // it waits on Home, where trying again can't post it twice
                    is Saved.Unsure -> model.close(Page.Post(group))
                }
            }
        }
        fun close() { asking = null }
        when (asking) {
            "move" -> PickTime(row.at, model.zone, Words.MOVE, ::close) { close(); model.move(row, it) { model.close(Page.Post(group)) } }
            "again" -> PickTime(row.at, model.zone, Words.SCHEDULE, ::close, Words.checkFirst(platform).takeIf { state == PostState.ERROR }) { close(); send(SaveAs.SCHEDULE, it) }
            "now" -> if (state == PostState.ERROR) Ask(Words.AGAIN_TITLE, Words.againText(error, platform), Words.POST_NOW, onClose = ::close) { send(SaveAs.NOW, null) }
            else Ask(Words.NOW_TITLE, Words.nowText(listOf(name)), Words.POST_NOW, onClose = ::close) { send(SaveAs.NOW, null) }
            "delete" -> Ask(Words.DELETE_TITLE, Words.deleteText(name, row.repeats, state == PostState.PUBLISHED), Words.DELETE, danger = true, onClose = ::close) { model.delete(row) { model.close(Page.Post(group)) } }
            "website" -> Ask(Words.WEBSITE_TITLE, Words.WEBSITE_TEXT, Words.OPEN, onClose = ::close) { context.website("/launches") }
        }
    }
    playing?.let { Player(it) { playing = null } }
}
