package com.kanosena.app.core

import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer

class WordsTest {
    @Test fun `an unfinished post without words says what there is of it`() {
        val photo = DraftMedia(file = "a.jpg")
        assertEquals("No words yet", Words.unwritten(Draft(business = "b")))
        assertEquals("1 photo, no words yet", Words.unwritten(Draft(business = "b", media = listOf(photo))))
        assertEquals("2 photos, no words yet", Words.unwritten(Draft(business = "b", media = listOf(photo, photo))))
        assertEquals("No words yet", Words.unwritten(Draft(business = "b", media = listOf(photo, DraftMedia(video = true)))))
    }

    @Test fun `a post that failed may be there already`() {
        assertEquals("Check it isn’t on Facebook already. If it is, this posts it twice.", Words.againText(null, "Facebook"))
        assertEquals(Words.checkFirst("Facebook"), Words.againText(" ", "Facebook"))
        assertEquals("It may already be live.\n\nCheck it isn’t on X already. If it is, this posts it twice.", Words.againText("It may already be live.", "X"))
    }

    @Test fun `only six digits send themselves`() {
        for (typed in listOf("123456", "123 456", " 123-456 ")) assertTrue(Words.isAppCode(typed), typed)
        for (typed in listOf("", "12345", "1234567", "12345a", "ABCDE-FGHIJ", "12345-67890", "١٢٣٤٥٦")) assertFalse(Words.isAppCode(typed), typed)
    }

    private val london = ZoneId.of("Europe/London")
    private val now = Instant.parse("2026-12-27T10:00:00Z")

    @Test fun `text goes there and back`() {
        for (text in listOf("One line", "Two\nlines", "A gap\n\nbetween", "Fish & <chips> at 5 > 4", "&lt; stays", "Ends\n", "", "Café “Brook” £5")) {
            assertEquals(text, plainFrom(htmlFrom(text)))
        }
        assertEquals("A\nB", plainFrom("<p>A<br>B</p>"))
        assertEquals("It's", plainFrom("It&#39;s"))
        assertNull(plainFrom("<p>So <strong>good</strong></p>"))
        assertNull(plainFrom("<ul><li><p>Eggs</p></li></ul>"))
        assertEquals("Now in:\n• Eggs\n• Milk", readable("<p>Now in:</p><ul><li><p>Eggs</p></li><li><p>Milk</p></li></ul>"))
        assertEquals("So good", readable("<p>So <strong>good</strong></p>"))
    }

    @Test fun `times are said like a person`() {
        fun at(text: String) = Words.at(Instant.parse(text), now, london)
        assertEquals("today at 12:30", at("2026-12-27T12:30:00Z"))
        assertEquals("tomorrow at 09:00", at("2026-12-28T09:00:00Z"))
        assertEquals("yesterday at 23:59", at("2026-12-26T23:59:00Z"))
        assertEquals("Wed 30 Dec at 09:05", at("2026-12-30T09:05:00Z"))
        assertEquals("Mon 4 Jan at 09:00", at("2027-01-04T09:00:00Z"))
        assertEquals("Tomorrow, Monday 28 December", Words.dayHeading(LocalDate.of(2026, 12, 28), LocalDate.of(2026, 12, 27)))
        assertEquals("Schedule for tomorrow, 09:00", Words.button(SaveAs.SCHEDULE, Instant.parse("2026-12-28T09:00:00Z"), now, london))
        assertEquals("Schedule for Tue 29 Dec, 09:00", Words.button(SaveAs.SCHEDULE, Instant.parse("2026-12-29T09:00:00Z"), now, london))
        // summer time
        assertEquals("Tue 1 Jun at 10:00", at("2027-06-01T09:00:00Z"))
    }

    /** The phone is in New York, the business in London. */
    @Test fun `abroad a post keeps the day and time of the business`() {
        // still the 30th in New York
        val now = Instant.parse("2026-12-31T02:00:00Z")
        val eve = PostRow("eve", date = "2026-12-31T08:00:00.000Z", state = PostState.QUEUE, group = "g", channel = RowChannel("c"))
        val newYear = eve.copy(id = "new year", date = "2027-01-01T00:15:00.000Z")
        assertEquals("today at 08:00", Words.at(eve.at, now, london))
        assertEquals("tomorrow at 00:15", Words.at(newYear.at, now, london))
        assertEquals(listOf(LocalDate.of(2026, 12, 31), LocalDate.of(2027, 1, 1)), byDay(listOf(eve, newYear), london).map { it.first })
        assertEquals(Instant.parse("2027-01-01T00:00:00Z"), range(LocalDate.of(2027, 1, 1), LocalDate.of(2027, 1, 31), london).first)
        // clocks go from 01:00 to 02:00 on 28 March 2027: a time that isn't there is the hour after
        val picked = LocalDate.of(2027, 3, 28).atTime(1, 30).atZone(london).toInstant()
        assertEquals(Instant.parse("2027-03-28T01:30:00Z"), picked)
        assertEquals("Sun 28 Mar at 02:30", Words.at(picked, now, london))
    }

    @Test fun `it says whose times they are only when the clocks differ`() {
        fun words(zone: String, phone: String, at: Instant = now) = Words.abroad(at, ZoneId.of(zone), ZoneId.of(phone))
        assertEquals("Times are UK time", words("Europe/London", "America/New_York"))
        assertEquals("Times are for New York", words("America/New_York", "Europe/London"))
        for (same in listOf("Europe/London", "Europe/Lisbon", "Atlantic/Reykjavik")) assertNull(words("Europe/London", same))
        // Reykjavik has no summer time
        assertEquals("Times are UK time", words("Europe/London", "Atlantic/Reykjavik", Instant.parse("2027-07-01T12:00:00Z")))
    }

    @Test fun `their own choice comes first, and a name that is no zone is passed over`() {
        assertEquals("America/New_York", zoneOf("America/New_York", "Europe/London")?.id)
        for (none in listOf(null, "", " ", "Mars/Olympus")) assertEquals(london, zoneOf(none, "Europe/London"))
        assertNull(zoneOf("", null))
    }

    @Test fun `the year is said once it could be mistaken`() {
        assertEquals("Thu 24 Jun 2027 at 10:00", Words.at(Instant.parse("2027-06-25T09:00:00Z").minusSeconds(86400), Instant.parse("2026-12-26T12:00:00Z"), london))
        assertEquals("Fri 26 Dec 2025 at 09:00", Words.at(Instant.parse("2025-12-26T09:00:00Z"), now, london))
    }

    @Test fun `under a day's own heading only the time is said`() {
        fun line(state: PostState, at: String, by: String? = null) = Words.lineThatDay(PostRow("p", date = at, state = state, group = "g", madeBy = by, channel = RowChannel("c")), now, london)
        assertEquals("12:30", line(PostState.QUEUE, "2026-12-30T12:30:00.000Z"))
        assertEquals("Going out now", line(PostState.QUEUE, "2026-12-20T12:30:00.000Z"))
        assertEquals("Went out at 12:30", line(PostState.PUBLISHED, "2026-12-20T12:30:00.000Z"))
        assertEquals("Didn’t go out at 12:30", line(PostState.ERROR, "2026-12-20T12:30:00.000Z"))
        assertEquals("12:30, draft", line(PostState.DRAFT, "2026-12-30T12:30:00.000Z"))
        assertEquals("12:30, waiting for your yes", line(PostState.DRAFT, "2026-12-30T12:30:00.000Z", "MCP"))
    }

    @Test fun `a channel is called by its kind until there are two`() {
        val names = mapOf("facebook" to "Facebook", "x" to "X")
        val one = Channel("a", "Shop", "facebook"); val two = Channel("b", "Café", "facebook"); val other = Channel("c", "Shop", "x")
        assertEquals(mapOf("a" to "Facebook", "c" to "X"), channelTitles(listOf(one, other), names))
        assertEquals(mapOf("a" to "Shop on Facebook", "b" to "Café on Facebook", "c" to "X"), channelTitles(listOf(one, two, other), names))
        assertEquals(mapOf("d" to "Shop"), channelTitles(listOf(Channel("d", "Shop", "unheard-of")), names))
    }

    @Test fun `the server's times are UTC`() {
        assertEquals(Instant.parse("2026-12-27T12:30:00Z"), instant("2026-12-27T12:30:00"))
        assertEquals(Instant.parse("2026-12-27T12:30:00Z"), instant("2026-12-27T12:30:00.000Z"))
        assertEquals(Instant.parse("2026-12-27T12:30:00Z"), instant("2026-12-27T13:30:00+01:00"))
        assertEquals("2026-12-27T12:30:00", wireTime(Instant.parse("2026-12-27T12:30:00.900Z")))
    }

    @Test fun `months start on Monday and hold whole weeks`() {
        for (month in 1..12) {
            val days = monthDays(YearMonth.of(2027, month))
            assertEquals(0, days.size % 7)
            assertEquals(1, days.first().dayOfWeek.value)
            assertTrue(LocalDate.of(2027, month, 1) in days && YearMonth.of(2027, month).atEndOfMonth() in days)
        }
        assertEquals(LocalDate.of(2026, 12, 21), weekOf(LocalDate.of(2026, 12, 27)).first())
        // the day the clocks change has 23 hours
        val (from, to) = range(LocalDate.of(2027, 3, 28), LocalDate.of(2027, 3, 28), london)
        assertEquals(23 * 3600L, java.time.Duration.between(from, to.plusMillis(1)).seconds)
    }

    @Test fun `channels with one name are told apart`() {
        val names = mapOf("facebook" to "Facebook", "linkedin" to "LinkedIn", "linkedin-page" to "LinkedIn")
        fun labels(vararg channels: Channel) = channelLabels(channels.toList(), names)
        assertEquals(mapOf("a" to "Shop", "b" to "Shop"), labels(Channel("a", "Shop", "facebook"), Channel("b", "Shop", "linkedin")))
        assertEquals(mapOf("b" to "Shop (2)", "a" to "Shop"), labels(Channel("b", "Shop", "linkedin"), Channel("a", "Shop", "linkedin-page")))
        assertEquals("Shop (one)", labels(Channel("a", "Shop", "facebook", display = "one"), Channel("b", "shop", "facebook", display = "two"))["a"])
    }

    @Test fun `versions are compared as numbers`() {
        assertTrue(olderThan("1.2.0", "1.10"))
        assertFalse(olderThan("1.0", "1.0.0"))
        assertFalse(olderThan("2.0", "1.9.9"))
        assertFalse(olderThan("1.0.0-debug", "1.0.0"))
    }

    @Test fun `numbers are added or averaged as they should be`() {
        val days = """"data":[{"total":"10","date":"2026-12-26"},{"total":20,"date":"2026-12-27"},{"total":null,"date":"x"}]"""
        fun metric(more: String) = json.decodeFromString(Metric.serializer(), """{"label":"Reach",$days$more}""")
        assertEquals(30.0, metric("").total)
        assertEquals(15.0, metric(""","average":true""").total)
        assertNull(json.decodeFromString(Metric.serializer(), """{"label":"Reach","data":[]}""").total)
        assertEquals("30", Words.number(metric("")))
        // the server's own number comes first: followers are never added up
        assertEquals("512", Words.number(metric(""","total":"512","aggregation":"latest"""")))
        assertEquals(20.0, metric(""","aggregation":"latest"""").total)
        assertEquals("4.3%", Words.number(metric(""","total":"4.27","average":true""")))
        assertEquals("50%", Words.number(metric(""","total":"0.5","average":true,"ratio":true""")))
        assertEquals("1,234", Words.number(1234.0))
        assertEquals("4.3", Words.number(4.26))
    }

    @Test fun `a change is only said when the channel gives the days before`() {
        fun change(more: String) = json.decodeFromString(Metric.serializer(), """{"label":"Reach","total":"120"$more}""").change
        assertEquals(20, change(""","previous":{"total":"100","from":"a","to":"b"}"""))
        assertEquals(-40, change(""","previous":{"total":"200"}"""))
        assertNull(change(""","previous":{"total":"0"}"""))
        assertNull(change(""))
        assertEquals("Up 20% on the 30 days before", Words.change(20, 30))
        assertEquals("Down 40% on the 7 days before", Words.change(-40, 7))
        assertEquals("Same as the 7 days before", Words.change(0, 7))
    }

    @Test fun `a notification is read without its web address`() {
        assertEquals("Your post has been published on Sandbox", Words.notice("Your post has been published on Sandbox at http://localhost:4200/p/cmy5r9"))
        assertEquals("Bread & cakes: see it here", Words.notice("<b>Bread &amp; cakes</b>: <a href=\"https://example.com/a\">see it here</a>"))
        assertEquals("Out on two.", Words.notice("Out on two: https://example.com/1 https://example.com/2"))
        assertEquals("Meet us at noon", Words.notice("Meet us at noon"))
        val photos = Notice("2026-12-28T23:06:36.327Z", "1 post needs a quick look from you first: https://app.example.com/photo-posts?batch=740c1b06-31cc")
        assertEquals("1 post needs a quick look from you first." to "740c1b06-31cc", Words.notice(photos.content) to photos.photos)
        assertNull(photos.copy(content = "Out at https://example.com/p/1").photos)
    }

    @Serializable
    data class Said(val content: String, val text: String, val post: String? = null, val leads: String? = null)

    @Test fun `the server's own sentences read well and lead to the right place`() {
        val phone = fixture("phone", PhoneInfo.serializer())
        val all = fixture("notices-read", ListSerializer(Said.serializer()))
        assertTrue(all.size > 20)
        for (said in all) {
            val notice = Notice("2026-12-28T23:06:36.327Z", said.content)
            assertEquals(said.text, Words.notice(said.content, phone.names))
            assertEquals(said.post, notice.post(phone.test), said.content)
            assertEquals(said.leads == "practice", notice.isTest(phone.test), said.content)
            assertEquals(said.leads == "website", notice.connects, said.content)
            assertEquals("740c1b06-31cc".takeIf { said.leads == "photos" }, notice.photos, said.content)
        }
    }

    @Test fun `a notification opens no page but photos`() {
        assertEquals("740c1b06-31cc", Notice.photosOf("/photo-posts?batch=740c1b06-31cc"))
        for (page in listOf(null, "", "/launches", "/photo-posts", "/photo-posts?batch=", "/photo-posts?batch=a/../b", "/photo-posts?batch=a&b=c", "https://example.com/photo-posts?batch=a"))
            assertNull(Notice.photosOf(page), page)
    }

    @Test fun `the server's checks become sentences`() {
        fun check(more: String) = Words.check(json.decodeFromString(PostCheck.serializer(), """{"id":"a","valid":true,"settingsError":"","errors":true$more}"""), "X")
        assertNull(check(""))
        assertEquals("X: too long, the most is 1,000 characters.", check(""","tooLong":true,"maximumCharacters":1000"""))
        assertEquals("X: Add a photo", check(""","errors":"Add a photo""""))
    }

    @Test fun `no sentence leads to the plan page`() {
        for ((words, shown) in listOf(
            "Your free trial ended on 01/12/2026. Choose a plan on Plan and usage to keep going." to "Your free trial ended on 01/12/2026.",
            "Your plan has ended. To carry on, choose Standard on Plan and usage: https://app.example.com/plan" to "Your plan has ended.",
            "You don’t have a plan. Start one on Plan and usage to schedule posts. Your posts are safe." to "You don’t have a plan. Your posts are safe.",
            "See your plan on Plan and usage: https://app.example.com/plan" to Words.NOT_IN_PLAN,
            "£29.00 is taken on 03/01/2027, and then every month until you cancel." to "£29.00 is taken on 03/01/2027, and then every month until you cancel.",
            "Your trial is over. Pay £29.00 on Plan and usage. Or see Plan and usage!" to "Your trial is over.",
        )) {
            assertEquals(shown, Words.shown(words))
            assertEquals(shown, Words.notice(words))
        }
    }
}
