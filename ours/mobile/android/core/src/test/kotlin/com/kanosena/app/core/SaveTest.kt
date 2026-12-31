package com.kanosena.app.core

import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

class SaveTest {
    @Test fun `the letters left are for the channel with the least room, and only once they matter`() {
        fun checks(tooLong: Boolean = false) = listOf(PostCheck(shop, maximumCharacters = 100), PostCheck(other, maximumCharacters = 50, tooLong = tooLong))
        val both = draft(shop, other)
        assertNull(roomLeft(both.copy(text = "a".repeat(35)), checks()))
        assertEquals(Room(14, other, false), roomLeft(both.copy(text = "a".repeat(36)), checks()))
        assertEquals("14 left for X", Words.left(Room(14, other, false), "X"))
        assertEquals("Too long for X", Words.left(Room(-1, other, true), "X"))
        // words of its own on the one with the higher limit
        assertEquals(Room(-1, shop, true), roomLeft(both.copy(text = "short", textFor = mapOf(shop to "a".repeat(101))), checks()))
        // the server knows better, as when a link counts for less or more
        assertEquals(Room(40, other, true), roomLeft(both.copy(text = "a".repeat(10)), checks(tooLong = true)))
        // an emoji is two, as the server counts it
        assertEquals(Room(10, other, false), roomLeft(both.copy(text = "🔧".repeat(20)), checks()))
        assertNull(roomLeft(draft(shop).copy(text = "a".repeat(49)), checks()))
        assertNull(roomLeft(both, null))
    }

    @Test fun `a photo fits every channel, and is never made larger`() {
        assertEquals(1080 to 810, photoSize(4032, 3024))
        assertEquals(1080 to 1440, photoSize(3024, 4032))
        assertEquals(480 to 1920, photoSize(1000, 4000))
        assertEquals(800 to 600, photoSize(800, 600))
    }

    private val phone = fixture("phone", PhoneInfo.serializer())
    private val channels = fixture("channels", Channels.serializer()).integrations
    private val shop = channels.first { it.identifier == "facebook" }.id
    private val other = channels.first { it.identifier == "x" }.id
    private val now = Instant.parse("2026-12-27T10:00:00Z")
    private fun draft(vararg to: String) =
        Draft(business = "shop", text = "Fresh & <local>\nOpen until 5", channels = to.toList(), at = now.plusSeconds(3600).toEpochMilli())

    private val sent = mutableListOf<JsonObject>()
    private val kept = mutableListOf<Draft>()

    @Test fun `what was never sent isn't unsure`() = runBlocking {
        val saver = Saver({ error("sent") }, { kept += it }, { throw Problem.NotYours() })
        val (after, result) = saver.save(draft(shop), SaveAs.NOW, channels, phone, now)
        assertEquals("You can’t open that business any more.", (result as Saved.No).reason)
        assertTrue(after.unsure == null && kept.isEmpty())
    }

    /** Each answer in turn. Null is a connection that was cut. */
    private fun saver(vararg answers: Answer?): Saver {
        val left = answers.toMutableList()
        return Saver({ body ->
            assertNotNull(kept.lastOrNull()?.unsure, "kept before it was sent")
            sent += body
            left.removeFirst() ?: throw Problem.Offline()
        }, { kept += it })
    }

    private fun answer(status: Int, body: String) = Answer(status, json.parseToJsonElement(body))
    private fun yes(vararg to: String) = answer(201, to.joinToString(",", "[", "]") { """{"postId":"p-$it","integration":"$it"}""" })
    private fun press(saver: Saver, draft: Draft) = runBlocking { saver.save(draft, SaveAs.SCHEDULE, channels, phone, now) }
    private fun again(saver: Saver, draft: Draft) = runBlocking { saver.again(draft) }
    private fun posts(body: JsonObject) = (body["posts"] as JsonArray).map { it as JsonObject }
    private fun ids(body: JsonObject) = posts(body).map { it.text("calendarSaveId") }

    @Test fun `sends what the server expects`() {
        val (_, result) = press(saver(yes(shop, other)), draft(shop, other))
        assertEquals(Saved.Yes(), result)
        val body = sent.single()
        assertEquals("schedule", body.text("type"))
        assertEquals("2026-12-27T11:00:00", body.text("date"))
        val (first, second) = posts(body)
        val part = (first["value"] as JsonArray).single() as JsonObject
        assertEquals("<p>Fresh &amp; &lt;local&gt;</p><p>Open until 5</p>", part.text("content"))
        assertEquals("facebook", (first["settings"] as JsonObject).text("__type"))
        assertEquals("post", (first["settings"] as JsonObject).text("post_type"))
        assertEquals("everyone", (second["settings"] as JsonObject).text("who_can_reply_post"))
        assertEquals(2, ids(body).filterNotNull().toSet().size)
        assertNull(first["calendarVersion"])
    }

    @Test fun `a cut connection is tried again with the very same save`() {
        val (unsure, first) = press(saver(null), draft(shop))
        assertEquals(Saved.Unsure(), first)
        val restored = json.decodeFromString(Draft.serializer(), json.encodeToString(Draft.serializer(), unsure))
        // the owner's press can come as "Schedule" or "Try again", and after new words
        val (_, second) = press(saver(answer(409, """{"calendarAlreadySaved":true,"savedIntegrationIds":["$shop"]}""")), restored.copy(text = "Other words"))
        assertEquals(Saved.Yes(null), second)
        assertEquals(sent[0], sent[1])
    }

    @Test fun `never says scheduled while the owner has to say yes`() {
        val (_, result) = press(saver(answer(201, """[{"postId":"1","integration":"$shop"},{"postId":"2","integration":"$other","waiting":true}]""")), draft(shop, other))
        assertEquals(Saved.Yes(waiting = true), result)
        val zone = java.time.ZoneId.of("Europe/London")
        for (kind in listOf(SaveAs.SCHEDULE, SaveAs.NOW)) {
            assertEquals("Saved. It goes out once your business’s owner says yes.", Words.saved(kind, true, now, now, zone))
            assertEquals("It was saved. You’ll find it in Queue.", Words.saved(kind, null, now, now, zone))
        }
        assertTrue(Words.saved(SaveAs.SCHEDULE, false, now, now, zone).startsWith("Scheduled"))
        assertEquals("Saved as a draft", Words.saved(SaveAs.DRAFT, null, now, now, zone))
    }

    @Test fun `a time that has gone by is never sent, not even again`() {
        val late = draft(shop).copy(at = now.minusSeconds(60).toEpochMilli())
        assertEquals(listOf<Missing>(Missing.Past), late.missing(SaveAs.SCHEDULE, channels, phone, now))
        assertEquals(listOf<Missing>(Missing.Past), late.missing(SaveAs.UPDATE, channels, phone, now))
        assertEquals(emptyList(), late.missing(SaveAs.DRAFT, channels, phone, now))
        val (unsure, _) = press(saver(null), draft(shop))
        assertTrue(!unsure.tooLate(now))
        assertTrue(unsure.tooLate(now.plusSeconds(3601)))
        assertTrue(!unsure.startOver().tooLate(now.plusSeconds(3601)))
    }

    @Test fun `with no room to write it down, nothing is sent`() {
        val saver = Saver({ error("sent") }, { throw java.io.IOException("full") })
        val (after, result) = press(saver, draft(shop))
        assertEquals(Saved.No(Words.FULL), result)
        assertNull(after.unsure)
    }

    @Test fun `only the channels that weren't saved are sent again`() {
        val (unsure, _) = press(saver(null), draft(shop, other))
        val (_, result) = again(saver(answer(409, """{"calendarAlreadySaved":true,"savedIntegrationIds":["$shop"]}"""), yes(other)), unsure)
        assertEquals(Saved.Yes(), result)
        assertEquals(listOf(ids(sent[0])[1]), ids(sent[2]))
        assertEquals(listOf(other), kept.last().channels)
    }

    @Test fun `a refusal lets the owner change it, with new ids`() {
        val (refused, result) = press(saver(answer(400, """{"message":"That time has passed","calendarRefused":true}""")), draft(shop, other))
        assertEquals(Saved.No("That time has passed"), result)
        assertNull(refused.unsure)
        press(saver(yes(shop, other)), refused)
        assertNotEquals(ids(sent[0]), ids(sent[1]))
    }

    @Test fun `what each first answer means`() {
        fun one(answer: Answer) = press(saver(answer), draft(shop)).second
        fun two(answer: Answer) = press(saver(answer), draft(shop, other)).second
        for (status in listOf(400, 402, 403, 404, 406, 422)) assertTrue(one(answer(status, "{}")) is Saved.No, "$status")
        for (status in listOf(400, 403, 404, 422)) assertTrue(two(answer(status, "{}")) is Saved.Unsure, "$status")
        for (status in listOf(402, 406)) assertTrue(two(answer(status, "{}")) is Saved.No, "$status")
        for (status in listOf(409, 429, 500, 502, 504)) assertTrue(one(answer(status, "{}")) is Saved.Unsure, "$status")
        assertEquals(Saved.No(null, signedOut = true), two(answer(401, "null")))
        assertEquals(Saved.No(null), two(Answer(403, null, notYours = true)))
        assertEquals(Saved.No(null, changed = true), one(answer(409, """{"calendarStale":true}""")))
        assertTrue(two(answer(409, """{"calendarStale":true}""")) is Saved.Unsure)
        assertEquals(Saved.No(null, changed = true), two(answer(409, """{"calendarStale":true,"calendarRefused":true}""")))
        assertEquals(Saved.Yes(null), one(answer(409, """{"calendarAlreadySaved":true}""")))
        assertTrue(two(answer(409, """{"calendarAlreadySaved":true}""")) is Saved.Unsure)
        assertTrue(one(answer(409, """{"calendarAlreadySaved":true,"savedIntegrationIds":["someone-else"]}""")) is Saved.Unsure)
        // too few receipts, or none
        assertTrue(two(yes(shop)) is Saved.Unsure)
        assertTrue(one(answer(201, "[]")) is Saved.Unsure)
        assertTrue(one(Answer(200, null)) is Saved.Unsure)
    }

    @Test fun `a refusal before the server looks doesn't settle an unsure save`() {
        val (unsure, _) = press(saver(null), draft(shop))
        for (status in listOf(400, 401, 402, 403, 404, 406, 422)) {
            val (still, result) = again(saver(answer(status, "{}")), unsure)
            assertTrue(result is Saved.Unsure, "$status")
            assertNotNull(still.unsure)
        }
        assertEquals(Saved.No(null), again(saver(answer(403, """{"calendarRefused":true}""")), unsure).second)
        val fresh = unsure.startOver()
        press(saver(yes(shop)), fresh)
        assertNotEquals(ids(sent.first()), ids(sent.last()))
    }

    @Test fun `a changed post keeps what it was loaded with`() {
        val loaded = fixture("group", PostGroup.serializer()).let {
            it.copy(
                calendarCheck = "check",
                settings = JsonObject(it.settings + mapOf("odd" to JsonPrimitive(1), "automationId" to JsonPrimitive("a1"))),
                posts = it.posts.map { part -> part.copy(intervalInDays = 7, tags = listOf(PostTag(TagName("Offers")))) },
            )
        }
        val draft = assertNotNull(draftOf(loaded, "shop"))
        assertEquals(SaveAs.UPDATE, draft.mainAction())
        assertEquals(SaveAs.SCHEDULE, draft.copy(at = draft.at!! + 60_000).mainAction())
        val body = draft.copy(settings = mapOf(shop to JsonObject(mapOf("post_type" to JsonPrimitive("story"))))).body(SaveAs.UPDATE, channels, phone)
        val post = posts(body).single()
        assertEquals("7", body.text("inter"))
        assertEquals("""[{"value":"Offers","label":"Offers"}]""", body["tags"].toString())
        assertEquals("check", post.text("calendarCheck"))
        assertEquals(loaded.group, post.text("group"))
        assertEquals(loaded.version, post.text("calendarVersion"))
        assertEquals("a1", post.text("automationId"))
        val settings = post["settings"] as JsonObject
        assertEquals("story", settings.text("post_type"))
        assertEquals("1", settings.text("odd"))
        assertNull(settings["automationId"])
        val part = (post["value"] as JsonArray).single() as JsonObject
        assertEquals(loaded.first.id, part.text("id"))
        assertEquals(loaded.first.content, part.text("content"))
        assertEquals(loaded.first.image, part["image"])
        // a receipt for some other post isn't this save
        assertTrue(press(saver(yes(shop)), draft).second is Saved.Unsure)
    }

    @Test fun `approving sends every part as it came`() {
        val loaded = fixture("group", PostGroup.serializer()).let {
            it.copy(posts = listOf(it.first.copy(content = "<p>One <strong>bold</strong></p>"), it.first.copy(id = "second", delay = 5, content = "<p>Two</p>")))
        }
        assertNull(draftOf(loaded, "shop"))
        val body = assertNotNull(sameAgain(loaded, "shop")).body(SaveAs.SCHEDULE, channels, phone)
        val parts = (posts(body).single()["value"] as JsonArray).map { it as JsonObject }
        assertEquals(listOf("<p>One <strong>bold</strong></p>", "<p>Two</p>"), parts.map { it.text("content") })
        assertEquals("5", parts[1].text("delay"))
    }

    @Test fun `says what is missing`() {
        val insta = channels.first { it.identifier == "instagram" }.id
        fun Draft.wrong(kind: SaveAs = SaveAs.SCHEDULE) = missing(kind, this@SaveTest.channels, phone, now)
        assertEquals(emptyList(), draft(shop).wrong())
        assertEquals(listOf(Missing.Channel, Missing.Words), Draft(business = "shop", at = now.toEpochMilli()).wrong())
        assertEquals(listOf(Missing.Picture(insta)), draft(insta, shop).wrong())
        assertEquals(emptyList(), draft(insta).wrong(SaveAs.DRAFT))
        assertEquals(listOf(Missing.Past), draft(shop).copy(at = now.toEpochMilli() - 1).wrong())
        assertEquals(listOf(Missing.Time), draft(shop).copy(at = null).wrong())
        val photo = DraftMedia(uploaded = JsonObject(mapOf("id" to JsonPrimitive("m"), "path" to JsonPrimitive("https://x/y.jpg"))))
        assertEquals(listOf(Missing.TooMany(other, 4)), draft(other).copy(media = List(5) { photo }).wrong())
        assertEquals(listOf(Missing.VideoAlone(shop)), draft(shop).copy(media = listOf(photo, photo.copy(video = true))).wrong())
        assertEquals(listOf(Missing.Upload), draft(shop).copy(media = listOf(DraftMedia(file = "a.jpg"))).wrong())
        assertEquals(listOf(Missing.Words), draft(shop, other).copy(textFor = mapOf(other to " ")).wrong())
        val listed: PhoneInfo = phone.copy(channels = listOf(PhoneChannel(listOf("facebook"), fields = listOf(PhoneField("board", "Board", "list", required = true)))))
        assertEquals(listOf(Missing.Field(shop, "Board"), Missing.Website(other)), draft(shop, other).missing(SaveAs.SCHEDULE, this.channels, listed, now))
        assertEquals("Shop: choose a board.", Words.missing(Missing.Field(shop, "Board")) { "Shop" })
    }

    @Test fun `alt text can be added and taken away`() {
        val item = DraftMedia(uploaded = JsonObject(mapOf("id" to JsonPrimitive("m"), "alt" to JsonPrimitive("Eggs"))))
        assertEquals("Eggs", item.wire()?.text("alt"))
        assertEquals("Six eggs", item.copy(alt = "Six eggs").wire()?.text("alt"))
        assertNull(item.copy(alt = "").wire()?.get("alt"))
    }

    @Test fun `a refusal of the rest names what was saved`() {
        val (unsure) = press(saver(null), draft(shop, other))
        val half = again(saver(answer(409, """{"calendarAlreadySaved":true,"savedIntegrationIds":["$shop"]}"""), null), unsure)
        assertTrue(half.second is Saved.Unsure)
        // the app may have been closed in between
        val read = json.decodeFromString(Draft.serializer(), json.encodeToString(Draft.serializer(), half.first))
        val (left, result) = again(saver(answer(403, """{"calendarRefused":true}""")), read)
        assertEquals(Saved.No(null, saved = listOf(shop)), result)
        assertEquals(listOf(other), left.channels)
        assertEquals("It’s saved for Shop, but not for the rest.", Words.notSaved(result as Saved.No) { "Shop" })
        assertEquals(Words.NOT_SAVED, Words.notSaved(Saved.No(null)) { "Shop" })
    }

    @Test fun `a list shows a move or a save before it is loaded again`() {
        fun row(id: String, day: Int, state: PostState = PostState.QUEUE) =
            PostRow(id, "<p>$id</p>", "2027-01-0${day}T09:00:00.000Z", state, group = "g$id", channel = RowChannel("c"), error = "x".takeIf { state == PostState.ERROR })
        val (a, b, c) = listOf(row("a", 1), row("b", 2), row("c", 3))
        val later = a.moved(Instant.parse("2027-01-02T10:30:00Z"))
        assertEquals("2027-01-02T10:30:00.000Z" to "ga", later.date to later.group)
        assertEquals(listOf(b, later, c), listOf(a, b, c).settled("a", later))
        assertEquals(listOf(b, c), listOf(a, b, c).settled("a", null))
        // loaded again meanwhile, so it has its new group already: still one line
        assertEquals(listOf(b, later, c), listOf(a.copy(group = "new"), b, c).settled("a", later))
        // the end of a long list isn't known, so nothing is said to be there
        val far = a.moved(Instant.parse("2027-02-01T09:00:00Z"))
        assertEquals(listOf(b, c), PostPage(listOf(a, b, c), more = true).settled("a", far).posts)
        assertEquals(listOf(b, c, far), PostPage(listOf(a, b, c)).settled("a", far).posts)

        assertEquals(PostState.DRAFT, row("d", 4, PostState.DRAFT).moved(b.at).state)
        val failed = row("e", 1, PostState.ERROR)
        assertEquals(PostState.QUEUE to null, failed.moved(b.at).let { it.state to it.error })

        val body = Json.parseToJsonElement("""{"date":"2027-01-05T08:00:00","posts":[{"value":[{"id":"d","content":"<p>New</p>"}]}]}""").jsonObject
        val draft = row("d", 4, PostState.DRAFT)
        assertEquals(draft.copy(content = "<p>New</p>", date = "2027-01-05T08:00:00.000Z", state = PostState.QUEUE), draft.saved(Attempt(SaveAs.SCHEDULE, listOf("c"), body)))
        assertEquals(PostState.DRAFT, draft.saved(Attempt(SaveAs.UPDATE, listOf("c"), body)).state)

        // a line keeps all of it as it was saved, to compare when the server says that it was changed
        val post = fixture("group", PostGroup.serializer())
        val mine = assertNotNull(sameAgain(post, "b")).copy(asIs = false, text = "New words", at = Instant.parse("2027-01-05T08:00:00Z").toEpochMilli())
        val sent = Attempt(SaveAs.SCHEDULE, mine.channels, mine.body(SaveAs.SCHEDULE, fixture("channels", Channels.serializer()).integrations, fixture("phone", PhoneInfo.serializer())))
        val now = post.copy(group = "new", posts = post.posts.map { it.copy(content = "<p>New words</p>", publishDate = "2027-01-05T08:00:00.000Z", updatedAt = a.date) })
        val whole = assertNotNull(draft.saved(sent, post.loaded()).whole)
        assertTrue(whole.reads(now.loaded()) && !whole.reads(post.loaded()))
        val moved = draft.copy(state = PostState.QUEUE, whole = whole).moved(b.at).whole
        assertEquals(true, moved?.reads(now.copy(posts = now.posts.map { it.copy(publishDate = b.date) }).loaded()))

        fun waits(id: String) = WaitingPost(id, "g$id", publishDate = a.date, channel = WaitingChannel("c"))
        assertEquals(Waiting(listOf(waits("b")), 6), Waiting(listOf(waits("a"), waits("b")), 7).without("a").without("gone"))
        // the last of the first ones isn't the last
        assertEquals(1, Waiting(listOf(waits("a")), 2).without("a").total)
        assertEquals(0, Waiting(listOf(waits("a")), 1).without("a").total)
    }
}
