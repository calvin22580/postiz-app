package com.kanosena.app.core

import java.io.IOException
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.JsonPrimitive

/** How a save ended, in the only three ways there are. */
sealed interface Saved {
    /**
     * Every channel's post is on the server. The draft can go. `waiting` is
     * for the business's owner to say yes first, and null when the server
     * only told us that an earlier press had worked.
     */
    data class Yes(val waiting: Boolean? = false) : Saved

    /**
     * Not saved, apart from the channels in `saved`. The draft has the others,
     * and can be changed and saved again.
     */
    data class No(val reason: String?, val changed: Boolean = false, val signedOut: Boolean = false, val saved: List<String> = emptyList()) : Saved

    /** It may have worked. Only the very same save may be sent again. */
    data class Unsure(val reason: String? = null, val signedOut: Boolean = false) : Saved
}

/**
 * Saves a post once, however often it is sent and whatever happens to the
 * connection. `keep` writes the draft to the phone: always before anything is
 * sent, so an app that is closed halfway still knows what may have been saved.
 */
class Saver(
    private val send: suspend (JsonObject) -> Answer, private val keep: suspend (Draft) -> Unit, private val confirmed: suspend () -> Unit = {},
) {
    constructor(api: Api, keep: suspend (Draft) -> Unit) : this(api::save, keep, api::confirmed)

    /** The first press. `Draft.missing` has to be empty. */
    suspend fun save(draft: Draft, kind: SaveAs, channels: List<Channel>, phone: PhoneInfo, now: Instant = Instant.now()): Pair<Draft, Saved> {
        if (draft.unsure != null) return again(draft)
        try {
            confirmed()
        } catch (it: Problem) {
            // nothing was sent, so there is nothing to be unsure about
            return draft to Saved.No(Words.problem(it), signedOut = it is Problem.SignedOut)
        }
        val named = draft.copy(saveIds = draft.channels.associateWith { UUID.randomUUID().toString() })
        return attempt(named.copy(unsure = Attempt(kind, named.channels, named.body(kind, channels, phone, now))), first = true)
    }

    /** "Try again" after an unsure save. */
    suspend fun again(draft: Draft): Pair<Draft, Saved> = attempt(draft, first = false)

    // Leaving the screen doesn't stop a save halfway
    private suspend fun attempt(draft: Draft, first: Boolean): Pair<Draft, Saved> = withContext(NonCancellable) {
        val attempt = checkNotNull(draft.unsure)
        try {
            keep(draft)
        } catch (_: IOException) {
            // a full phone. Later on the ids are already written down, so only the first time matters
            if (first) return@withContext draft.startOver() to Saved.No(Words.FULL)
        }
        val answer = try {
            send(attempt.body)
        } catch (_: Problem) {
            return@withContext draft to Saved.Unsure()
        }
        when (val result = judge(attempt, draft, answer, sure = first)) {
            is Judged.Partly -> {
                // these had worked: only the others are still to be saved
                val left = attempt.channels - result.saved.toSet()
                if (left.isEmpty()) draft to Saved.Yes(null)
                else attempt(draft.copy(channels = left, unsure = attempt.only(left)), first = false)
            }
            is Judged.Done ->
                if (result.saved is Saved.No) draft.startOver().also { after ->
                    try {
                        keep(after)
                    } catch (_: IOException) {
                        // the older copy asks the server again, which is safe
                    }
                } to result.saved.copy(saved = attempt.saved)
                else draft to result.saved
        }
    }
}

/** The owner looked in the queue and it isn't there: write it as a new save. */
fun Draft.startOver() = copy(unsure = null, saveIds = emptyMap())

internal sealed interface Judged {
    data class Done(val saved: Saved) : Judged
    data class Partly(val saved: List<String>) : Judged
}

/**
 * What an answer to POST /posts means (ours/docs/phone-apps.md). Channels are
 * saved one after the other, so most refusals say nothing about the others.
 * `sure` is false when an earlier attempt may have worked: then a refusal
 * counts only if the server gives it after looking for that earlier save.
 */
internal fun judge(attempt: Attempt, draft: Draft, answer: Answer, sure: Boolean): Judged {
    val one = attempt.channels.size == 1
    val message = answer.message
    if (answer.ok) {
        val receipts = (answer.body as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
        val ids = receipts.mapNotNull { it.text("postId") }.filter(String::isNotEmpty).toSet()
        val original = draft.editing?.parts?.first()?.id
        val all = receipts.size == attempt.channels.size && ids.size == receipts.size &&
            attempt.channels.all { channel -> receipts.any { it.text("integration") == channel } } &&
            (original == null || original in ids)
        return Judged.Done(if (all) Saved.Yes(receipts.any { (it["waiting"] as? JsonPrimitive)?.booleanOrNull == true }) else Saved.Unsure())
    }
    if (answer.status == 409 && answer.says("calendarAlreadySaved")) {
        val named = answer.fields?.get("savedIntegrationIds")
        if (named == null && one) return Judged.Done(Saved.Yes(null))
        val saved = (named as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
        return if (saved.isNotEmpty() && saved.toSet().size == saved.size && attempt.channels.containsAll(saved)) Judged.Partly(saved)
        else Judged.Done(Saved.Unsure())
    }
    val told = answer.says("calendarRefused")
    if (answer.status == 409 && answer.says("calendarStale")) {
        return Judged.Done(if (one || told) Saved.No(null, changed = true) else Saved.Unsure())
    }
    val refused = (answer.status in setOf(400, 403) && told) ||
        (sure && (answer.signedOut || answer.notYours || answer.status in setOf(402, 406) || (one && answer.status in setOf(400, 403, 404, 422))))
    return Judged.Done(
        if (refused) Saved.No(message, signedOut = answer.signedOut)
        else Saved.Unsure(message, signedOut = answer.signedOut)
    )
}

private fun Attempt.only(left: List<String>) = copy(
    channels = left,
    saved = saved + (channels - left.toSet()),
    body = JsonObject(body + ("posts" to JsonArray((body.getValue("posts") as JsonArray).filter {
        ((it as JsonObject)["integration"] as JsonObject).text("id") in left
    }))),
)
