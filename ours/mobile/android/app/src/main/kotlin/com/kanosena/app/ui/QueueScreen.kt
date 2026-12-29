package com.kanosena.app.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
import com.kanosena.app.Board
import com.kanosena.app.Page
import com.kanosena.app.Queue
import com.kanosena.app.core.PostRow
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Words
import com.kanosena.app.core.byDay
import com.kanosena.app.core.failedPosts
import com.kanosena.app.more
import java.time.Instant
import kotlinx.coroutines.launch

@Composable
fun QueueScreen(model: AppModel, inside: PaddingValues) {
    val boards = model.boards ?: return
    val list = model.queue
    val now = rememberNow()
    // failed posts have no list of their own: they are in the calendar
    if (list == Queue.Attention) QueueList(model, boards.home, inside, now, { failedPosts(it.calendar, now) })
    else QueueList(model, boards.lists.getValue(list), inside, now, { it.posts }) { page ->
        if (page.more) item("more ${page.page}") {
            val board = boards.lists.getValue(list)
            var problem by remember { mutableStateOf<Problem?>(null) }
            // waits for a refresh that is still running
            LaunchedEffect(page.page, board.loading, problem) {
                if (board.loading || problem != null) return@LaunchedEffect
                try {
                    board.more { model.api.posts(list.state!!, it) }
                } catch (it: Problem) {
                    problem = it
                    if (it is Problem.SignedOut || it is Problem.NotYours) model.failed(it)
                }
            }
            problem?.let { Trouble(it) { problem = null } } ?: Loading(1)
        }
    }
}

@Composable
private fun <T> QueueList(model: AppModel, board: Board<T>, inside: PaddingValues, now: Instant, posts: (T) -> List<PostRow>, after: LazyListScope.(T) -> Unit = {}) {
    val scope = rememberCoroutineScope()
    val today = now.atZone(model.zone).toLocalDate()
    Refreshing(model, board, inside) {
        item("top") {
            Text(Words.QUEUE, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineLarge)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Queue.entries.forEach { FilterChip(model.queue == it, { model.queue = it }, { Text(Words.queue(it.ordinal)) }, Modifier.shownWhen(model.queue == it)) }
            }
            Abroad(now, model.zone, Modifier.padding(top = 8.dp))
        }
        val value = board.value
        item("stale") { if (value != null) Stale(board, model, now) { scope.launch { model.refresh(board) } } }
        if (value == null) {
            item("wait") { board.problem?.let { Trouble(it, board.loading) { scope.launch { model.refresh(board) } } } ?: Loading() }
            return@Refreshing
        }
        val rows = posts(value)
        if (rows.isEmpty()) item("none") {
            when (model.queue) {
                Queue.Scheduled -> Empty(Words.NO_SCHEDULED, Words.NO_SCHEDULED_TEXT, Icons.Clock, Words.WRITE) { model.write() }
                Queue.Attention -> Empty(Words.NO_ATTENTION, Words.NO_ATTENTION_TEXT, Icons.Check)
                Queue.Drafts -> Empty(Words.NO_DRAFTS, Words.NO_DRAFTS_TEXT, Icons.Draft, Words.WRITE) { model.write() }
                Queue.Sent -> Empty(Words.NO_SENT, Words.NO_SENT_TEXT, Icons.Send)
            }
        }
        byDay(rows, model.zone).forEach { (day, those) ->
            item("day $day") { Heading(Words.dayHeading(day, today)) }
            items(those, { it.key }) { post -> PostCard(post, model, now, underDay = true) { model.go(Page.Post(post.group)) } }
        }
        after(value)
    }
}
