package com.kanosena.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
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
    // the one being read stays, whatever else arrives meanwhile
    var reading by remember { mutableStateOf<String?>(null) }
    val post = waiting.firstOrNull { it.id == reading } ?: waiting.firstOrNull { it.group == first } ?: waiting.firstOrNull()
    LaunchedEffect(post?.id) { reading = post?.id }
    LaunchedEffect(model.changes) { model.refresh(board) }

    Column {
        BackBar(if (waiting.size > 1) Words.waitingLeft(waiting.size) else Words.APPROVE_TITLE, model::back)
        when {
            post != null -> key(post.id) { One(model, post.group, now, waiting.size > 1) { gone += post.id } }
            else -> Column(Modifier.padding(16.dp).readingWidth()) {
                val problem = board.problem
                if (board.value == null && problem != null) Trouble(problem) { scope.launch { model.refresh(board) } }
                else if (board.value == null) Loading(1)
                else Empty(Words.ALL_ANSWERED, Words.ALL_ANSWERED_TEXT, Icons.Check, Words.DONE, model::back)
            }
        }
    }
}

@Composable
private fun One(model: AppModel, group: String, now: Instant, more: Boolean, onGone: () -> Unit) {
    var post by remember { mutableStateOf<PostGroup?>(null) }
    var problem by remember { mutableStateOf<Problem?>(null) }
    var again by remember { mutableStateOf(0) }
    var picking by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    var website by remember { mutableStateOf(false) }
    var wrong by remember { mutableStateOf<String?>(null) }
    var playing by remember { mutableStateOf<Media?>(null) }
    var pictureMissing by remember { mutableStateOf(false) }
    var at by remember { mutableStateOf<Instant?>(null) }
    val context = LocalContext.current
    LaunchedEffect(group, again) {
        try {
            problem = null
            pictureMissing = false
            post = model.load(group).also { at = at ?: it.first.at }
        } catch (it: Problem) {
            problem = it
            if (it is Problem.SignedOut || it is Problem.NotYours) model.failed(it)
        }
    }
    val loaded = post
    val time = at
    Column {
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.readingWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (loaded == null || time == null) problem?.let { Trouble(it) { again++ } } ?: Loading(1)
                else {
                    WholePost(loaded, model, { pictureMissing = true }) { playing = it }
                    if (pictureMissing) Note(Words.NO_PICTURE, danger = true) { SoftButton(Words.AGAIN, Modifier.padding(top = 10.dp)) { post = null; again++ } }
                    Card {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(if (time > now) Words.IF_APPROVED else Words.TIME_PASSED, style = MaterialTheme.typography.bodySmall, color = if (time > now) colours.muted else colours.problem)
                                Text(Words.capital(Words.at(time, now, model.zone)), style = MaterialTheme.typography.titleMedium)
                            }
                            TextButton({ picking = true }) { Text(Words.CHANGE_TIME) }
                        }
                    }
                    wrong?.let { Note(it, danger = true) }
                }
            }
        }
        if (loaded != null && time != null) Column {
            HorizontalDivider(color = colours.line)
            Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SoftButton(Words.EDIT, Modifier.weight(1f), Icons.Draft, enabled = !model.saving) { if (!model.edit(loaded)) website = true }
                    MainButton(Words.APPROVE, Modifier.weight(1f), Icons.Check, enabled = time > now && !pictureMissing, busy = model.saving) {
                        val business = model.opened?.business?.id ?: return@MainButton
                        val same = sameAgain(loaded, business)?.copy(at = time.toEpochMilli()) ?: return@MainButton
                        wrong = null
                        model.save(same, SaveAs.SCHEDULE) { result ->
                            when (result) {
                                Saved.Yes -> onGone()
                                is Saved.No -> if (result.changed) { model.said = Words.CHANGED_HERE; post = null; again++ } else wrong = result.reason ?: Words.NOT_SAVED
                                is Saved.Unsure -> onGone()
                            }
                        }
                    }
                }
                Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                    TextButton({ asking = true }, enabled = !model.saving) { Text(Words.NOT_THIS_ONE, color = colours.problem) }
                    if (more) TextButton(onGone) { Text(Words.LATER) }
                }
            }
        }
    }
    if (picking && loaded != null) PickTime(time, model.zone, Words.CHOOSE, { picking = false }) { at = it; picking = false }
    if (asking) Ask(Words.NOT_THIS_TITLE, Words.NOT_THIS_TEXT, Words.DELETE, danger = true, onClose = { asking = false }) { model.delete(group, onGone) }
    if (website) Ask(Words.WEBSITE_TITLE, Words.WEBSITE_TEXT, Words.OPEN, onClose = { website = false }) { context.website("/launches") }
    playing?.let { Player(it) { playing = null } }
}
