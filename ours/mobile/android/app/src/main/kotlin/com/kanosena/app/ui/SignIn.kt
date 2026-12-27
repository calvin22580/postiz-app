package com.kanosena.app.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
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

    fun send() {
        if (!ready || busy) return
        busy = true
        wrong = null
        scope.launch {
            wrong = model.signIn(email, password)
            busy = false
        }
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
                keyboardActions = KeyboardActions(onGo = { send() }),
                trailingIcon = { TextButton({ shown = !shown }) { Text(if (shown) Words.HIDE else Words.SHOW) } },
            )
            wrong?.let { Note(it, danger = true, modifier = Modifier.padding(top = 14.dp).semantics { liveRegion = LiveRegionMode.Polite }) }
            MainButton(Words.SIGN_IN, Modifier.fillMaxWidth().padding(top = 20.dp), enabled = ready, busy = busy, onClick = ::send)
            TextButton({ context.website("/auth/forgot") }, Modifier.align(Alignment.CenterHorizontally).padding(top = 8.dp)) { Text(Words.FORGOTTEN) }
        }
    }
}
