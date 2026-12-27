package com.kanosena.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Ticket
import com.kanosena.app.core.Words
import kotlinx.coroutines.launch

@Composable
fun SignIn(model: AppModel) {
    var email by rememberSaveable { mutableStateOf("") }
    // never written to the phone, not even when the screen is turned
    var password by remember { mutableStateOf("") }
    var shown by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var wrong by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val ready = email.isNotBlank() && password.isNotEmpty()

    fun send(ask: suspend () -> String?) {
        if (busy) return
        busy = true
        wrong = null
        scope.launch {
            wrong = ask()
            busy = false
        }
    }
    fun signIn() {
        if (ready) send {
            // asked for a code or not, a right password isn't needed again
            model.signIn(email, password).also { if (model.ticket != null) password = "" }
        }
    }

    model.ticket?.let { ticket ->
        CodeStep(model, ticket, busy, wrong, onChange = { wrong = null }, onBack = { model.ticket = null; wrong = null }) { code -> send { model.signIn(code) } }
        return
    }

    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(Modifier.readingWidth()) {
            Spacer(Modifier.height(40.dp))
            Mark(64.dp)
            Text(Words.WELCOME, Modifier.padding(top = 24.dp).semantics { heading() }, style = MaterialTheme.typography.headlineLarge)
            Text(Words.WHICH_ACCOUNT, Modifier.padding(top = 6.dp, bottom = 24.dp), color = colours.muted)
            if (model.waitingPhotos.isNotEmpty()) Note(Words.SIGN_IN_FOR_PHOTOS, Icons.Photo, modifier = Modifier.padding(bottom = 16.dp))
            OutlinedTextField(
                email, { email = it }, Modifier.fillMaxWidth().semantics { contentType = ContentType.Username + ContentType.EmailAddress },
                label = { Text(Words.EMAIL) }, singleLine = true, shape = MaterialTheme.shapes.medium,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            )
            OutlinedTextField(
                password, { password = it }, Modifier.fillMaxWidth().padding(top = 12.dp).semantics { contentType = ContentType.Password },
                label = { Text(Words.PASSWORD) }, singleLine = true, shape = MaterialTheme.shapes.medium,
                visualTransformation = if (shown) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { signIn() }),
                trailingIcon = { TextButton({ shown = !shown }) { Text(if (shown) Words.HIDE else Words.SHOW) } },
            )
            wrong?.let { Note(it, danger = true, modifier = Modifier.padding(top = 14.dp).semantics { liveRegion = LiveRegionMode.Polite }) }
            MainButton(Words.SIGN_IN, Modifier.fillMaxWidth().padding(top = 20.dp), enabled = ready, busy = busy, onClick = ::signIn)
            TextButton({ context.website("/auth/forgot") }, Modifier.align(Alignment.CenterHorizontally).padding(top = 8.dp)) { Text(Words.FORGOTTEN) }
        }
    }
}

/** The second step, for someone who has two-step login on. */
@Composable
private fun CodeStep(model: AppModel, ticket: Ticket, busy: Boolean, wrong: String?, onChange: () -> Unit, onBack: () -> Unit, onSend: (String) -> Unit) {
    val context = LocalContext.current
    val now = rememberNow()
    val focus = remember { FocusRequester() }
    var recovery by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    // a wrong one is typed afresh; when nobody could look at it, the same one can go again
    LaunchedEffect(wrong) { if (wrong != null && wrong != Words.problem(Problem.Offline()) && wrong != Words.BROKEN) code = "" }
    LaunchedEffect(recovery) { focus.requestFocus() }
    BackHandler(onBack = onBack)

    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(Modifier.readingWidth()) {
            Spacer(Modifier.height(40.dp))
            Mark(64.dp)
            Text(if (recovery) Words.RECOVERY_TITLE else Words.CODE_TITLE, Modifier.padding(top = 24.dp).semantics { heading() }, style = MaterialTheme.typography.headlineLarge)
            Text(if (recovery) Words.RECOVERY_TEXT else Words.CODE_TEXT, Modifier.padding(top = 6.dp, bottom = 24.dp), color = colours.muted)
            ticket.offAt?.let { Note(Words.turnsOff(it, now, model.zone), modifier = Modifier.padding(bottom = 16.dp)) }
            // another field, so that the keyboard changes with it
            key(recovery) { OutlinedTextField(
                code,
                {
                    code = it
                    onChange()
                    // a recovery code can begin with digits too, so that one waits for the button
                    if (!recovery && Words.isAppCode(it)) onSend(it)
                },
                Modifier.fillMaxWidth().focusRequester(focus).semantics { if (!recovery) contentType = CODE_HINT },
                readOnly = busy, label = { Text(if (recovery) Words.RECOVERY_CODE else Words.CODE) }, singleLine = true, shape = MaterialTheme.shapes.medium,
                keyboardOptions = KeyboardOptions(
                    if (recovery) KeyboardCapitalization.Characters else KeyboardCapitalization.None, autoCorrectEnabled = false,
                    // the password keyboard, so that no keyboard learns a recovery code and offers it later
                    keyboardType = if (recovery) KeyboardType.Password else KeyboardType.Number, imeAction = ImeAction.Go,
                ),
                keyboardActions = KeyboardActions(onGo = { if (code.isNotBlank()) onSend(code) }),
            ) }
            wrong?.let { Note(it, danger = true, modifier = Modifier.padding(top = 14.dp).semantics { liveRegion = LiveRegionMode.Polite }) }
            MainButton(Words.SIGN_IN, Modifier.fillMaxWidth().padding(top = 20.dp, bottom = 8.dp), enabled = code.isNotBlank(), busy = busy) { onSend(code) }
            Other(if (recovery) Words.USE_APP_CODE else Words.USE_RECOVERY) {
                recovery = !recovery
                code = ""
                onChange()
            }
            Other(Words.LOST_PHONE) { context.website("/auth/login") }
            Other(Words.BACK_TO_SIGN_IN, onBack)
        }
    }
}

@Composable
private fun ColumnScope.Other(text: String, onClick: () -> Unit) =
    TextButton(onClick, Modifier.align(Alignment.CenterHorizontally).heightIn(min = 48.dp)) { Text(text, textAlign = TextAlign.Center) }

/** An authenticator app's code by its own name, and by the one that older password managers know. */
private val CODE_HINT = ContentType("2faAppOTPCode") + ContentType.SmsOtpCode
