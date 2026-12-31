package com.kanosena.app.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import coil3.compose.AsyncImage
import com.kanosena.app.AppModel
import com.kanosena.app.Board
import com.kanosena.app.BuildConfig
import com.kanosena.app.core.Media
import com.kanosena.app.core.PostRow
import com.kanosena.app.core.PostState
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Words
import com.kanosena.app.core.readable
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.delay

/** The time on the phone, a few times a minute, so "Goes out" becomes "Went out". */
@Composable
fun rememberNow(): Instant {
    var now by remember { mutableStateOf(Instant.now()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(20_000)
            now = Instant.now()
        }
    }
    return now
}

fun Context.website(path: String = "/") {
    val link = if (path.startsWith("https://") || path.startsWith("http://")) path else BuildConfig.SITE + path
    try {
        startActivity(Intent(Intent.ACTION_VIEW, link.toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        // no browser on this phone
    }
}

@Composable
fun Card(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, colour: Color = colours.card, onMove: (() -> Unit)? = null, inside: Dp = 16.dp, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(22.dp)
    Column(
        modifier.fillMaxWidth().clip(shape).background(colour).border(1.dp, colours.line, shape)
            .then(
                if (onClick == null) Modifier
                else if (onMove == null) Modifier.clickable(onClick = onClick)
                else Modifier.combinedClickable(onLongClickLabel = Words.MOVE, onLongClick = onMove, onClick = onClick)
            )
            .padding(inside),
        content = content,
    )
}

@Composable
fun Heading(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier.padding(top = 12.dp, bottom = 2.dp).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
}

/** In a row that scrolls: a notification can choose what is past the edge. */
@Composable
fun Modifier.shownWhen(chosen: Boolean): Modifier {
    val asker = remember { BringIntoViewRequester() }
    LaunchedEffect(chosen) { if (chosen) asker.bringIntoView() }
    return bringIntoViewRequester(asker)
}

@Composable
fun MainButton(text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, enabled: Boolean = true, busy: Boolean = false, onClick: () -> Unit) {
    Button(
        onClick, modifier.heightIn(min = 52.dp), enabled = enabled && !busy, contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
        colors = ButtonDefaults.buttonColors(containerColor = colours.violet, contentColor = Color.White),
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(20.dp).semantics { contentDescription = Words.WAIT }, color = colours.muted, strokeWidth = 2.dp)
        else if (icon != null) Icon(icon, null, Modifier.size(20.dp))
        if (busy || icon != null) Spacer(Modifier.width(10.dp))
        Text(text, textAlign = TextAlign.Center)
    }
}

@Composable
fun SoftButton(text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, danger: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    Button(
        onClick, modifier.heightIn(min = 48.dp), enabled = enabled, contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = if (danger) colours.problemSoft else colours.violetSoft,
            contentColor = if (danger) colours.problem else colours.violetText,
        ),
    ) {
        if (icon != null) {
            Icon(icon, null, Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, textAlign = TextAlign.Center)
    }
}

/** A channel's picture, with the mark of its kind. Said in words beside it, never here. */
@Composable
fun ChannelMark(picture: String?, identifier: String, size: Dp = 40.dp, modifier: Modifier = Modifier) {
    val kind = "${BuildConfig.SITE}/icons/platforms/$identifier.png"
    val own = picture?.takeIf { it.startsWith("http") }
    Box(modifier.size(size).clearAndSetSemantics { }) {
        AsyncImage(
            own ?: kind, null, Modifier.fillMaxSize().clip(RoundedCornerShape(size / 4)).background(colours.violetSoft),
            contentScale = ContentScale.Crop,
        )
        if (own != null) AsyncImage(
            kind, null,
            Modifier.align(Alignment.BottomEnd).size(size * 0.45f).clip(RoundedCornerShape(5.dp)).border(1.dp, colours.card, RoundedCornerShape(5.dp)),
        )
    }
}

@Composable
fun StateMark(state: PostState, modifier: Modifier = Modifier) {
    val (icon, tint) = when (state) {
        PostState.QUEUE -> Icons.Clock to colours.muted
        PostState.PUBLISHED -> Icons.Check to colours.success
        PostState.ERROR -> Icons.Alert to colours.problem
        PostState.DRAFT -> Icons.Draft to colours.muted
    }
    Icon(icon, null, modifier.size(16.dp), tint = tint)
}

/** One post in a list: channel, when, the first words, and why it didn't go out. */
@Composable
fun PostCard(post: PostRow, model: AppModel, now: Instant, underDay: Boolean = false, onMove: (() -> Unit)? = null, onClick: () -> Unit) {
    val names = model.opened?.phone?.names.orEmpty()
    val failed = post.state == PostState.ERROR
    Card(Modifier.semantics(mergeDescendants = true) { }, onClick, onMove = onMove) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            ChannelMark(post.channel.picture, post.channel.identifier)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text(if (model.channel(post.channel.id) != null) model.label(post.channel.id) else Words.channel(names, post.channel.identifier, post.channel.name), style = MaterialTheme.typography.titleSmall)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    StateMark(post.stateAt(now))
                    Text(if (underDay) Words.lineThatDay(post, now, model.zone) else Words.line(post, now, model.zone), style = MaterialTheme.typography.bodySmall, color = if (failed) colours.problem else colours.muted)
                }
            }
            Icon(Icons.Next, null, Modifier.size(20.dp), tint = colours.muted)
        }
        val words = readable(post.content).trim()
        Text(
            words.ifEmpty { Words.NO_WORDS }, Modifier.padding(top = 10.dp), style = MaterialTheme.typography.bodyMedium,
            color = if (words.isEmpty()) colours.muted else colours.ink, maxLines = 3, overflow = TextOverflow.Ellipsis,
        )
        if (failed) Text(post.error?.let { Words.named(Words.shown(it), model.opened?.phone?.names.orEmpty()) } ?: Words.NO_REASON, Modifier.padding(top = 8.dp), style = MaterialTheme.typography.bodySmall, color = colours.problem)
        if (model.isTest(post.channel.identifier)) TestLabel(Modifier.padding(top = 8.dp))
    }
}

@Composable
fun TestLabel(modifier: Modifier = Modifier) {
    Text(
        Words.TEST_CHANNEL, modifier.clip(RoundedCornerShape(8.dp)).background(colours.butter).padding(horizontal = 8.dp, vertical = 3.dp),
        style = MaterialTheme.typography.labelSmall, color = colours.onButter,
    )
}

@Composable
fun Note(text: String, icon: ImageVector = Icons.Alert, danger: Boolean = false, modifier: Modifier = Modifier, more: @Composable ColumnScope.() -> Unit = {}) {
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(if (danger) colours.problemSoft else colours.violetSoft).padding(14.dp)) {
        Row {
            Icon(icon, null, Modifier.size(20.dp), tint = if (danger) colours.problem else colours.violetText)
            Text(text, Modifier.padding(start = 10.dp), style = MaterialTheme.typography.bodyMedium, color = if (danger) colours.problem else colours.ink)
        }
        more()
    }
}

@Composable
fun Empty(title: String, text: String, icon: ImageVector, action: String? = null, onAction: () -> Unit = {}) {
    Card {
        Column(Modifier.fillMaxWidth().padding(vertical = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(icon, null, Modifier.size(36.dp), tint = colours.violetText)
            Text(title, Modifier.padding(top = 12.dp), style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
            Text(text, Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodyMedium, color = colours.muted, textAlign = TextAlign.Center)
            if (action != null) SoftButton(action, Modifier.padding(top = 16.dp), onClick = onAction)
        }
    }
}

/** Somebody new: before anything else, somewhere for their posts to go. */
@Composable
fun FirstChannel(model: AppModel) {
    val context = androidx.compose.ui.platform.LocalContext.current
    Card {
        Column(Modifier.fillMaxWidth().padding(top = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(Icons.Send, null, Modifier.size(36.dp), tint = colours.violetText)
            Text(Words.CONNECT_TITLE, Modifier.padding(top = 12.dp), style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
            Text(Words.CONNECT_TEXT, Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodyMedium, color = colours.muted, textAlign = TextAlign.Center)
            MainButton(Words.CONNECT, Modifier.fillMaxWidth().padding(top = 16.dp)) { context.website("/launches") }
            TextButton(model::changed, Modifier.padding(top = 4.dp).heightIn(min = 48.dp)) { Text(Words.CONNECTED) }
        }
    }
}

/** Grey shapes where the cards will be. */
@Composable
fun Loading(cards: Int = 3) {
    val still = reducedMotion()
    val pulse by rememberInfiniteTransition(label = "loading").animateFloat(
        0.55f, if (still) 0.55f else 1f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "loading",
    )
    Column(Modifier.semantics { contentDescription = Words.LOADING }, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        repeat(cards) {
            Card(Modifier.alpha(pulse)) {
                Row {
                    Box(Modifier.size(40.dp).clip(RoundedCornerShape(10.dp)).background(colours.line))
                    Column(Modifier.padding(start = 12.dp, top = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.size(120.dp, 12.dp).clip(CircleShape).background(colours.line))
                        Box(Modifier.size(80.dp, 10.dp).clip(CircleShape).background(colours.line))
                    }
                }
                Box(Modifier.padding(top = 14.dp).fillMaxWidth().height(12.dp).clip(CircleShape).background(colours.line))
            }
        }
    }
}

@Composable
fun reducedMotion(): Boolean {
    val context = androidx.compose.ui.platform.LocalContext.current
    return remember { android.provider.Settings.Global.getFloat(context.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
}

/** The signal comes back while they look at it. Not while a try is still on its way (`busy`): on a slow connection none would ever arrive. */
@Composable
private fun AgainByItself(problem: Problem, busy: Boolean, onAgain: () -> Unit) {
    val again by rememberUpdatedState(onAgain)
    val owner = LocalLifecycleOwner.current
    if (problem is Problem.Offline && !busy) LaunchedEffect(owner) {
        owner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                delay(15_000)
                again()
            }
        }
    }
}

@Composable
fun Trouble(problem: Problem, busy: Boolean = false, onAgain: () -> Unit) {
    AgainByItself(problem, busy, onAgain)
    Note(Words.problem(problem), danger = problem !is Problem.Offline) {
        SoftButton(Words.AGAIN, Modifier.padding(top = 10.dp), onClick = onAgain)
    }
}

/** Said once on a screen with times, while the phone's own clock says something else. */
@Composable
fun Abroad(now: Instant, zone: ZoneId, modifier: Modifier = Modifier) {
    Words.abroad(now, zone)?.let { Text(it, modifier, color = colours.muted, style = MaterialTheme.typography.bodySmall) }
}

/** Above a list that couldn't be refreshed: what is wrong, and how old it is. */
@Composable
fun <T> Stale(board: Board<T>, model: AppModel, now: Instant, onAgain: () -> Unit) {
    val problem = board.problem ?: return
    val from = board.from?.let(Instant::ofEpochMilli)
    AgainByItself(problem, board.loading, onAgain)
    Note(if (from == null) Words.problem(problem) else Words.stale(problem, from, now, model.zone)) {
        TextButton(onAgain, Modifier.padding(start = 18.dp)) { Text(Words.AGAIN) }
    }
}

@Composable
fun Pictures(media: List<Media>, onPlay: (Media) -> Unit, modifier: Modifier = Modifier, onPicture: (Media, Boolean) -> Unit = { _, _ -> }) {
    val one: @Composable (Media, Modifier) -> Unit = { item, inside ->
        Box(
            inside.clip(RoundedCornerShape(16.dp)).background(colours.line)
                .then(if (item.isVideo) Modifier.clickable(onClickLabel = Words.PLAY) { onPlay(item) } else Modifier),
            contentAlignment = Alignment.Center,
        ) {
            if (item.isVideo) {
                item.thumbnail?.let { AsyncImage(it, item.alt ?: Words.VIDEO, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
                Icon(
                    Icons.Play, if (item.thumbnail == null) item.alt ?: Words.VIDEO else null,
                    Modifier.size(56.dp).clip(CircleShape).background(Color(0xCC121212)).padding(14.dp), tint = Color.White,
                )
            } else AsyncImage(item.path, item.alt ?: Words.PHOTO, Modifier.fillMaxWidth(), contentScale = ContentScale.FillWidth, onSuccess = { onPicture(item, true) }, onError = { onPicture(item, false) })
        }
    }
    // whole pictures, one under the other: nothing about a post is hidden
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        media.forEach { item -> one(item, Modifier.fillMaxWidth().then(if (item.isVideo) Modifier.height(220.dp) else Modifier.heightIn(min = 80.dp))) }
    }
}

@Composable
fun BackBar(title: String, onBack: () -> Unit, close: Boolean = false, action: @Composable () -> Unit = {}) {
    TextAtMost(1.2f) { Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onBack, Modifier.size(48.dp)) { Icon(if (close) Icons.Close else Icons.Back, if (close) Words.CLOSE else Words.BACK) }
        Text(title, Modifier.weight(1f).padding(horizontal = 4.dp).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
        action()
    } }
}

@Composable
fun Mark(size: Dp) {
    Surface(Modifier.size(size), RoundedCornerShape(size / 4), colours.butter, border = BorderStroke(2.dp, colours.onButter)) {
        Image(Icons.Mark, null, Modifier.padding(size / 5), colorFilter = ColorFilter.tint(colours.onButter))
    }
}
