package com.kanosena.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.kanosena.app.AppModel
import com.kanosena.app.core.Choice
import com.kanosena.app.core.Draft
import com.kanosena.app.core.PhoneField
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Words
import com.kanosena.app.core.settingsOn
import com.kanosena.app.core.text
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** What one channel needs besides words and pictures, from the server's own list. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Fields(model: AppModel, draft: Draft, channel: String, open: Boolean) {
    val about = model.channel(channel)?.let { model.opened?.phone?.about(it.identifier) } ?: return
    if (about.fields.isEmpty()) return
    val settings = draft.settingsOn(channel, about)
    fun set(field: PhoneField, value: JsonElement) = model.change {
        it.copy(settings = it.settings + (channel to JsonObject(it.settings[channel].orEmpty() + (field.setting to value))))
    }
    Card {
        Text(model.label(channel), style = MaterialTheme.typography.titleSmall)
        Column(Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            about.fields.forEach { field ->
                val value = settings.text(field.setting)
                when (field.type) {
                    "choice" -> Column {
                        Text(field.label, style = MaterialTheme.typography.bodySmall, color = colours.muted)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            field.options.forEach { option -> FilterChip(value == option.value, { set(field, JsonPrimitive(option.value)) }, { Text(option.label, Modifier.padding(vertical = 6.dp)) }, enabled = open) }
                        }
                    }
                    "switch" -> Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(value == "true", open, Role.Switch) { set(field, JsonPrimitive(it)) },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(field.label, Modifier.weight(1f))
                        Switch(value == "true", null, enabled = open)
                    }
                    "text" -> OutlinedTextField(
                        value.orEmpty(), { words -> set(field, JsonPrimitive(field.maxLength?.let(words::take) ?: words)) },
                        Modifier.fillMaxWidth(), enabled = open, label = { Text(field.label) }, shape = MaterialTheme.shapes.medium,
                    )
                    "list" -> ListField(model, channel, field, value, open) { set(field, JsonPrimitive(it)) }
                }
            }
        }
    }
}

/** A choice only the channel itself knows, such as its boards. Loaded when it is opened. */
@Composable
private fun ListField(model: AppModel, channel: String, field: PhoneField, value: String?, open: Boolean, onPick: (String) -> Unit) {
    var choices by remember(channel, field.setting) { mutableStateOf<List<Choice>?>(null) }
    var problem by remember { mutableStateOf<Problem?>(null) }
    var shown by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    fun load() {
        shown = true
        if (choices != null) return
        problem = null
        scope.launch {
            try {
                choices = model.api.choices(channel, field.list ?: return@launch)
            } catch (it: Problem) {
                shown = false
                problem = it
            }
        }
    }
    Column {
        Box {
            val name = choices?.firstOrNull { it.value == value }?.label
            SoftButton(if (value.isNullOrEmpty()) Words.chooseA(field.label) else "${field.label}: ${name ?: Words.CHOSEN.lowercase()}", Modifier.fillMaxWidth(), enabled = open) { load() }
            DropdownMenu(shown, { shown = false }) {
                val list = choices
                if (list == null) DropdownMenuItem({ Text(Words.WAIT) }, { }, enabled = false)
                else if (list.isEmpty()) DropdownMenuItem({ Text(Words.NOTHING_TO_CHOOSE) }, { }, enabled = false)
                else list.forEach { choice -> DropdownMenuItem({ Text(choice.label) }, { onPick(choice.value); shown = false }) }
            }
        }
        problem?.let { Text(Words.problem(it), color = colours.problem, style = MaterialTheme.typography.bodySmall) }
    }
}
