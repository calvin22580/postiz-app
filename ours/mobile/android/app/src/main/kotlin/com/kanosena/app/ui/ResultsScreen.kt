package com.kanosena.app.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
import com.kanosena.app.Board
import com.kanosena.app.core.Channel
import com.kanosena.app.core.Metric
import com.kanosena.app.core.Performance
import com.kanosena.app.core.Words
import com.kanosena.app.core.bestInsight
import kotlinx.coroutines.launch

@Composable
fun ResultsScreen(model: AppModel, inside: PaddingValues) {
    val boards = model.boards ?: return
    val status = boards.resultsStatus
    LaunchedEffect(status, model.changes) { model.refresh(status) }
    when {
        status.value?.on == true -> PostResultsScreen(model, boards.postResults, boards.performance, inside)
        status.value == null && status.problem == null -> Refreshing(model, inside, {}) {
            item("top") { ResultsTitle() }
            item("wait") { Loading() }
        }
        else -> ChannelNumbers(model, boards.performance, inside)
    }
}

@Composable
fun ResultsTitle() = Text(Words.RESULTS, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineLarge)

/** For a server that has no numbers for each post. */
@Composable
private fun ChannelNumbers(model: AppModel, board: Board<Performance>, inside: PaddingValues) {
    val now = rememberNow()
    val scope = rememberCoroutineScope()
    val channels = model.opened?.channels.orEmpty().filter { it.analyticsDays.isNotEmpty() && !it.disabled }
    var id by rememberSaveable { mutableStateOf<String?>(null) }
    val channel = channels.firstOrNull { it.id == id } ?: channels.firstOrNull()
    var again by remember { mutableIntStateOf(0) }
    val context = LocalContext.current
    Refreshing(model, board, inside) {
        item("top") { ResultsTitle() }
        item("stale") { if (board.value != null) Stale(board, model, now) { again++; scope.launch { model.refresh(board) } } }
        if (channel != null) board.value?.let { item("best") { Best(it) } }
        if (channel == null) item("none") { Empty(Words.NO_RESULTS, Words.NO_RESULTS_TEXT, Icons.Results, Words.CONNECT) { context.website("/launches") } }
        else {
            item("channels") {
                Heading(Words.EACH_CHANNEL)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    channels.forEach { FilterChip(it.id == channel.id, { id = it.id }, { Text(model.label(it.id)) }, leadingIcon = { ChannelMark(it.picture, it.identifier, 22.dp) }) }
                }
            }
            item("numbers") {
                var days by rememberSaveable(channel.id) { mutableStateOf(channel.analyticsDays.firstOrNull { it == 30 } ?: channel.analyticsDays.first()) }
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    HowFarBack(channel.analyticsDays, days) { days = it }
                    Numbers(model, channel, days, again, board.problem != null)
                }
            }
        }
    }
}

/** What did well, in words, and only from what the server measured. */
@Composable
fun Best(performance: Performance) {
    Card {
        val best = bestInsight(performance)
        if (best != null) {
            Text(Words.insight(best), style = MaterialTheme.typography.titleLarge)
            Text(Words.basedOn(best.posts), Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodyMedium, color = colours.muted)
        } else {
            Text(if (performance.enough) Words.NO_DIFFERENCE else Words.TOO_EARLY, style = MaterialTheme.typography.titleLarge)
            if (!performance.enough) Text(Words.notEnough(performance), Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodyMedium, color = colours.muted)
        }
        if (performance.source == "simulated") Text(Words.MADE_UP, Modifier.padding(top = 8.dp), style = MaterialTheme.typography.bodySmall, color = colours.problem)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HowFarBack(choices: List<Int>, days: Int, onChoose: (Int) -> Unit) = SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
    choices.forEachIndexed { i, length ->
        SegmentedButton(days == length, { onChoose(length) }, SegmentedButtonDefaults.itemShape(i, choices.size)) { TextAtMost(1.2f) { Text(Words.days(length)) } }
    }
}

/** What the channel itself says, such as its followers, day by day. `isSaid`: the top of the page already says what is wrong. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Numbers(model: AppModel, channel: Channel, days: Int, again: Int = 0, isSaid: Boolean = false) {
    val board = model.boards?.numbers(channel.id, days) ?: return
    val now = rememberNow()
    val scope = rememberCoroutineScope()
    fun again() { scope.launch { model.refresh(board) } }
    LaunchedEffect(board, again, model.changes) { model.refresh(board) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (model.isTest(channel.identifier)) Note(Words.MADE_UP)
        val shown = board.value?.filter { it.total != null }
        if (shown != null && !isSaid) Stale(board, model, now, ::again)
        when {
            shown == null -> board.problem?.let { Trouble(it, board.loading, ::again) } ?: Loading(2)
            shown.isEmpty() -> Empty(Words.NO_NUMBERS, Words.NO_NUMBERS_TEXT, Icons.Results)
            else -> FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp), maxItemsInEachRow = 2) {
                shown.forEach { metric ->
                    Card(Modifier.weight(1f).fillMaxRowHeight().widthIn(min = 150.dp).semantics(mergeDescendants = true) { }) {
                        Text(metric.label, style = MaterialTheme.typography.bodySmall, color = colours.muted)
                        Text(Words.number(metric), Modifier.padding(top = 2.dp), style = MaterialTheme.typography.headlineSmall)
                        metric.change?.let {
                            Row(Modifier.padding(top = 2.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                if (it != 0) Icon(if (it > 0) Icons.Up else Icons.Down, null, Modifier.padding(top = 2.dp).size(16.dp))
                                Text(Words.change(it, days), style = MaterialTheme.typography.bodySmall)
                            }
                        }
                        if (!metric.notDaily && metric.days.size > 2) Line(metric.days.map { it.second })
                    }
                }
            }
        }
    }
}

@Composable
private fun Line(values: List<Double>) {
    val colour = colours.violetText
    Canvas(Modifier.fillMaxWidth().padding(top = 10.dp).height(36.dp).clearAndSetSemantics { }) {
        val top = values.max()
        val low = minOf(values.min(), 0.0)
        val room = (top - low).takeIf { it > 0 } ?: 1.0
        val points = values.mapIndexed { i, value -> Offset(size.width * i / (values.size - 1), (size.height * (1 - (value - low) / room)).toFloat()) }
        val path = Path().apply { points.forEachIndexed { i, point -> if (i == 0) moveTo(point.x, point.y) else lineTo(point.x, point.y) } }
        drawPath(path, colour, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}
