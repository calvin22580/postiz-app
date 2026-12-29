package com.kanosena.app.ui

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
import com.kanosena.app.Page
import com.kanosena.app.Push
import com.kanosena.app.Stage
import com.kanosena.app.Tab
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Words

@Composable
fun Shell(model: AppModel) {
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(model.said) {
        val words = model.said ?: return@LaunchedEffect
        snackbar.showSnackbar(words)
        if (model.said == words) model.said = null
    }
    val haptics = LocalHapticFeedback.current
    LaunchedEffect(model.sentNow) { if (model.sentNow > 0) haptics.performHapticFeedback(HapticFeedbackType.Confirm) }

    Box(Modifier.fillMaxSize().background(colours.ground).windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))) {
        when (model.stage) {
            Stage.Opening -> Box(Modifier.fillMaxSize(), Alignment.Center) {
                CircularProgressIndicator(Modifier.semantics { contentDescription = Words.LOADING }, color = colours.violetText)
            }
            Stage.SignedOut -> SignIn(model)
            Stage.Old -> Stop(Words.OLD_TITLE, Words.OLD_TEXT)
            Stage.Off -> Stop(Words.OFF_TITLE, Words.OFF_TEXT, Words.AGAIN, model::open)
            Stage.Stuck -> Stop(Words.STUCK_TITLE, Words.problem(model.problem ?: Problem.Offline()), Words.AGAIN, model::open)
            Stage.Ready -> Inside(model)
        }
        // above the tabs or a page's own buttons
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 84.dp))
    }
    if (model.offerNews) OfferNews(model)
}

@Composable
private fun Stop(title: String, text: String, action: String? = null, onAction: () -> Unit = {}) {
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Spacer(Modifier.weight(1f))
        Mark(64.dp)
        Text(title, Modifier.padding(top = 20.dp), style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
        Text(text, Modifier.padding(top = 8.dp), color = colours.muted, textAlign = TextAlign.Center)
        if (action != null) MainButton(action, Modifier.padding(top = 24.dp), onClick = onAction)
        Spacer(Modifier.weight(1.4f))
    }
}

@Composable
private fun Inside(model: AppModel) {
    LaunchedEffect(model.changes, model.opened?.business?.id) { model.refreshChannels() }
    LaunchedEffect(model.changes, model.opened?.business?.id) { model.photos.refresh() }
    val page = model.pages.lastOrNull()
    val screens = rememberSaveableStateHolder()
    // a page under another one keeps its place, a closed one starts afresh
    val kept = remember { mutableSetOf<String>() }
    LaunchedEffect(model.pages.toList()) {
        val open = model.pages.map { "$it" }.toSet()
        (kept - open).forEach(screens::removeState)
        kept.clear()
        kept += open
    }
    if (page == null) {
        BackHandler(model.tab != Tab.Home) { model.tab = Tab.Home }
        Scaffold(containerColor = colours.ground, bottomBar = { Tabs(model) }) { inside ->
            screens.SaveableStateProvider(model.tab.name + model.opened?.business?.id) {
                when (model.tab) {
                    Tab.Home -> HomeScreen(model, inside)
                    Tab.Calendar -> CalendarScreen(model, inside)
                    Tab.Queue -> QueueScreen(model, inside)
                    Tab.Results -> ResultsScreen(model, inside)
                }
            }
            // so that nothing scrolls through the clock
            Spacer(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars).background(colours.ground))
        }
    } else {
        BackHandler { if (page is Page.Write) model.leaveWriting() else model.back() }
        screens.SaveableStateProvider("$page") {
            Box(Modifier.fillMaxSize().statusBarsPadding()) {
                when (page) {
                    is Page.Post -> PostScreen(model, page.group)
                    is Page.Approve -> ApproveScreen(model, page.group)
                    Page.Write -> WriteScreen(model)
                    Page.Notices -> NoticesScreen(model)
                    Page.Account -> AccountScreen(model)
                    is Page.Batch -> BatchScreen(model, page)
                    is Page.Photos -> PhotosScreen(model, page.id)
                    Page.LastPhotos -> LastPhotosScreen(model)
                }
            }
        }
    }
}

@Composable
private fun Tabs(model: AppModel) {
    Column(Modifier.background(colours.card)) {
        HorizontalDivider(color = colours.line)
        Row(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 4.dp, vertical = 6.dp).selectableGroup(), verticalAlignment = Alignment.CenterVertically) {
            TabItem(model, Tab.Home, Icons.Home, Words.HOME)
            TabItem(model, Tab.Calendar, Icons.Calendar, Words.CALENDAR)
            Box(Modifier.weight(1f), Alignment.Center) {
                FloatingActionButton({ model.write() }, Modifier.size(56.dp), containerColor = colours.violet, contentColor = androidx.compose.ui.graphics.Color.White) {
                    Icon(Icons.Plus, Words.WRITE, Modifier.size(28.dp))
                }
            }
            TabItem(model, Tab.Queue, Icons.Queue, Words.QUEUE)
            TabItem(model, Tab.Results, Icons.Results, Words.RESULTS)
        }
    }
}

@Composable
private fun RowScope.TabItem(model: AppModel, tab: Tab, icon: ImageVector, name: String) {
    val on = model.tab == tab
    val tint = if (on) colours.violetText else colours.muted
    Column(
        Modifier.weight(1f).selectable(on, role = Role.Tab) { if (on) model.toTop++ else model.tab = tab }.padding(vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(icon, null, Modifier.size(24.dp), tint = tint)
        TextAtMost(1.15f) { Text(name, style = MaterialTheme.typography.labelSmall, color = tint, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    }
}

/** Asked once, after the first scheduled post. */
@Composable
private fun OfferNews(model: AppModel) {
    val context = LocalContext.current
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { if (it) model.refreshPush() }
    fun close() {
        model.choices.asked = true
        model.offerNews = false
    }
    AlertDialog(
        onDismissRequest = ::close,
        title = { Text(Words.NEWS_TITLE) },
        text = { Text(Words.NEWS_TEXT) },
        confirmButton = {
            TextButton({
                close()
                if (android.os.Build.VERSION.SDK_INT >= 33) ask.launch(android.Manifest.permission.POST_NOTIFICATIONS) else Push.settings(context)
            }) { Text(Words.NEWS_YES) }
        },
        dismissButton = { TextButton(::close) { Text(Words.NOT_NOW) } },
    )
}

/** The room a list keeps free around its cards. */
fun PaddingValues.around() = PaddingValues(start = 16.dp, end = 16.dp, top = calculateTopPadding() + 8.dp, bottom = calculateBottomPadding() + 24.dp)

/** Easy to read on a tablet too. */
fun Modifier.readingWidth() = this.widthIn(max = 640.dp)
