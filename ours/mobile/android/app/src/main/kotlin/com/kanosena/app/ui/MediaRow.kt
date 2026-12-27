package com.kanosena.app.ui

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import coil3.compose.AsyncImage
import com.kanosena.app.AppModel
import com.kanosena.app.core.Draft
import com.kanosena.app.core.DraftMedia
import com.kanosena.app.core.Media
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Words
import com.kanosena.app.core.text
import java.io.File

/** The camera app may write to the one file it is given, and to nothing else of ours. */
private fun Intent.handing(to: Uri) = apply {
    clipData = ClipData.newRawUri(null, to)
    addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
}
private class TakePhoto : ActivityResultContracts.TakePicture() {
    override fun createIntent(context: Context, input: Uri) = super.createIntent(context, input).handing(input)
}
private class TakeVideo : ActivityResultContracts.CaptureVideo() {
    override fun createIntent(context: Context, input: Uri) = super.createIntent(context, input).handing(input)
}

/** The photos and videos of the post being written, and the ways to add one. */
@Composable
fun MediaRow(model: AppModel, draft: Draft, open: Boolean) {
    val context = LocalContext.current
    var adding by remember { mutableStateOf(false) }
    var library by remember { mutableStateOf(false) }
    var looking by remember { mutableStateOf<String?>(null) }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(20)) { if (it.isNotEmpty()) model.add(it) }
    val photo = rememberLauncherForActivityResult(TakePhoto()) { model.fromCamera() }
    val video = rememberLauncherForActivityResult(TakeVideo()) { model.fromCamera() }
    fun take(movie: Boolean) {
        val to = FileProvider.getUriForFile(context, "${context.packageName}.files", model.forCamera(movie) ?: return)
        try {
            (if (movie) video else photo).launch(to)
        } catch (_: ActivityNotFoundException) {
            model.said = Words.NO_CAMERA
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (draft.media.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            draft.media.forEachIndexed { i, item -> Thumb(model, item, i, draft.media.size) { looking = item.key } }
        }
        Box {
            SoftButton(Words.ADD_MEDIA, icon = Icons.Photo, enabled = open) { adding = true }
            DropdownMenu(adding, { adding = false }) {
                fun item(run: () -> Unit) = { adding = false; run() }
                DropdownMenuItem({ Text(Words.FROM_PHONE) }, item { gallery.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)) }, leadingIcon = { Icon(Icons.Photo, null) })
                DropdownMenuItem({ Text(Words.TAKE_PHOTO) }, item { take(false) }, leadingIcon = { Icon(Icons.Camera, null) })
                DropdownMenuItem({ Text(Words.TAKE_VIDEO) }, item { take(true) }, leadingIcon = { Icon(Icons.Video, null) })
                DropdownMenuItem({ Text(Words.FROM_LIBRARY) }, item { library = true }, leadingIcon = { Mark(24.dp) })
            }
        }
    }
    draft.media.firstOrNull { it.key == looking }?.let { item -> About(model, draft, item, open) { looking = null } }
    if (library) Library(model) { library = false }
}

/** What to show of it: our copy on the phone, or the uploaded one. */
private fun DraftMedia.shown(): Any? = file?.let(::File)?.takeIf { it.exists() }
    ?: uploaded?.text("thumbnail") ?: uploaded?.text("path")?.takeIf { !video }

@Composable
private fun Thumb(model: AppModel, item: DraftMedia, at: Int, of: Int, onClick: () -> Unit) {
    val sending = model.sending[item.key]
    val said = Words.mediaSaid(item.video, at + 1, of, sending?.failed == true, sending != null, item.alt ?: item.uploaded?.text("alt"))
    Box(
        Modifier.size(104.dp).clip(RoundedCornerShape(16.dp)).background(colours.line)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = said },
        Alignment.Center,
    ) {
        AsyncImage(item.shown(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        if (item.video && sending == null) Icon(Icons.Play, null, Modifier.size(36.dp).clip(CircleShape).background(Color(0xCC121212)).padding(8.dp), tint = Color.White)
        if (sending != null) Box(Modifier.fillMaxSize().background(Color(0x99121212)), Alignment.Center) {
            if (sending.failed) Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(Icons.Repeat, null, tint = Color.White)
                Text(Words.AGAIN, color = Color.White, style = MaterialTheme.typography.labelSmall)
            } else CircularProgressIndicator({ sending.progress }, color = Color.White, trackColor = Color(0x55FFFFFF))
        }
    }
}

/** One photo or video: describe it, move it, take it out. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun About(model: AppModel, draft: Draft, item: DraftMedia, open: Boolean, onClose: () -> Unit) {
    val at = draft.media.indexOfFirst { it.key == item.key }
    fun move(to: Int) = model.change { now -> now.copy(media = now.media.toMutableList().apply { add(to, removeAt(at)) }) }
    ModalBottomSheet(onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = colours.card) {
        Column(Modifier.padding(horizontal = 16.dp).navigationBarsPadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            AsyncImage(item.shown(), null, Modifier.fillMaxWidth().aspectRatio(1.6f).clip(RoundedCornerShape(16.dp)).background(colours.line), contentScale = ContentScale.Fit)
            if (model.sending[item.key]?.failed == true) Note(Words.NOT_UPLOADED, danger = true) {
                SoftButton(Words.AGAIN, Modifier.padding(top = 10.dp)) { model.upload(item) }
            }
            OutlinedTextField(
                item.alt ?: item.uploaded?.text("alt").orEmpty(),
                { words -> model.change { now -> now.copy(media = now.media.map { if (it.key == item.key) it.copy(alt = words) else it }) } },
                Modifier.fillMaxWidth(), enabled = open, label = { Text(Words.DESCRIBE) }, supportingText = { Text(Words.DESCRIBE_WHY) }, shape = MaterialTheme.shapes.medium,
            )
            if (draft.media.size > 1) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SoftButton(Words.EARLIER, Modifier.weight(1f), Icons.Back, enabled = open && at > 0) { move(at - 1) }
                SoftButton(Words.FURTHER, Modifier.weight(1f), Icons.Next, enabled = open && at < draft.media.lastIndex) { move(at + 1) }
            }
            SoftButton(Words.TAKE_OUT, Modifier.fillMaxWidth(), Icons.Bin, danger = true, enabled = open) { model.drop(item); onClose() }
            TextButton(onClose, Modifier.align(Alignment.CenterHorizontally).padding(bottom = 8.dp)) { Text(Words.DONE) }
        }
    }
}

/** What is already on the website, newest first. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Library(model: AppModel, onClose: () -> Unit) {
    var all by remember { mutableStateOf<List<Media>>(emptyList()) }
    var chosen by remember { mutableStateOf<List<Media>>(emptyList()) }
    var page by remember { mutableStateOf(1) }
    var loaded by remember { mutableStateOf(0) }
    var pages by remember { mutableStateOf<Int?>(null) }
    var problem by remember { mutableStateOf<Problem?>(null) }
    var again by remember { mutableStateOf(0) }
    LaunchedEffect(page, again) {
        try {
            problem = null
            val next = model.api.library(page)
            all = (all + next.results).distinctBy { it.id }
            pages = next.pages
            loaded = page
        } catch (it: Problem) {
            problem = it
        }
    }
    ModalBottomSheet(onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = colours.card) {
        Column(Modifier.padding(horizontal = 16.dp).navigationBarsPadding(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Heading(Words.FROM_LIBRARY)
            problem?.let { Trouble(it) { again++ } }
            if (pages == null && problem == null) Loading(1)
            if (pages != null && all.isEmpty()) Text(Words.EMPTY_LIBRARY, color = colours.muted)
            LazyVerticalGrid(GridCells.Adaptive(100.dp), Modifier.weight(1f, fill = false), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(all, { it.id }) { item ->
                    val on = item in chosen
                    Box(
                        Modifier.aspectRatio(1f).clip(RoundedCornerShape(12.dp)).background(colours.line)
                            .selectable(on, role = Role.Checkbox) { chosen = if (on) chosen - item else chosen + item }
                            .semantics { contentDescription = item.alt ?: item.originalName ?: if (item.isVideo) Words.VIDEO else Words.PHOTO },
                    ) {
                        AsyncImage(if (item.isVideo) item.thumbnail else item.path, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                        if (item.isVideo) Icon(Icons.Play, null, Modifier.align(Alignment.Center).size(32.dp).clip(CircleShape).background(Color(0xCC121212)).padding(7.dp), tint = Color.White)
                        if (on) Icon(Icons.Check, null, Modifier.align(Alignment.TopEnd).padding(6.dp).size(26.dp).clip(CircleShape).background(colours.violet).padding(4.dp), tint = Color.White)
                    }
                }
                if (problem == null && page < (pages ?: 0)) item("more") {
                    LaunchedEffect(loaded) { if (loaded == page) page++ }
                    Box(Modifier.aspectRatio(1f), Alignment.Center) { CircularProgressIndicator(color = colours.violetText) }
                }
            }
            MainButton(Words.addChosen(chosen.size), Modifier.fillMaxWidth().padding(bottom = 8.dp), enabled = chosen.isNotEmpty()) { model.addSaved(chosen); onClose() }
        }
    }
}
