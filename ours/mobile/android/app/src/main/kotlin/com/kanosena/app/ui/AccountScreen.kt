package com.kanosena.app.ui

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.kanosena.app.AppModel
import com.kanosena.app.Page
import com.kanosena.app.BuildConfig
import com.kanosena.app.Push
import com.kanosena.app.core.Words
import kotlinx.coroutines.launch

@Composable
fun AccountScreen(model: AppModel) {
    val opened = model.opened ?: return
    val context = LocalContext.current
    var leaving by remember { mutableStateOf(false) }
    Column {
        BackBar(Words.ACCOUNT, model::back)
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.readingWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Card {
                    Text(opened.business.name, style = MaterialTheme.typography.titleLarge)
                    Text(opened.email, style = MaterialTheme.typography.bodyMedium, color = colours.muted)
                }
                if (opened.businesses.size > 1) {
                    Heading(Words.BUSINESSES)
                    Card {
                        Column(Modifier.selectableGroup()) {
                            opened.businesses.forEach { business ->
                                Pick(business.name, business.id == opened.business.id) { if (business.id != opened.business.id) model.switchTo(business) }
                            }
                        }
                    }
                }
                Heading(Words.CHANNELS)
                Card {
                    if (opened.channels.isEmpty()) Text(Words.CONNECT_TEXT, color = colours.muted)
                    opened.channels.forEach { channel ->
                        Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
                            ChannelMark(channel.picture, channel.identifier, 32.dp)
                            Column(Modifier.padding(start = 12.dp)) {
                                Text(model.fullLabel(channel.id), style = MaterialTheme.typography.titleSmall)
                                val state = if (channel.disabled) Words.PAUSED else if (channel.needsConnecting) Words.RECONNECT else Words.CONNECTED_NOW
                                Text(state, style = MaterialTheme.typography.bodySmall, color = if (channel.works) colours.muted else colours.problem)
                            }
                        }
                    }
                    SoftButton(if (opened.channels.isEmpty()) Words.CONNECT else Words.MANAGE_CHANNELS, Modifier.padding(top = 8.dp), Icons.Out) { context.website("/launches") }
                }
                if (model.canNotify) {
                    Heading(Words.NEWS)
                    Card {
                        var sent by remember { mutableStateOf(model.choices.sent) }
                        var failed by remember { mutableStateOf(model.choices.failed) }
                        var other by remember { mutableStateOf(model.choices.other) }
                        // they may be back from the phone's settings
                        var allowed by remember { mutableStateOf(Push.allowed(context)) }
                        LifecycleResumeEffect(Unit) {
                            allowed = Push.allowed(context)
                            onPauseOrDispose { }
                        }
                        if (allowed) {
                            Turn(Words.NEWS_FAILED, failed) { failed = it; model.choices.failed = it; model.refreshPush() }
                            Turn(Words.NEWS_SENT, sent) { sent = it; model.choices.sent = it; model.refreshPush() }
                            Turn(Words.NEWS_OTHER, other) { other = it; model.choices.other = it; model.refreshPush() }
                        } else {
                            Text(Words.NEWS_OFF, style = MaterialTheme.typography.bodyMedium)
                            SoftButton(Words.PHONE_SETTINGS, Modifier.padding(top = 10.dp)) {
                                Push.settings(context)
                            }
                        }
                    }
                }
                Heading(Words.LOOK)
                Card {
                    Column(Modifier.selectableGroup()) {
                        for ((key, name) in listOf("phone" to Words.LOOK_PHONE, "light" to Words.LOOK_LIGHT, "dark" to Words.LOOK_DARK)) Pick(name, model.look == key) { model.look(key) }
                    }
                }
                Heading(Words.MORE)
                Card {
                    Go(Words.HELP_FIRST) { context.website("/help-first-post.html") }
                    Go(Words.HELP_PROBLEM) { context.website("/help-post-problem.html") }
                    Go(Words.HELP) { context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SENDTO, android.net.Uri.parse("mailto:support@kanosena.com")), null)) }
                    Go(Words.PRIVACY) { context.website("/privacy.html") }
                    Go(Words.TERMS) { context.website("/terms.html") }
                    Go(Words.SOURCE) { context.website("https://github.com/calvin22580/postiz-app") }
                    Go(Words.DELETE_ACCOUNT) { context.website("/settings?tab=global_settings") }
                }
                SoftButton(Words.SIGN_OUT, Modifier.fillMaxWidth()) { leaving = true }
                Text(Words.version(BuildConfig.VERSION_NAME), Modifier.align(Alignment.CenterHorizontally), style = MaterialTheme.typography.bodySmall, color = colours.muted)
            }
        }
    }
    if (leaving) Ask(Words.SIGN_OUT_TITLE, Words.SIGN_OUT_TEXT, Words.SIGN_OUT, onClose = { leaving = false }, onYes = model::signOut)
}

@Composable
fun Pick(name: String, on: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(on, role = Role.RadioButton, onClick = onClick), verticalAlignment = Alignment.CenterVertically) {
        RadioButton(on, null)
        Text(name, Modifier.padding(start = 12.dp, top = 6.dp, bottom = 6.dp))
    }
}

@Composable
fun Turn(name: String, on: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).toggleable(on, role = Role.Switch, onValueChange = onChange), verticalAlignment = Alignment.CenterVertically) {
        Text(name, Modifier.weight(1f).padding(end = 12.dp))
        Switch(on, null)
    }
}

@Composable
private fun Go(name: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button, onClick = onClick), verticalAlignment = Alignment.CenterVertically) {
        Text(name, Modifier.weight(1f))
        Icon(Icons.Out, null, Modifier.size(18.dp), tint = colours.muted)
    }
}

@Composable
fun NoticesScreen(model: AppModel) {
    val board = model.boards?.notices ?: return
    val context = LocalContext.current
    val now = rememberNow()
    val scope = rememberCoroutineScope()
    Column {
        BackBar(Words.NOTICES, model::back)
        Refreshing(model, board, PaddingValues()) {
            val value = board.value
            item("stale") { if (value != null) Stale(board, model, now) { scope.launch { model.refresh(board) } } }
            if (value == null) item("wait") { board.problem?.let { Trouble(it, board.loading) { scope.launch { model.refresh(board) } } } ?: Loading() }
            else if (value.notifications.isEmpty()) item("none") { Empty(Words.NO_NOTICES, Words.NO_NOTICES_TEXT, Icons.Bell) }
            else items(value.notifications) { notice ->
                val photos = notice.photos
                Card {
                    val phone = model.opened?.phone
                    val post = notice.post(phone?.test.orEmpty())
                    Text(Words.notice(notice.content, phone?.names.orEmpty()), style = MaterialTheme.typography.bodyMedium)
                    if (notice.isTest(phone?.test.orEmpty())) TestLabel(Modifier.padding(top = 8.dp))
                    Text(Words.stamp(notice.at, now, model.zone), Modifier.padding(top = 6.dp), style = MaterialTheme.typography.bodySmall, color = colours.muted)
                    if (post != null) SoftButton(Words.SEE_POST, Modifier.padding(top = 10.dp), Icons.Out) { context.website(post) }
                    if (notice.connects) SoftButton(Words.ON_WEBSITE, Modifier.padding(top = 10.dp), Icons.Out) { context.website() }
                    if (photos != null) SoftButton(Words.SEE_PHOTOS, Modifier.padding(top = 10.dp)) { model.go(Page.Photos(photos)) }
                }
            }
        }
    }
}
