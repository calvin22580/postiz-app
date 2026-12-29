package com.kanosena.app.core

import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.builtins.ListSerializer

/** The server's real answers are read whole. */
class FixturesTest {
    private val phone = fixture("phone", PhoneInfo.serializer())
    private val channels = fixture("channels", Channels.serializer()).integrations
    private val calendar = fixture("calendar", Calendar.serializer()).posts

    @Test fun `what the server doesn't answer once isn't gone`() = runBlocking {
        assertEquals("new", optional("before") { "new" })
        assertEquals("before", optional("before") { throw Problem.Broken(500) })
        // switched off for this business
        assertNull(optional("before") { throw Problem.Broken(404) })
        assertNull(optional("before") { throw Problem.Told("Not for you") })
        assertFailsWith<Problem.Offline> { optional("before") { throw Problem.Offline() } }
        Unit
    }

    @Test fun `reads who and what`() {
        assertEquals("shop@example.test", fixture("user", User.serializer()).email)
        assertEquals("Brook Lane Farm Shop (example)", fixture("organizations", ListSerializer(Business.serializer())).single().name)
        assertEquals(5, channels.size)
        assertEquals(listOf("linkedin-page"), channels.filter { it.needsConnecting }.map { it.identifier })
        assertTrue(phone.on)
        assertEquals("post", phone.about("facebook")?.settings?.text("post_type"))
        assertNull(phone.about("tiktok"))
        for (channel in channels) assertNotNull(phone.names[channel.identifier])
    }

    @Test fun `reads the lists`() {
        val scheduled = fixture("list-scheduled", PostPage.serializer())
        assertEquals(scheduled.total, scheduled.posts.size)
        assertTrue(scheduled.posts.all { it.state == PostState.QUEUE && it.channel.name.isNotEmpty() })
        assertTrue(fixture("list-published", PostPage.serializer()).posts.all { it.state == PostState.PUBLISHED })
        assertTrue(fixture("list-draft", PostPage.serializer()).posts.any { it.madeBy == "MCP" && !it.movable })
        val failed = fixture("list-all", PostPage.serializer()).posts.single { it.state == PostState.ERROR }
        assertNotNull(failed.error)
        assertEquals(calendar.size, calendar.map { it.key }.toSet().size)
    }

    @Test fun `reads a post and opens it`() {
        val post = fixture("group", PostGroup.serializer())
        assertEquals(1, post.siblings.size)
        val draft = assertNotNull(draftOf(post, "shop"))
        assertEquals(listOf(post.integration), draft.channels)
        assertEquals(post.first.media.size, draft.media.size)
        assertEquals(post.first.updatedAt, draft.editing?.version)
        assertEquals(emptyList(), draft.missing(SaveAs.UPDATE, channels, phone, post.first.at.minusSeconds(60)))
    }

    @Test fun `reads the rest`() {
        val waiting = fixture("waiting", Waiting.serializer())
        assertEquals(waiting.waitingTotal, waiting.waiting.size)
        assertTrue(fixture("media", MediaPage.serializer()).results.isNotEmpty())
        assertTrue(fixture("notifications-list", Notices.serializer()).notifications.all { it.at < Instant.now() })
        assertEquals(0, fixture("notifications", Unread.serializer()).total)
        assertEquals("Free trial", fixture("plan", PlanInfo.serializer()).plan?.name)
        assertNull(bestInsight(fixture("performance", Performance.serializer())))
        assertNotNull(fixture("captions", Captions.serializer()).week)
        assertNotNull(fixture("find-slot", FreeTime.serializer()).at)
    }

    @Test fun `home puts what needs the owner first`() {
        val failed = calendar.single { it.state == PostState.ERROR }
        val now = failed.at.plusSeconds(86_400)
        val home = homeOf(calendar, channels, fixture("waiting", Waiting.serializer()), null, now, ZoneId.of("Europe/London"))
        assertEquals(listOf(failed), home.failed)
        assertEquals(2, home.attention)
        assertEquals(3, home.next.size)
        assertTrue(home.next.zipWithNext().all { (a, b) -> a.at <= b.at })
        assertEquals(7, home.week.size)
        assertTrue(home.week.any { it.posts > 0 })
        assertEquals(false, home.noChannel)
        // the server sends the first ones, and says how many there are
        val many = fixture("waiting", Waiting.serializer()).copy(waitingTotal = 60)
        assertEquals(60, homeOf(calendar, channels, many, null, now, ZoneId.of("Europe/London")).waitingInAll)
    }
}
