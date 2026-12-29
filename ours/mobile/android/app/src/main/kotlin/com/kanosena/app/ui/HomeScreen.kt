package com.kanosena.app.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kanosena.app.AppModel
import com.kanosena.app.Board
import com.kanosena.app.Page
import com.kanosena.app.Queue
import com.kanosena.app.Tab
import com.kanosena.app.core.Draft
import com.kanosena.app.core.Home
import com.kanosena.app.core.Words
import com.kanosena.app.core.homeOf
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.launch

/** Pull to refresh, and a refresh after every change, for one list. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun <T> Refreshing(model: AppModel, board: Board<T>, inside: PaddingValues, content: LazyListScope.() -> Unit) {
    LaunchedEffect(board, model.changes) { model.refresh(board) }
    Refreshing(model, inside, { model.refresh(board) }, content)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Refreshing(model: AppModel, inside: PaddingValues, onPull: suspend () -> Unit, content: LazyListScope.() -> Unit) {
    val scope = rememberCoroutineScope()
    var pulled by remember { mutableStateOf(false) }
    val list = rememberLazyListState()
    val before = remember { model.toTop }
    LaunchedEffect(model.toTop) { if (model.toTop != before) list.animateScrollToItem(0) }
    PullToRefreshBox(pulled, {
        scope.launch {
            pulled = true
            onPull()
            pulled = false
        }
    }, Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        LazyColumn(Modifier.fillMaxSize().readingWidth(), list, contentPadding = inside.around(), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
    }
}

@Composable
fun HomeScreen(model: AppModel, inside: PaddingValues) {
    val opened = model.opened ?: return
    val board = model.boards?.home ?: return
    val now = rememberNow()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var throwing by remember { mutableStateOf<Draft?>(null) }
    val home = board.value?.let { homeOf(it.calendar, opened.channels, it.waiting, it.captions, now, model.zone) }

    val photos by model.photos.state.collectAsStateWithLifecycle()
    // a phone's own limit is a hundred, and one alone has another picker
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia((photos.setup?.most ?: 10).coerceIn(2, 100))) { model.choosePhotos(it) }

    Refreshing(model, board, inside) {
        item("top") { Top(model, now) }
        photoCards(model, photos, now) { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly, isOrderedSelection = true)) }
        item("stale") { if (home != null) Stale(board, model, now) { scope.launch { model.refresh(board) } } }
        if (home == null) {
            item("wait") { board.problem?.let { Trouble(it, board.loading) { scope.launch { model.refresh(board) } } } ?: Loading() }
            return@Refreshing
        }
        if (home.noChannel) {
            item("connect") {
                FirstChannel(model)
            }
            unfinished(model) { throwing = it }
            return@Refreshing
        }
        unfinished(model) { throwing = it }
        attention(model, home, now) { context.website("/launches") }
        waiting(model, home, now) { context.website("/captions") }
        if (home.next.isNotEmpty()) {
            item("next") { Heading(Words.NEXT) }
            items(home.next, { "next ${it.key}" }) { post -> PostCard(post, model, now) { model.go(Page.Post(post.group)) } }
            item("all next") { SeeAll(model, Queue.Scheduled) }
        }
        item("week") { Week(model, home, now) }
    }
    throwing?.let { draft -> Ask(Words.THROW_AWAY_TITLE, Words.THROW_AWAY_TEXT, Words.THROW_AWAY, danger = true, onClose = { throwing = null }) { model.discard(draft) } }
}

@Composable
private fun Top(model: AppModel, now: Instant) {
    val business = model.opened?.business?.name.orEmpty()
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            TextAtMost(1.3f) { Text(Words.greeting(now, ZoneId.systemDefault()), Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineLarge) }
            Text(business, Modifier.padding(top = 2.dp), color = colours.muted, style = MaterialTheme.typography.bodyMedium)
            Abroad(now, model.zone, Modifier.padding(top = 4.dp))
        }
        IconButton({ model.go(Page.Notices) }, Modifier.size(48.dp)) {
            BadgedBox({ if (model.unread > 0) TextAtMost(1.2f) { Badge(containerColor = colours.problem, contentColor = colours.card) { Text(if (model.unread > 9) "9+" else "${model.unread}") } } }) {
                Icon(Icons.Bell, if (model.unread > 0) Words.unread(model.unread) else Words.NOTICES)
            }
        }
        Box(
            Modifier.size(48.dp).clip(CircleShape).background(colours.butter).clickable(role = Role.Button, onClickLabel = Words.ACCOUNT) { model.go(Page.Account) }
                .semantics { contentDescription = Words.ACCOUNT },
            Alignment.Center,
        ) { TextAtMost(1.3f) { Text(Words.initials(business), style = MaterialTheme.typography.labelMedium, color = colours.onButter) } }
    }
}

private fun LazyListScope.unfinished(model: AppModel, onThrow: (Draft) -> Unit) {
    if (model.unfinished.isEmpty()) return
    item("unfinished") { Heading(Words.UNFINISHED) }
    items(model.unfinished, { "draft ${it.id}" }) { draft ->
        Card(onClick = { model.resume(draft) }) {
            Text(draft.text.ifBlank { Words.unwritten(draft) }, maxLines = 2, style = MaterialTheme.typography.bodyMedium)
            if (draft.unsure != null) Text(Words.UNSURE_SHORT, Modifier.padding(top = 6.dp), color = colours.problem, style = MaterialTheme.typography.bodySmall)
            Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SoftButton(Words.CARRY_ON) { model.resume(draft) }
                // a post that may be saved isn't thrown away without looking
                if (draft.unsure == null) TextButton({ onThrow(draft) }) { Text(Words.THROW_AWAY, color = colours.problem) }
            }
        }
    }
}

private fun LazyListScope.attention(model: AppModel, home: Home, now: Instant, connect: () -> Unit) {
    if (home.attention == 0) return
    item("attention") { Heading(Words.ATTENTION) }
    items(home.failed.take(3), { "failed ${it.key}" }) { post -> PostCard(post, model, now) { model.go(Page.Post(post.group)) } }
    if (home.failed.size > 3) item("all failed") { SeeAll(model, Queue.Attention, home.failed.size) }
    items(home.reconnect, { "channel ${it.id}" }) { channel -> Reconnect(model.label(channel.id), channel.picture, channel.identifier, connect) }
}

@Composable
private fun SeeAll(model: AppModel, queue: Queue, count: Int? = null) = TextButton({
    model.queue = queue
    model.tab = Tab.Queue
}) { Text(Words.seeAll(count)) }

@Composable
fun Reconnect(name: String, picture: String?, identifier: String, connect: () -> Unit) = Card {
    Row(verticalAlignment = Alignment.CenterVertically) {
        ChannelMark(picture, identifier)
        Column(Modifier.padding(start = 12.dp)) {
            Text(name, style = MaterialTheme.typography.titleSmall)
            Text(Words.RECONNECT, style = MaterialTheme.typography.bodySmall, color = colours.problem)
        }
    }
    Text(Words.RECONNECT_TEXT, Modifier.padding(top = 10.dp), style = MaterialTheme.typography.bodyMedium)
    SoftButton(Words.ON_WEBSITE, Modifier.padding(top = 10.dp), Icons.Out, onClick = connect)
}

private fun LazyListScope.waiting(model: AppModel, home: Home, now: Instant, website: () -> Unit) {
    if (home.waiting.isEmpty() && home.written == 0) return
    item("waiting") { Heading(Words.waiting(home.waiting.size + home.written)) }
    items(home.waiting.take(2), { "waiting ${it.id}" }) { post ->
        Card(onClick = { model.go(Page.Approve(post.group)) }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                ChannelMark(post.channel.picture, post.channel.identifier)
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text(model.label(post.channel.id), style = MaterialTheme.typography.titleSmall)
                    Text(Words.planned(post.at, now, model.zone), style = MaterialTheme.typography.bodySmall, color = colours.muted)
                }
            }
            Text(post.text, Modifier.padding(top = 10.dp), maxLines = 3, style = MaterialTheme.typography.bodyMedium)
            if (model.isTest(post.channel.identifier)) TestLabel(Modifier.padding(top = 8.dp))
        }
    }
    if (home.waiting.isNotEmpty()) item("look") {
        MainButton(Words.lookThrough(home.waiting.size), Modifier.fillMaxWidth()) { model.go(Page.Approve(null)) }
    }
    if (home.written > 0) item("written") {
        Card {
            Text(Words.written(home.written), style = MaterialTheme.typography.bodyMedium)
            SoftButton(Words.ON_WEBSITE, Modifier.padding(top = 10.dp), Icons.Out, onClick = website)
        }
    }
}

@Composable
private fun Week(model: AppModel, home: Home, now: Instant) {
    val today = now.atZone(model.zone).toLocalDate()
    Heading(Words.THIS_WEEK)
    Card(Modifier.padding(top = 10.dp)) {
        home.week.forEach { (day, posts) ->
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(MaterialTheme.shapes.small).clickable {
                    model.day = day
                    model.tab = Tab.Calendar
                }.padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(Words.dayName(day, today), Modifier.weight(1f), style = if (posts > 0) MaterialTheme.typography.titleSmall else MaterialTheme.typography.bodyMedium)
                if (posts > 0) Text(Words.posts(posts), style = MaterialTheme.typography.bodySmall, color = colours.success)
                else TextButton({ model.write(day) }, Modifier.semantics { contentDescription = Words.addOn(Words.dayName(day, today)) }) { Text(Words.ADD) }
            }
        }
    }
}
