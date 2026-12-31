package com.kanosena.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
import com.kanosena.app.core.Media
import com.kanosena.app.core.PostGroup
import com.kanosena.app.core.Problem
import com.kanosena.app.core.SaveAs
import com.kanosena.app.core.Saved
import com.kanosena.app.core.Words
import com.kanosena.app.core.sameAgain
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** One waiting post at a time, with all of it on screen before the owner can say yes. */
@Composable
fun ApproveScreen(model: AppModel, first: String?) {
    val board = model.boards?.home ?: return
    val now = rememberNow()
    val scope = rememberCoroutineScope()
    // answered or put off here, so the next one comes up at once
    val gone = remember { mutableStateListOf<String>() }
    val waiting = board.value?.waiting?.waiting.orEmpty().sortedBy { it.at }.filter { it.id !in gone }
    // the server sends only the first ones, and some of those may have been put off
    val left = board.value?.waiting?.let { all -> all.total - all.waiting.count { it.id in gone } } ?: 0
    // the one being read stays, whatever else arrives meanwhile
    var reading by remember { mutableStateOf<String?>(null) }
    val post = waiting.firstOrNull { it.id == reading } ?: waiting.firstOrNull { it.group == first } ?: waiting.firstOrNull()
    LaunchedEffect(post?.id) { reading = post?.id }
    LaunchedEffect(model.changes) { model.refresh(board) }
    val more = post == null && (board.value?.waiting?.total ?: 0) > 0
    LaunchedEffect(more) {
        if (!more) return@LaunchedEffect
        model.refresh(board)
        // a later refresh may have the answer
        snapshotFlow { board.loading }.first { !it }
        // those that were put off come round again
        if (board.problem == null && board.value?.waiting?.waiting.orEmpty().all { it.id in gone }) gone.clear()
    }

    Column {
        BackBar(if (left > 1) Words.waitingLeft(left) else Words.APPROVE_TITLE, model::back)
        when {
            post != null -> key(post.id) { One(model, post.group, now, left > 1) { gone += post.id } }
            else -> Column(Modifier.padding(16.dp).readingWidth()) {
                // without the list nobody can say that all of it is done
                val unknown = board.value?.waiting == null
                val problem = board.problem ?: Problem.Broken(500).takeIf { board.value != null && unknown }
                if ((unknown || more) && problem != null) Trouble(problem, board.loading) { scope.launch { model.refresh(board) } }
                else if (unknown || more) Loading(1)
                else Empty(Words.ALL_ANSWERED, Words.ALL_ANSWERED_TEXT, Icons.Check, Words.DONE, model::back)
            }
        }
    }
}

@Composable
private fun One(model: AppModel, group: String, now: Instant, more: Boolean, onGone: () -> Unit) {
    var post by remember { mutableStateOf<PostGroup?>(null) }
    var problem by remember { mutableStateOf<Problem?>(null) }
    var pictures by remember { mutableStateOf(0) }
    var again by remember { mutableStateOf(0) }
    var picking by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    var website by remember { mutableStateOf(false) }
    var wrong by remember { mutableStateOf<String?>(null) }
    var playing by remember { mutableStateOf<Media?>(null) }
    var changed by remember { mutableStateOf(false) }
    val busy = model.saving || model.acting
    // the next post never appears under a finger that is still pressing
    var settled by remember { mutableStateOf(false) }
    // which pictures are really on screen: true, or false when one didn't load
    val shown = remember { mutableStateMapOf<String, Boolean>() }
    var at by remember { mutableStateOf<Instant?>(null) }
    val context = LocalContext.current
    LaunchedEffect(group, again) {
        try {
            problem = null
            val before = post
            val latest = model.load(group)
            // it was changed while they were reading: they say so before they can say yes
            if (before != null && before.version != latest.version) changed = true
            if (before?.version != latest.version) {
                post = latest
                at = latest.first.at
                settled = false
                delay(800)
            }
            settled = true
        } catch (it: Problem) {
            problem = it
            if (it is Problem.SignedOut || it is Problem.NotYours) model.failed(it)
        }
    }
    val loaded = post
    val time = at
    val needed = loaded?.posts.orEmpty().flatMap { it.media }.filterNot { it.isVideo }
    Column {
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.readingWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (loaded == null || time == null) problem?.let { Trouble(it) { again++ } } ?: Loading(1)
                else {
                    key(pictures) { WholePost(loaded, model, { item, there -> shown[item.path] = there }) { playing = it } }
                    if (needed.any { shown[it.path] == false }) Note(Words.NO_PICTURE, danger = true) { SoftButton(Words.AGAIN, Modifier.padding(top = 10.dp)) { shown.clear(); pictures++ } }
                    Card {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(if (time > now) Words.IF_APPROVED else Words.TIME_PASSED, style = MaterialTheme.typography.bodySmall, color = if (time > now) colours.muted else colours.problem)
                                Text(Words.capital(Words.at(time, now, model.zone)), style = MaterialTheme.typography.titleMedium)
                            }
                            TextButton({ picking = true }) { Text(Words.CHANGE_TIME) }
                        }
                    }
                    if (changed) Note(Words.CHANGED_HERE) { SoftButton(Words.SEEN, Modifier.padding(top = 10.dp)) { changed = false } }
                    wrong?.let { Note(it, danger = true) }
                }
            }
        }
        if (loaded != null && time != null) Column {
            HorizontalDivider(color = colours.line)
            Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp)) {
                // side by side whatever the size of the words, without breaking one in two
                val large = LocalDensity.current.fontScale > 1.3f
                TextAtMost(1.3f) { Row(Modifier.height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SoftButton(Words.EDIT, Modifier.weight(1f).fillMaxHeight(), Icons.Draft.takeUnless { large }, enabled = !busy) { if (!model.edit(loaded)) website = true }
                    MainButton(Words.APPROVE, Modifier.weight(1f).fillMaxHeight(), Icons.Check.takeUnless { large }, enabled = time > now && needed.all { shown[it.path] == true } && !changed && settled, busy = busy) {
                        val business = model.opened?.business?.id ?: return@MainButton
                        val same = sameAgain(loaded, business)?.copy(at = time.toEpochMilli()) ?: return@MainButton
                        wrong = null
                        model.save(same, SaveAs.SCHEDULE) { result ->
                            when (result) {
                                is Saved.Yes -> onGone()
                                is Saved.No -> if (result.changed) again++ else wrong = Words.notSaved(result, model::label)
                                is Saved.Unsure -> onGone()
                            }
                        }
                    }
                } }
                Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                    TextButton({ asking = true }, enabled = !busy) { Text(Words.NOT_THIS_ONE, color = colours.problem) }
                    if (more) TextButton(onGone) { Text(Words.LATER) }
                }
            }
        }
    }
    if (picking && loaded != null) PickTime(time, model.zone, Words.CHOOSE, { picking = false }) { at = it; picking = false }
    if (asking && loaded != null) Ask(Words.NOT_THIS_TITLE, Words.NOT_THIS_TEXT, Words.DELETE, danger = true, onClose = { asking = false }) { model.delete(loaded.row(model, null), onGone) }
    if (website) Ask(Words.WEBSITE_TITLE, Words.WEBSITE_TEXT, Words.OPEN, onClose = { website = false }) { context.website("/launches") }
    playing?.let { Player(it) { playing = null } }
}
