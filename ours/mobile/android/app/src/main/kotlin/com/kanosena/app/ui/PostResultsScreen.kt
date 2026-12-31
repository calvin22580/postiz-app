package com.kanosena.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import coil3.compose.AsyncImage
import com.kanosena.app.AppModel
import com.kanosena.app.Board
import com.kanosena.app.Page
import com.kanosena.app.core.ChannelResults
import com.kanosena.app.core.Count
import com.kanosena.app.core.Performance
import com.kanosena.app.core.PostResult
import com.kanosena.app.core.PostResults
import com.kanosena.app.core.Problem
import com.kanosena.app.core.ResultsChoice
import com.kanosena.app.core.ResultsFeed
import com.kanosena.app.core.ResultsSort
import com.kanosena.app.core.Totals
import com.kanosena.app.core.Words
import com.kanosena.app.core.bestInsight
import com.kanosena.app.core.instant
import java.time.Instant
import kotlinx.coroutines.launch

private val PERIODS = listOf(7, 30, 90)

/** How each post did, the best first, for all channels or one. */
@Composable
fun PostResultsScreen(model: AppModel, feed: ResultsFeed, performance: Board<Performance>, inside: PaddingValues) {
    val state by feed.state.collectAsStateWithLifecycle()
    val now = rememberNow()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    var again by remember { mutableIntStateOf(0) }
    val choice = state.choice
    LaunchedEffect(feed, choice, again, model.changes) { owner.repeatOnLifecycle(Lifecycle.State.STARTED) { feed.watch() } }
    LaunchedEffect(performance, model.changes) { model.refresh(performance) }
    val over = state.problem ?: state.problemMore
    LaunchedEffect(over) { if (over is Problem.SignedOut || over is Problem.NotYours) model.failed(over) }

    Refreshing(model, inside, { again++ }) {
        item("top") { ResultsTitle() }
        val data = state.data
        if (data == null) {
            item("wait") { state.problem?.let { Trouble(it, state.asking) { again++ } } ?: Loading() }
            return@Refreshing
        }
        item("choices") { Choices(model, data, choice, feed::choose) }
        // what is on screen belongs to another choice
        if (!state.isCurrent) state.problem?.let { problem ->
            item("trouble") { Trouble(problem, state.asking) { again++ } }
            return@Refreshing
        }
        state.problem?.let { problem -> item("stale") { Note(Words.problem(problem)) { TextButton({ again++ }, Modifier.padding(start = 18.dp)) { Text(Words.AGAIN) } } } }
        if (data.simulated) item("made up") { Note(Words.MADE_UP) }
        if (data.checking.left > 0) item("counting") { Note(Words.STILL_COUNTING, Icons.Clock, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
        val channel = data.channels.firstOrNull { it.id == data.channel }
        val faded = Modifier.alpha(if (state.isCurrent) 1f else 0.5f)
        channel?.let { about(it) { context.website() } }
        if (data.channels.isEmpty()) item("none") { Empty(Words.NO_RESULTS, Words.NO_RESULTS_TEXT, Icons.Results, Words.CONNECT) { context.website("/launches") } }
        else if (data.posts.value == 0L) item("none") {
            val longer = PERIODS.firstOrNull { it > data.days }
            Empty(Words.nothingWentOut(data.days), Words.NOTHING_WENT_OUT_TEXT, Icons.Results, longer?.let(Words::lookAt)) { feed.choose(choice.copy(days = longer ?: data.days)) }
        } else {
            if (channel?.noNumbers == null) item("totals") { InShort(data, faded) }
            if (channel == null) performance.value?.takeIf { bestInsight(it) != null }?.let { item("best") { Best(it) } }
            item("posts") { PostsHeading(data, choice, feed::choose) }
            items(data.list, { "post ${it.id}" }) { post -> PostNumbers(model, post, data.channels.firstOrNull { it.id == post.channelId }, now, faded) { model.go(Page.Post(post.group)) } }
            if (data.more > 0) item("more") {
                state.problemMore?.let { Trouble(it) { scope.launch { feed.more() } } }
                    ?: SoftButton(if (state.loadingMore) Words.LOADING else Words.SHOW_MORE, Modifier.fillMaxWidth(), enabled = !state.loadingMore && state.isCurrent) { scope.launch { feed.more() } }
            }
        }
        // its followers and its lines
        model.opened?.channels.orEmpty().firstOrNull { it.id == channel?.id && it.works && data.days in it.analyticsDays }?.let {
            item("over time") {
                Heading(Words.OVER_TIME)
                Numbers(model, it, data.days)
            }
        }
    }
}

@Composable
private fun Choices(model: AppModel, data: PostResults, choice: ResultsChoice, onChoose: (ResultsChoice) -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    if (data.channels.size > 1) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(choice.channel == null, { onChoose(choice.copy(channel = null)) }, { Text(Words.ALL_CHANNELS) })
        data.channels.forEach {
            FilterChip(choice.channel == it.id, { onChoose(choice.copy(channel = it.id)) }, { Text(model.label(it.id)) }, leadingIcon = { ChannelMark(it.picture, it.identifier, 22.dp) })
        }
    }
    HowFarBack(PERIODS, choice.days) { onChoose(choice.copy(days = it)) }
}

/** Why one channel has no numbers, or no new ones. */
private fun LazyListScope.about(channel: ChannelResults, connect: () -> Unit) {
    if (channel.noNumbers != null) item("no numbers") { Note(channel.noNumbers!!, Icons.Results) }
    else if (channel.reconnect) item("reconnect") { Reconnect(channel.name, channel.picture, channel.identifier, connect) }
}

/** Two beside each other, or one under the other when the text is large. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun InShort(data: PostResults, modifier: Modifier) = Column(modifier, verticalArrangement = Arrangement.spacedBy(12.dp)) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp), maxItemsInEachRow = if (largeText()) 1 else 2) {
        val posts = data.posts
        Tile(Words.POSTS, Words.counted(posts.value), listOfNotNull(posts.earlier?.let { Words.compared(posts.value, it) }), Words.said(posts.value), Modifier.weight(1f))
        Count.entries.forEach { count -> data.totals?.let { TotalTile(count, it, posts.counted, Modifier.weight(1f)) } }
    }
    Words.comparison(data.posts, data.days)?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = colours.muted) }
}

@Composable
private fun TotalTile(count: Count, totals: Totals, counted: Long, modifier: Modifier) {
    val total = totals[count]
    // the server leaves out only what can't be added up
    if (total == null) Tile(Words.name(count), null, listOf(if (count == Count.VIEWS) Words.OWN_WAY else Words.WE_DONT_KNOW), Words.name(count), modifier)
    else Tile(
        Words.name(count), Words.counted(total.value),
        listOfNotNull(total.earlier?.let { Words.compared(total.value!!, it) }, Words.outOf(total, counted)), Words.said(count, total.value), modifier,
    )
}

@Composable
private fun Tile(name: String, value: String?, below: List<String>, said: String, modifier: Modifier) =
    Card(modifier.clearAndSetSemantics { contentDescription = (listOf(said) + below).joinToString(". ") }) {
        Text(name, style = MaterialTheme.typography.bodySmall, color = colours.muted)
        value?.let { Text(it, Modifier.padding(top = 2.dp), style = if (it == Words.WE_DONT_KNOW) MaterialTheme.typography.titleMedium else MaterialTheme.typography.headlineSmall) }
        below.forEach { Text(it, Modifier.padding(top = 2.dp), style = MaterialTheme.typography.bodySmall) }
    }

@Composable
private fun PostsHeading(data: PostResults, choice: ResultsChoice, onChoose: (ResultsChoice) -> Unit) = Column {
    Heading(Words.YOUR_POSTS)
    // nothing to sort by without numbers
    if (data.posts.counted > 0) {
        var open by remember { mutableStateOf(false) }
        Box {
            TextButton({ open = true }, Modifier.offset(x = (-12).dp).heightIn(min = 48.dp)) {
                Text(Words.sortedBy(choice.sort))
                Icon(Icons.Filter, null, Modifier.padding(start = 8.dp).size(18.dp))
            }
            DropdownMenu(open, { open = false }) {
                ResultsSort.entries.forEach { sort ->
                    DropdownMenuItem({ Text(Words.sort(sort)) }, {
                        open = false
                        onChoose(choice.copy(sort = sort))
                    }, trailingIcon = { if (sort == choice.sort) Icon(Icons.Check, Words.CHOSEN, Modifier.size(20.dp)) })
                }
            }
        }
        if (choice.sort == ResultsSort.BEST) Text(Words.BEST_IS, style = MaterialTheme.typography.bodySmall, color = colours.muted)
    }
}

@Composable
private fun PostNumbers(model: AppModel, post: PostResult, channel: ChannelResults?, now: Instant, modifier: Modifier, onOpen: () -> Unit) = Card(modifier.semantics(mergeDescendants = true) { }, onOpen) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        post.picture?.let { AsyncImage(it, null, Modifier.size(56.dp).clip(RoundedCornerShape(12.dp)).background(colours.line), contentScale = ContentScale.Crop) }
        Column(Modifier.weight(1f)) {
            Text(post.text.ifBlank { Words.NO_WORDS }, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                if (channel != null) ChannelMark(null, channel.identifier, 16.dp)
                Text(
                    listOfNotNull(channel?.let { model.label(it.id) }, Words.stamp(instant(post.at), now, model.zone)).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall, color = colours.muted,
                )
            }
            if (post.repeats) Text(Words.REPEATS, style = MaterialTheme.typography.bodySmall, color = colours.muted)
        }
    }
    if (model.isTest(channel?.identifier.orEmpty())) TestLabel(Modifier.padding(top = 8.dp))
    if (channel?.noNumbers == null) Counts(post)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ColumnScope.Counts(post: PostResult) {
    if (!post.hasNumbers) Text(Words.NO_POST_NUMBERS, Modifier.padding(top = 10.dp), style = MaterialTheme.typography.bodySmall, color = colours.muted)
    else if (largeText()) Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Count.entries.forEach { count ->
            Row(Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = Words.said(count, post[count]) }, Arrangement.SpaceBetween) {
                Text(Words.name(count), style = MaterialTheme.typography.bodySmall, color = colours.muted)
                Amount(post[count])
            }
        }
    } else FlowRow(Modifier.fillMaxWidth().padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp), maxItemsInEachRow = 3) {
        Count.entries.forEach { count ->
            Column(Modifier.weight(1f).clearAndSetSemantics { contentDescription = Words.said(count, post[count]) }) {
                Text(Words.name(count), style = MaterialTheme.typography.labelMedium, color = colours.muted)
                Amount(post[count])
            }
        }
        // keeps the last two under the first two
        Box(Modifier.weight(1f))
    }
}

@Composable
private fun Amount(value: Long?) =
    Text(Words.counted(value), style = if (value == null) MaterialTheme.typography.bodySmall else MaterialTheme.typography.titleSmall, color = if (value == null) colours.muted else colours.ink)

@Composable
private fun largeText() = LocalDensity.current.fontScale > 1.3f
