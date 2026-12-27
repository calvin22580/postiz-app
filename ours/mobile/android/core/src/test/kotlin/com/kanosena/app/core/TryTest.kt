package com.kanosena.app.core

import java.time.Duration
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking

/**
 * The whole way against a private local copy filled by ours/mobile/seed.mjs:
 * KANOSENA_TRY=http://localhost:3000 gradle test. Skipped otherwise.
 */
class TryTest {
    private val at = System.getenv("KANOSENA_TRY").orEmpty()

    @Test fun `write, lose the answer, change, move and delete a post`() {
        if (at.isEmpty()) return
        val session = object : Session {
            override var token: String? = null
            override var business: String? = null
        }
        val api = Api(at, session, "1.0.0")
        runBlocking {
            assertFailsWith<Problem.Told> { api.signIn("shop@example.test", "wrong") }
            session.token = (api.signIn("shop@example.test", "Farm-shop-2026!") as SignedIn.Session).token
            val business = api.businesses().single().also { session.business = it.id }.id
            val phone = api.phone()
            val channels = api.channels()
            val test = channels.first { it.identifier == "sandbox" }
            for (channel in channels.filter { it.works && it.analyticsDays.isNotEmpty() }) runCatching { api.results(channel.id, 7) }
                .onFailure { assertTrue(it is Problem.Told, "${channel.identifier}: $it") }

            val words = "From the Android core & back <${System.nanoTime()}>\n\nSecond line"
            val photo = byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10) + java.util.Base64.getDecoder().decode(PIXEL)
            val media = DraftMedia(uploaded = api.upload("eggs.png", "image/png", photo.size.toLong(), {}) { photo.inputStream() })
            val time = api.freeTime(test.id).plus(Duration.ofDays(2))
            val draft = Draft(business = business, text = words, channels = listOf(test.id), media = listOf(media), at = time.toEpochMilli())
            assertEquals(emptyList(), draft.missing(SaveAs.SCHEDULE, channels, phone))
            assertEquals(null, api.check(draft.body(SaveAs.SCHEDULE, channels, phone)).firstNotNullOfOrNull { Words.check(it, "Test") })

            // the server saves it, and the answer is lost
            val losing = Saver({ api.save(it); throw Problem.Offline() }, {})
            val (unsure, first) = losing.save(draft, SaveAs.SCHEDULE, channels, phone)
            assertTrue(first is Saved.Unsure)
            assertEquals(Saved.Yes(), Saver(api) {}.again(unsure).second)
            suspend fun find() = api.calendar(Instant.now(), Instant.now().plus(Duration.ofDays(60))).filter { readable(it.content) == words }
            val row = find().single()

            // new words on the same time
            val opened = assertNotNull(draftOf(api.post(row.group), business))
            assertEquals(words, opened.text)
            val (_, updated) = Saver(api) {}.save(opened, opened.mainAction(), channels, phone)
            assertEquals(Saved.Yes(), updated)
            val (_, stale) = Saver(api) {}.save(opened, opened.mainAction(), channels, phone)
            assertEquals(Saved.No(null, changed = true), stale)

            val current = find().single()
            api.move(current, time.plus(Duration.ofDays(1)))
            assertFailsWith<Problem.Changed> { api.move(current, time) }
            val moved = find().single()
            assertEquals(time.plus(Duration.ofDays(1)), moved.at)
            // only a new post: the server lets a scheduled one go out at once
            val past = draft.copy(at = Instant.now().minusSeconds(7200).toEpochMilli())
            assertTrue(Saver(api) {}.save(past, SaveAs.SCHEDULE, channels, phone).second.let { it is Saved.No && it.reason != null })
            api.delete(moved.group)
            assertEquals(0, find().size)

            session.token = "wrong"
            assertFailsWith<Problem.SignedOut> { api.user() }
        }
    }

    private companion object {
        // the rest of a one-pixel PNG
        const val PIXEL = "AAAADUlIRFIAAAABAAAAAQgGAAAAHxXEiQAAAA1JREFUeNpj/M9QDwAEfwGA60e6kgAAAABJRU5ErkJggg=="
    }
}
