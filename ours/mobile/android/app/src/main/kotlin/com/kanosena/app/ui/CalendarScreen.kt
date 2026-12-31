package com.kanosena.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
import com.kanosena.app.Page
import com.kanosena.app.core.PostRow
import com.kanosena.app.core.PostState
import com.kanosena.app.core.Words
import com.kanosena.app.core.day
import com.kanosena.app.core.monthDays
import com.kanosena.app.core.weekOf
import java.time.LocalDate
import java.time.YearMonth
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CalendarScreen(model: AppModel, inside: PaddingValues) {
    val opened = model.opened ?: return
    var whole by rememberSaveable { mutableStateOf(false) }
    var only by rememberSaveable { mutableStateOf<String?>(null) }
    var filtering by remember { mutableStateOf(false) }
    var moving by remember { mutableStateOf<PostRow?>(null) }
    val now = rememberNow()
    val today = now.atZone(model.zone).toLocalDate()
    val month = YearMonth.from(model.day)
    val board = model.boards?.month(month) ?: return
    val scope = rememberCoroutineScope()
    val posts = board.value?.filter { only == null || it.channel.id == only }
    val byDay = posts.orEmpty().groupBy { it.day(model.zone) }
    val shown = byDay[model.day].orEmpty().sortedBy { it.at }
    fun step(by: Long) { model.day = if (whole) model.day.plusMonths(by) else model.day.plusWeeks(by) }

    Refreshing(model, board, inside) {
        item("top") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(Words.CALENDAR, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.headlineLarge)
                if (model.day != today) TextButton({ model.day = today }) { Text(Words.TODAY) }
                if (opened.channels.size > 1) Box {
                    IconButton({ filtering = true }, Modifier.size(48.dp)) {
                        Icon(Icons.Filter, only?.let { Words.onlyShowing(model.label(it)) } ?: Words.CHOOSE_CHANNEL, tint = if (only != null) colours.violetText else colours.ink)
                    }
                    DropdownMenu(filtering, { filtering = false }) {
                        DropdownMenuItem({ Text(Words.ALL_CHANNELS) }, { only = null; filtering = false }, trailingIcon = { if (only == null) Icon(Icons.Check, Words.CHOSEN) })
                        opened.channels.forEach { channel ->
                            DropdownMenuItem(
                                { Text(model.label(channel.id)) }, { only = channel.id; filtering = false },
                                leadingIcon = { ChannelMark(channel.picture, channel.identifier, 28.dp) },
                                trailingIcon = { if (only == channel.id) Icon(Icons.Check, Words.CHOSEN) },
                            )
                        }
                    }
                }
            }
            only?.let { Text(Words.onlyShowing(model.label(it)), style = MaterialTheme.typography.bodySmall, color = colours.violetText) }
        }
        item("which") {
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                listOf(Words.WEEK, Words.MONTH).forEachIndexed { i, name ->
                    SegmentedButton(whole == (i == 1), { whole = i == 1 }, SegmentedButtonDefaults.itemShape(i, 2)) { Text(name) }
                }
            }
        }
        item("days") {
            // room for seven days that are wide enough to press
            Card(inside = 4.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(Words.month(month), Modifier.weight(1f).padding(start = 12.dp).semantics { heading() }, style = MaterialTheme.typography.titleMedium)
                    IconButton({ step(-1) }, Modifier.size(48.dp)) { Icon(Icons.Back, if (whole) Words.MONTH_BEFORE else Words.WEEK_BEFORE, tint = colours.violetText) }
                    IconButton({ step(1) }, Modifier.size(48.dp)) { Icon(Icons.Next, if (whole) Words.MONTH_AFTER else Words.WEEK_AFTER, tint = colours.violetText) }
                }
                (if (whole) monthDays(month) else weekOf(model.day)).chunked(7).forEachIndexed { i, week ->
                    if (i == 0) TextAtMost(1.2f) { Row(Modifier.padding(bottom = 4.dp)) {
                        week.forEach { Text(Words.weekdayShort(it), Modifier.weight(1f), style = MaterialTheme.typography.labelSmall, color = colours.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center, maxLines = 1) }
                    } }
                    Row {
                        week.forEach { day ->
                            Day(day, today, day == model.day, whole && YearMonth.from(day) != month, posts?.let { byDay[day].orEmpty() }, Modifier.weight(1f)) { model.day = day }
                        }
                    }
                }
            }
        }
        if (Words.abroad(now, model.zone) != null) item("abroad") { Abroad(now, model.zone) }
        item("stale") { if (posts != null) Stale(board, model, now) { scope.launch { model.refresh(board) } } }
        item("day") { Heading(Words.dayHeading(model.day, today)) }
        if (posts == null) item("wait") { board.problem?.let { Trouble(it, board.loading) { scope.launch { model.refresh(board) } } } ?: Loading(2) }
        else if (shown.isEmpty()) item("none") {
            if (model.day < today) Empty(Words.NOTHING_THEN, Words.NOTHING_THEN_TEXT, Icons.Calendar)
            else Empty(Words.NOTHING_PLANNED, Words.NOTHING_PLANNED_TEXT, Icons.Calendar, Words.WRITE) { model.write(model.day) }
        }
        items(shown, { it.key }) { post ->
            PostCard(post, model, now, underDay = true, onMove = if (post.movable) ({ moving = post }) else null) { model.go(Page.Post(post.group)) }
        }
    }
    moving?.let { post ->
        PickTime(post.at, model.zone, Words.MOVE, { moving = null }, Words.checkFirst(model.kind(post.channel.id)).takeIf { post.state == PostState.ERROR }) { to ->
            moving = null
            model.move(post, to)
        }
    }
}

@Composable
private fun Day(day: LocalDate, today: LocalDate, chosen: Boolean, outside: Boolean, posts: List<PostRow>?, modifier: Modifier, onClick: () -> Unit) {
    val said = Words.daySaid(day, today, posts)
    Column(
        modifier.clip(MaterialTheme.shapes.small).clickable(onClick = onClick).heightIn(min = 52.dp)
            .semantics(mergeDescendants = true) { contentDescription = said; selected = chosen }.padding(vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(32.dp).clip(CircleShape).background(if (chosen) colours.violet else Color.Transparent), Alignment.Center) {
            TextAtMost(1.3f) { Text(
                "${day.dayOfMonth}", style = if (day == today) MaterialTheme.typography.titleSmall else MaterialTheme.typography.bodyMedium,
                color = if (chosen) Color.White else if (day == today) colours.violetText else if (outside) colours.muted else colours.ink,
            ) }
        }
        Row(Modifier.alpha(if (outside) 0.45f else 1f).padding(top = 3.dp).heightIn(min = 12.dp), horizontalArrangement = Arrangement.spacedBy(1.dp)) {
            val failed = posts.orEmpty().any { it.state == PostState.ERROR }
            if (failed) Icon(Icons.Alert, null, Modifier.size(12.dp), tint = colours.problem)
            posts.orEmpty().map { it.channel.identifier }.distinct().take(if (failed) 2 else 3).forEach { ChannelMark(null, it, 12.dp) }
        }
    }
}
