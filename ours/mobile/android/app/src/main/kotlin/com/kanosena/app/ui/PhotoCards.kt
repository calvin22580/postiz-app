package com.kanosena.app.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
import com.kanosena.app.Page
import com.kanosena.app.core.BatchState
import com.kanosena.app.core.PhotoState
import com.kanosena.app.core.Words
import java.time.Instant

/** On Home, right under the greeting: turning photos into posts, and how the last ones are getting on. */
fun LazyListScope.photoCards(model: AppModel, state: PhotoState, now: Instant, onChoose: () -> Unit) {
    // somebody new connects a channel first: that is the one next step
    if (state.setup?.on == true && (model.opened?.channels?.isNotEmpty() == true || state.setup?.batches?.isNotEmpty() == true)) item("photos") {
        Card(colour = colours.butter) {
            Text(Words.PHOTOS_TITLE, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge, color = colours.onButter)
            Text(if (state.setup?.askAll == true) Words.PHOTOS_TEXT_ASK else Words.PHOTOS_TEXT, Modifier.padding(top = 4.dp, bottom = 14.dp), style = MaterialTheme.typography.bodyMedium, color = colours.onButter)
            MainButton(Words.CHOOSE_PHOTOS, Modifier.fillMaxWidth(), Icons.Photo, onClick = onChoose)
            if (state.setup?.batches?.isNotEmpty() == true) TextButton({ model.go(Page.LastPhotos) }, Modifier.fillMaxWidth().padding(top = 4.dp).heightIn(min = 48.dp)) {
                Text(Words.lastPhotos(state.waiting), color = colours.onButter, textAlign = TextAlign.Center)
            }
        }
    }
    state.notice?.let { notice ->
        item("photo notice") {
            Card(colour = colours.violetSoft) {
                Text(notice, style = MaterialTheme.typography.bodyMedium)
                TextButton(model.photos::readNotice, Modifier.heightIn(min = 48.dp)) { Text(Words.FINE) }
            }
        }
    }
    items(state.unsent, { "phone ${it.id}" }) { batch ->
        StateCard(Words.phoneCard(batch, state), Icons.Photo) { model.go(Page.Batch(batch.id)) }
    }
    items(state.stuck, { "stuck ${it.id}" }) { result ->
        StateCard(Words.NOT_ALL_UNDONE to Words.stillThere(result.still), Icons.Alert) { model.go(Page.Photos(result.id)) }
    }
    items(state.writing, { "writing ${it.id}" }) { answer ->
        StateCard(Words.WRITING_POSTS to Words.writingFrom(answer.photos), Icons.Draft) { model.go(Page.Photos(state.root(answer.id))) }
    }
    items(state.news.mapNotNull(state::result), { "news ${it.id}" }) { result ->
        StateCard(Words.resultCard(result, state.remarks[result.id], now, model.zone), if (result.state == BatchState.FAILED || result.planned.isEmpty() && (result.needsYou + result.unused).isNotEmpty()) Icons.Alert else Icons.Check) {
            model.go(Page.Photos(result.id))
        }
    }
}

@Composable
private fun StateCard(words: Pair<String, String>, icon: ImageVector, onClick: () -> Unit) {
    Card(Modifier.semantics(mergeDescendants = true) { }, onClick, colours.violetSoft) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, null, Modifier.size(24.dp), tint = colours.violetText)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text(words.first, style = MaterialTheme.typography.titleSmall)
                Text(words.second, Modifier.padding(top = 2.dp), style = MaterialTheme.typography.bodySmall, color = colours.muted)
            }
            Icon(Icons.Next, null, Modifier.size(20.dp), tint = colours.muted)
        }
    }
}
