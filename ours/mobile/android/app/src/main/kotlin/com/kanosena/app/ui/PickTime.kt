package com.kanosena.app.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.kanosena.app.core.Words
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/** The day, then the time, in the phone's own time zone. Only times to come. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PickTime(from: Instant?, zone: ZoneId, action: String, onClose: () -> Unit, onPick: (Instant) -> Unit) {
    val start = remember { (from?.takeIf { it > Instant.now() } ?: Instant.now().plusSeconds(3600)).atZone(zone) }
    val today = remember { LocalDate.now(zone) }
    var day by remember { mutableStateOf<LocalDate?>(null) }
    // the picker thinks in days of UTC
    fun utc(date: LocalDate) = date.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    val chosen = day
    if (chosen == null) {
        val state = rememberDatePickerState(
            initialSelectedDateMillis = utc(start.toLocalDate()),
            selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long) = utcTimeMillis >= utc(today)
                override fun isSelectableYear(year: Int) = year in today.year..today.year + 2
            },
        )
        DatePickerDialog(
            onDismissRequest = onClose,
            confirmButton = {
                TextButton({ day = Instant.ofEpochMilli(state.selectedDateMillis!!).atZone(ZoneOffset.UTC).toLocalDate() }, enabled = state.selectedDateMillis != null) { Text(Words.NEXT_STEP) }
            },
            dismissButton = { TextButton(onClose) { Text(Words.CANCEL) } },
        ) { DatePicker(state, Modifier.verticalScroll(rememberScrollState())) }
    } else {
        val state = rememberTimePickerState(start.hour, start.minute, is24Hour = true)
        val at = chosen.atTime(state.hour, state.minute).atZone(zone).toInstant()
        val past = at <= rememberNow()
        AlertDialog(
            onDismissRequest = onClose,
            title = { Text(Words.dayHeading(chosen, today)) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    TimePicker(state)
                    if (past) Text(Words.PAST, Modifier.padding(top = 4.dp), color = colours.problem)
                }
            },
            confirmButton = { TextButton({ if (at > Instant.now()) onPick(at) }, enabled = !past) { Text(action) } },
            dismissButton = { TextButton({ day = null }) { Text(Words.OTHER_DAY) } },
        )
    }
}

/** Asks before something that can't be taken back. */
@Composable
fun Ask(title: String, text: String, yes: String, danger: Boolean = false, onClose: () -> Unit, onYes: () -> Unit) {
    AlertDialog(
        onDismissRequest = onClose, title = { Text(title) }, text = { Text(text) },
        confirmButton = { TextButton({ onClose(); onYes() }) { Text(yes, color = if (danger) colours.problem else colours.violetText) } },
        dismissButton = { TextButton(onClose) { Text(Words.CANCEL) } },
    )
}
