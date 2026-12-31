package com.kanosena.app.core

import java.io.File
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonObject
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import mockwebserver3.SocketEffect

/** Behaves as ours/docs/photo-posts.md says, with the tricks a phone's connection plays. */
private class PhotoServer : Dispatcher() {
    enum class Trick { LostAnswer, HalfAnswer, NeverArrives }
    class Known(val body: String, val business: String?, val state: String, val replaces: String?)
    class Sent(val body: String, val business: String?, val token: String?)

    val tricks = CopyOnWriteArrayList<Trick>()
    val known = ConcurrentHashMap<String, Known>()
    val sent = CopyOnWriteArrayList<Sent>()
    @Volatile var looked = 0
    @Volatile var uploads = 0
    @Volatile var refusal: Pair<Int, String>? = null
    @Volatile var setup = """{"on":true,"most":20,"noteMax":500,"about":null,"channels":[{"id":"a","name":"A","identifier":"x","chosen":true,"why":null},{"id":"b","name":"B","identifier":"y","chosen":false,"why":null},{"id":"c","name":"C","identifier":"z","chosen":true,"why":"Not for this."}],"everyDays":2,"askPeople":true,"batches":BATCHES}"""
    @Volatile var batches = "[]"
    @Volatile var stuck = false
    @Volatile var lostUndo = false

    /** What it says to every decision about a post or a batch. */
    @Volatile var no: Pair<Int, String>? = null

    /** No answer to a look either, as without a signal. */
    @Volatile var deaf = false

    /** Answers wait until this is off again. */
    @Volatile var slow = false

    /** Businesses they can't get into any more. */
    @Volatile var gone = emptySet<String>()

    /** What was on its way when the connection broke. */
    val lost = CopyOnWriteArrayList<String>()

    /** Whole batches as the server has them, instead of the ones made here. */
    val ready = ConcurrentHashMap<String, String>()

    private fun say(status: Int, body: String) = MockResponse.Builder().code(status).body(body).build()
    private fun batch(id: String) = ready[id] ?: known[id]?.let {
        """{"id":"$id","state":"${it.state}","photos":2,"first":null,"posts":[],"again":[],"replaces":${it.replaces?.let { "\"$it\"" }}}"""
    }

    override fun dispatch(request: RecordedRequest): MockResponse {
        val path = request.url.encodedPath.removePrefix("/api/")
        val parts = path.split('/')
        while (slow) Thread.sleep(5)
        if (request.headers["showorg"] in gone) return MockResponse.Builder().code(403).addHeader("reload", "true").build()
        return when {
            path == "media/upload-simple" -> say(200, """{"id":"m${++uploads}","path":"https://example.test/$uploads.jpg","organizationId":"x"}""")
            path == "ours/photo-posts" && request.method == "GET" -> if (setup.isEmpty()) say(404, """{"message":"Not found"}""") else say(200, setup.replace("BATCHES", batches))
            path == "ours/photo-posts" -> {
                val body = request.body?.utf8().orEmpty()
                if (tricks.firstOrNull() == Trick.NeverArrives) {
                    tricks.removeAt(0)
                    lost += body
                    return MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build()
                }
                sent += Sent(body, request.headers["showorg"], request.headers["auth"])
                refusal?.let { return say(it.first, it.second) }
                val fields = json.parseToJsonElement(body) as JsonObject
                val id = fields.text("id")!!
                val old = known[id]
                if (old != null && old.body != body) return say(409, """{"message":"These photos were already sent another way."}""")
                known[id] = old ?: Known(body, request.headers["showorg"], "writing", (fields["replaces"] as? JsonObject)?.text("batch"))
                // the question has been answered: it isn't in the first batch any more
                (fields["replaces"] as? JsonObject)?.let { place ->
                    val first = place.text("batch")!!
                    ready[first]?.let { ready[first] = it.replace(""""again":[]""", """"again":["$id"]""").replace(Regex(",\\{\"key\":\"${place.text("post")}\".*?\\}\\}"), "") }
                }
                when (tricks.removeFirstOrNull()) {
                    Trick.LostAnswer -> MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build()
                    Trick.HalfAnswer -> say(200, batch(id)!!.take(40))
                    else -> say(200, batch(id)!!)
                }
            }
            request.method == "POST" && no != null -> say(no!!.first, no!!.second)
            deaf && request.method == "GET" -> MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build()
            parts.last() == "undo" -> {
                val id = parts[parts.size - 2]
                if (stuck) {
                    ready[id] = """{"id":"$id","state":"undone","photos":2,"posts":[],"again":[],"gone":0,"still":1}"""
                    return say(503, """{"statusCode":503,"message":"We couldn’t take everything off your calendar. Please try again."}""")
                }
                ready.remove(id)
                if (lostUndo) {
                    ready[id] = """{"id":"$id","state":"undone","photos":1,"posts":[]}"""
                    return MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build()
                }
                say(200, """{"id":"$id","state":"undone","photos":2,"posts":[],"again":[],"gone":2,"still":0}""")
            }
            else -> {
                looked++
                batch(parts.last())?.let { say(200, it) } ?: say(404, """{"message":"We couldn’t find these photos."}""")
            }
        }
    }
}

class PhotoTest {
    private val web = MockWebServer()
    private val server = PhotoServer()
    private val folder = createTempDirectory("photos").toFile()
    private val store = PhotoStore(folder)
    private val owner = Owner("me", Business("shop", "Shop"))
    private val session = object : Session {
        override var token: String? = "secret"
        override var business: String? = "shop"
    }
    private lateinit var api: Api
    private var time = Instant.now()
    private val photo: suspend (File) -> Unit = { it.writeText("a photo") }

    @BeforeTest fun start() {
        web.dispatcher = server
        web.start()
        api = Api("http://localhost:${web.port}/api", session, "1.0.0")
    }
    @AfterTest fun stop() {
        web.close()
        folder.deleteRecursively()
    }

    private val PhotoDesk.now get() = state.value
    private suspend fun until(what: () -> Boolean) = withTimeout(5_000) { while (!what()) delay(5) }

    /** Each test gets its own scope, which ends with it as an app that is closed. */
    private fun trying(work: suspend CoroutineScope.() -> Unit) = runBlocking {
        val inside = CoroutineScope(coroutineContext + Job(coroutineContext[Job]))
        try {
            inside.work()
        } finally {
            inside.cancel()
        }
    }

    private suspend fun CoroutineScope.desk(owner: Owner = this@PhotoTest.owner, patience: Long = 20_000): PhotoDesk {
        val desk = PhotoDesk(store, this, { from, to -> if (from.readText() == "no photo") throw IOException() else from.copyTo(to) }, patience, { time }, { delay(if (it > 30_000) 50 else 5) })
        desk.open(owner, api)
        desk.refresh()
        return desk
    }

    private suspend fun ready(desk: PhotoDesk): String {
        val id = desk.begin(listOf(photo, photo))!!
        until { desk.now.batch(id)?.sent == 2 && desk.now.setup != null }
        return id
    }

    @Test fun `reads the server's own answers`() {
        val setup = fixture("photo-setup", PhotoSetup.serializer())
        assertTrue(setup.on && !setup.demo && setup.about == null && setup.most == 20)
        assertEquals(listOf("facebook", "instagram"), setup.channels.filter { it.chosen }.map { it.identifier }.sorted())
        assertEquals(setup.batches[1].id, setup.batches[0].replaces)
        assertEquals(BatchState.WRITING, fixture("photo-writing", PhotoAnswer.serializer()).state)

        val done = PhotoResult(listOf(fixture("photo-done", PhotoAnswer.serializer())))
        assertEquals(listOf("p2", "p3", "p4"), done.planned.map { it.post.key })
        assertEquals(listOf("p1" to false, "p5" to true), done.needsYou.map { it.post.key to it.post.held?.question })
        assertTrue(done.canUndo && done.goneOut == 0)

        val both = PhotoResult(listOf("photo-again", "photo-answer").map { fixture(it, PhotoAnswer.serializer()) })
        assertEquals(listOf(both.answers[1].id), both.first.again)
        assertEquals(both.id, both.answers[1].replaces)
        assertEquals(4 to 1, both.planned.size to both.needsYou.size)

        val undone = PhotoResult(listOf(fixture("photo-undone", PhotoAnswer.serializer())))
        assertTrue(undone.state == BatchState.UNDONE && undone.still == 0 && !undone.canUndo)
        assertEquals(1, PhotoResult(listOf(fixture("photo-still", PhotoAnswer.serializer()))).still)
    }

    @Test fun `a word we don't know is never sent`() {
        val answer = json.decodeFromString(PhotoAnswer.serializer(), """{"id":"1","state":"new","posts":[{"key":"p1","channels":[{"id":"a","state":"posted","date":"2027-01-01T09:00:00.000Z"}]}]}""")
        assertEquals(BatchState.UNKNOWN to PlacedState.UNKNOWN, answer.state to answer.posts[0].channels[0].state)
        assertEquals("Open it in the calendar", Words.placed(answer.posts[0].channels[0], Instant.now(), java.time.ZoneOffset.UTC))
        assertEquals(0, PhotoResult(listOf(answer.copy(state = BatchState.DONE))).goneOut)
        val sent = json.decodeFromString(PhotoAnswer.serializer(), """{"id":"1","state":"done","posts":[{"key":"p1","channels":[{"id":"a","state":"sent"}]}]}""")
        assertEquals(1, PhotoResult(listOf(sent)).goneOut)
    }

    @Test fun `nothing is asked for before the button`() = trying {
        val desk = desk()
        val id = ready(desk)
        delay(50)
        assertTrue(server.sent.isEmpty())
        desk.change(id) { it.copy(note = "Two days", channels = listOf("a", "b"), everyDays = 7, askPeople = false) }
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        val press = desk.now.batch(id)!!.press!!
        assertEquals(
            """{"id":"${press.id}","media":[{"id":"m1","path":"https://example.test/1.jpg"},{"id":"m2","path":"https://example.test/2.jpg"}],"note":"Two days","timezone":"${press.zone}","channels":["a","b"],"everyDays":7,"askPeople":false}""",
            server.sent.single().body,
        )
        assertEquals("shop" to "secret", server.sent[0].let { it.business to it.token })
        assertEquals(BatchState.WRITING, desk.now.answers[press.id]?.state)
        assertEquals(press.id, desk.now.led[id])
        // what was fixed stays so
        desk.change(id) { it.copy(note = "Something else") }
        assertEquals("Two days", desk.now.batch(id)!!.note)
    }

    @Test fun `a lost answer never makes two`() = trying {
        server.tricks += PhotoServer.Trick.LostAnswer
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertEquals(1 to 1, server.known.size to server.sent.size)
        assertTrue(server.looked >= 1)
    }

    @Test fun `an answer that breaks off is asked for again`() = trying {
        server.tricks += PhotoServer.Trick.HalfAnswer
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertNull(desk.now.batch(id)?.refusal)
        assertEquals(1 to 1, server.known.size to server.sent.size)
        assertTrue(server.looked >= 1)
    }

    @Test fun `what never arrived is sent again word for word`() = trying {
        server.tricks += PhotoServer.Trick.NeverArrives
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertEquals(1, server.known.size)
        assertEquals(desk.now.batch(id)!!.press!!.id, server.known.keys.single())
        assertEquals(server.lost.single(), server.sent.single().body)
    }

    @Test fun `goes on after the app was closed`() {
        lateinit var id: String
        lateinit var name: String
        trying {
            server.tricks += PhotoServer.Trick.NeverArrives
            val desk = desk(owner.copy(zone = "Asia/Tokyo"))
            id = ready(desk)
            desk.press(id)
            name = desk.now.batch(id)!!.press!!.id
            // closed before it went
        }
        server.tricks.clear()
        trying {
            assertTrue(store.all("me").single().press != null)
            val desk = desk(owner.copy(zone = "America/New_York"))
            until { desk.now.batch(id)?.landed == true }
            // the time zone it was pressed in stays with it
            assertEquals("Asia/Tokyo", desk.now.batch(id)?.press?.zone)
            assertTrue(server.sent.all { "\"timezone\":\"Asia/Tokyo\"" in it.body })
            assertEquals(name, server.known.keys.single())
            assertEquals(2, server.uploads, "photos that are there don't go up again")
            // the second time it opens it is only followed
            assertEquals(1, server.sent.size)
        }
    }

    @Test fun `after a day it asks again`() {
        lateinit var id: String
        trying {
            val desk = desk()
            id = ready(desk)
            server.tricks += List(50) { PhotoServer.Trick.NeverArrives }
            desk.press(id)
            delay(30)
        }
        server.tricks.clear()
        time += Duration.ofHours(25)
        trying {
            val desk = desk()
            until { desk.now.batch(id)?.refusal != null }
            assertEquals(Words.PHOTOS_TOO_OLD, desk.now.batch(id)!!.refusal)
            assertNull(desk.now.batch(id)!!.press)
            assertTrue(server.sent.isEmpty())
            // pressing again is a new yes
            desk.press(id)
            until { desk.now.batch(id)?.landed == true }
            assertEquals(1, server.known.size)
        }
    }

    @Test fun `after a day what did arrive is shown`() {
        lateinit var id: String
        trying {
            server.tricks += PhotoServer.Trick.LostAnswer
            val desk = desk()
            id = ready(desk)
            desk.press(id)
            until { server.known.size == 1 }
        }
        time += Duration.ofHours(25)
        trying {
            val desk = desk()
            until { desk.now.batch(id)?.landed == true }
            assertEquals(1, server.sent.size)
        }
    }

    @Test fun `a missing photo goes up again with a new name`() = trying {
        server.refusal = 400 to """{"message":"One of these photos is gone. Please add it again."}"""
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.refusal != null }
        assertEquals("One of these photos is gone. Please add it again.", desk.now.batch(id)!!.refusal)
        server.refusal = null
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertEquals(4, server.uploads)
        val (first, second) = server.sent.map { (json.parseToJsonElement(it.body) as JsonObject).text("id") }
        assertNotEquals(first, second)
    }

    @Test fun `a no is shown and keeps the photos`() {
        for (status in listOf(402, 403, 429)) trying {
            server.sent.clear()
            server.refusal = status to """{"message":"Your plan has ended. Choose one on Plan and usage: https://app.example.com/plan"}"""
            val desk = desk()
            val id = ready(desk)
            desk.press(id)
            until { desk.now.batch(id)?.refusal != null }
            assertEquals("Your plan has ended.", desk.now.batch(id)!!.refusal)
            assertEquals(2 to null, desk.now.batch(id)!!.sent to desk.now.batch(id)!!.press)
            delay(30)
            assertEquals(1, server.sent.size)
            desk.throwAway(id)
        }
    }

    @Test fun `when nothing can be written it says so`() = trying {
        server.refusal = 503 to """{"statusCode":503,"message":"We can’t write posts just now."}"""
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.refusal != null }
        assertEquals("We can’t write posts just now.", desk.now.batch(id)!!.refusal)
        assertEquals(1, server.sent.size)
    }

    @Test fun `a server that is out for a moment is asked again`() = trying {
        server.refusal = 503 to "<html>"
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { server.sent.size >= 2 }
        server.refusal = null
        until { desk.now.batch(id)?.landed == true }
        assertEquals(1, server.known.size)
    }

    @Test fun `switched off meanwhile keeps the photos`() = trying {
        server.refusal = 404 to """{"message":"Not found"}"""
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.refusal != null }
        assertEquals(Words.PHOTOS_STILL_HERE, desk.now.batch(id)!!.refusal)
    }

    @Test fun `a taken name is looked at and never sent again by itself`() = trying {
        server.refusal = 409 to """{"message":"These photos were already sent another way. Please choose them again."}"""
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.refusal != null }
        delay(30)
        assertEquals(Words.PHOTOS_NOT_SENT, desk.now.batch(id)!!.refusal)
        assertEquals(1 to 1, server.sent.size to server.looked)
    }

    @Test fun `never under another person, and always for its own business`() {
        lateinit var id: String
        trying {
            val desk = desk()
            id = ready(desk)
            server.tricks += List(50) { PhotoServer.Trick.NeverArrives }
            desk.press(id)
            delay(20)
        }
        server.tricks.clear()
        trying {
            desk(owner.copy(person = "someone else"))
            delay(50)
            assertTrue(server.sent.isEmpty())
        }
        trying {
            session.business = "other"
            val desk = desk(Owner("me", Business("other", "Other")))
            until { desk.now.batch(id)?.landed == true }
            assertEquals("shop", server.sent.single().business)
            // and it isn't shown there
            assertTrue(desk.now.unsent.isEmpty() && desk.now.answers.isEmpty() && desk.now.news.isEmpty())
        }
    }

    @Test fun `signed out sends nothing`() = trying {
        val desk = desk()
        val id = ready(desk)
        session.token = null
        desk.press(id)
        delay(30)
        assertTrue(server.sent.isEmpty() && store.all("me").single().press != null)
        desk.close()
        assertNull(store.owner)
        assertEquals(1, store.all("me").size)
    }

    @Test fun `a photo that won't open is left out`() = trying {
        val desk = desk()
        val id = desk.begin(listOf(photo, { it.writeText("no photo") }))!!
        until { desk.now.batch(id)?.let { it.isReady && it.photos.size == 1 } == true }
        assertEquals(1, desk.now.leftOut[id])
    }

    @Test fun `a photo that doesn't come can be left out`() = trying {
        val desk = desk(patience = 20)
        val id = desk.begin(listOf(photo, { awaitCancellation() }, photo))!!
        until { desk.now.slow[id] != null }
        assertEquals(PhotoState.Missing.PHOTOS, desk.now.missing(desk.now.batch(id)!!))
        desk.goOnWithoutSlow(id)
        until { desk.now.batch(id)?.sent == 2 }
        assertEquals(2, desk.now.batch(id)!!.photos.size)
        assertNull(desk.now.missing(desk.now.batch(id)!!))
    }

    @Test fun `more can be added until the button is pressed`() = trying {
        server.setup = server.setup.replace("\"most\":20", "\"most\":4")
        val desk = desk()
        val id = desk.begin(listOf(photo))!!
        until { desk.now.batch(id)?.sent == 1 && desk.now.setup != null }
        desk.add(listOf(photo, photo), id)
        until { desk.now.batch(id)?.sent == 3 }
        assertEquals(1, desk.now.room(desk.now.batch(id)!!))
        assertEquals(3, store.all("me").single().photos.size)
        // no more than the server takes
        desk.add(listOf(photo, photo), id)
        until { desk.now.batch(id)?.sent == 4 }
        assertEquals(0, desk.now.room(desk.now.batch(id)!!))
        desk.remove(desk.now.batch(id)!!.photos.first().id, id)
        desk.press(id)
        desk.add(listOf(photo), id)
        until { server.sent.isNotEmpty() }
        assertEquals(3, Regex("example.test/").findAll(server.sent.single().body).count())
    }

    @Test fun `what the business does is asked when it isn't known`() = trying {
        server.setup = server.setup.replace(""""about":null""", """"about":{"question":"What does your business do?","max":300}""")
        val desk = desk()
        val id = ready(desk)
        assertEquals(PhotoState.Missing.ABOUT, desk.now.missing(desk.now.batch(id)!!))
        desk.press(id)
        assertNull(desk.now.batch(id)!!.press)
        desk.change(id) { it.copy(about = " We fit boilers ") }
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertContains(server.sent.single().body, """"about":"We fit boilers"""")
    }

    private val first = """{"id":"old","state":"done","photos":2,"again":[],"posts":[{"key":"p1","photos":[],"channels":[{"id":"a","identifier":"x","postId":"1","date":"2027-01-02T09:00:00Z","state":"scheduled"}]},{"key":"p2","photos":[],"channels":[],"held":{"reason":"What is it?","question":true}}]}"""

    @Test fun `a held one is sent again with words, in its place`() = trying {
        server.ready["old"] = first
        val desk = desk()
        desk.reload("old")
        val id = desk.beginAgain(listOf(Media("m9", "https://example.test/9.jpg")), replaces = PhotoBatch.Place("old", "p2"), question = "What is it?")!!
        assertEquals(PhotoState.Missing.WORDS, desk.now.missing(desk.now.batch(id)!!))
        desk.change(id) { it.copy(note = "A new boiler") }
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        val body = server.sent.single().body
        assertContains(body, """"replaces":{"batch":"old","post":"p2"}""")
        assertContains(body, """"note":"A new boiler"""")
        // where and how often are the first batch's
        for (word in listOf("channels", "everyDays", "askPeople", "askAll")) assertFalse(word in body, word)
        // it is shown in the first one, in place of the question
        val result = desk.now.result("old")!!
        assertEquals("old", desk.now.led[id])
        assertEquals(1, result.writing)
        assertTrue(result.needsYou.isEmpty() && result.planned.size == 1)
    }

    // As the website does since 28/12/2026

    private fun result(vararg answers: String) = PhotoResult(answers.map { json.decodeFromString(PhotoAnswer.serializer(), it) })
    private fun names(vararg all: Spot) = Names(mapOf("x" to "Facebook", "y" to "Instagram"), all.toList())
    private val today = LocalDate.of(2026, 12, 28)

    @Test fun `every channel is named before the first press`() {
        val spots = listOf("x", "y", "t").map { PhotoChannel(it, "Bloom", it) }
        val names = Names(mapOf("x" to "Facebook", "y" to "Instagram", "t" to "Telegram"), spots)
        assertEquals("On Facebook, Instagram and Telegram", Words.on(names.listed(spots)))
        assertEquals("On Facebook", Words.on(names.listed(spots.take(1))))
    }

    @Test fun `what was left out is no question`() = trying {
        val held = """"photos":[],"channels":[],"held":"""
        val result = result(
            """{"id":"1","state":"done","again":["2"],"posts":[{"key":"p1",$held{"reason":"A child can be seen.","question":false}},{"key":"p2",$held{"reason":"Nearly the same.","question":true,"unused":true}}]}""",
            """{"id":"2","state":"done","replaces":"1","posts":[{"key":"p1",$held{"reason":"Press Schedule.","question":false,"unused":true}}]}""",
        )
        assertEquals(listOf("1 p2"), result.unused.map { it.id })
        // the post of an answer waits for a yes, whatever it is called
        assertEquals(listOf("1 p1", "2 p1"), result.needsYou.map { it.id })
        assertEquals("2 posts need a quick look", Words.title(result))
        assertEquals("2 posts need a quick look" to "Tap to look at them.", Words.resultCard(result, null, Instant.now(), java.time.ZoneOffset.UTC))
        val none = result("""{"id":"3","state":"done","posts":[{"key":"p1",$held{"reason":"In another post.","question":false,"unused":true}}]}""")
        assertEquals("Nothing is scheduled yet" to "None of these photos was used.", Words.resultCard(none, null, Instant.now(), java.time.ZoneOffset.UTC))

        // and it may go without a word more
        server.ready["old"] = first
        val desk = desk()
        val id = desk.beginAgain(listOf(Media("m9", "https://example.test/9.jpg")), replaces = PhotoBatch.Place("old", "p2"), question = "Nearly the same.", isOptional = true)!!
        assertNull(desk.now.missing(desk.now.batch(id)!!))
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertFalse("note" in server.sent.single().body)
    }

    private fun asked(vararg questions: Boolean, more: String = "", again: String = "") = result(
        """{"id":"1","state":"done","again":[$again],"posts":[${(questions.mapIndexed { i, it -> """{"key":"p$i","channels":[],"held":{"reason":"R","question":$it}}""" } + listOf(more).filter { it.isNotEmpty() }).joinToString()}]}""",
    )

    @Test fun `says what the photos need when nothing could be scheduled`() {
        fun words(result: PhotoResult) = Words.title(result).also { assertEquals(it to "Nothing is scheduled yet.", Words.resultCard(result, null, Instant.now(), java.time.ZoneOffset.UTC)) }
        assertEquals("2 posts need a quick answer", words(asked(true, true)))
        assertEquals("2 posts need a quick look", words(asked(true, false)))
        assertEquals("1 post needs a quick answer", words(asked(true)))
        assertEquals("1 post needs a quick look", words(asked(false)))
    }

    @Test fun `only what was never scheduled is left out all at once`() {
        fun post(state: String) = """{"key":"p","channels":[{"id":"a","postId":"1","state":"$state","text":"W"}]}"""
        fun offered(result: PhotoResult) = result.canLeaveAll to result.canUndo
        assertEquals(true to false, offered(asked(true, true)))
        assertEquals(true to false, offered(asked(true, false)))
        // that one has a button of its own
        assertEquals(false to false, offered(asked(true)))
        assertEquals(false to true, offered(asked(true, true, more = post("scheduled"))))
        // it may go out again
        assertEquals(false to false, offered(asked(true, true, more = post("sent"))))
        assertEquals(false to false, offered(asked(true, true, more = post("removed"))))
        // an answer that didn't load may be scheduled
        assertEquals(false to true, offered(asked(true, true, again = "\"2\"")))
        assertEquals(Triple("Leave them all out", "Leave out all of these?", "Yes, leave them out"), Triple(Words.LEAVE_ALL, Words.LEAVE_ALL_TITLE, Words.LEAVE_ALL_YES))
    }

    @Test fun `the post of an answer waits for a yes`() {
        val result = result(
            """{"id":"1","state":"done","again":["2"],"posts":[]}""",
            """{"id":"2","state":"done","replaces":"1","posts":[{"key":"p1","photos":[],"channels":[{"id":"a","state":"waiting","text":"W"}],"held":{"reason":"Here’s your post.","question":false}}]}""",
        )
        assertEquals(1 to 0, result.needsYou.size to result.planned.size)
        assertEquals("This one isn’t scheduled yet", Words.title(PhotoResult(result.answers.drop(1))))
        assertEquals("Write my post", Words.create(isAnswer = true, askAll = false))
        assertFalse("undo" in Words.afterwards(isAnswer = true, askAll = false))
    }

    @Test fun `every post can wait for a yes`() = trying {
        server.setup = server.setup.replace(""""askPeople":true""", """"askPeople":true,"askAll":false""")
        val desk = desk()
        val id = ready(desk)
        assertEquals(false, desk.now.askAll(desk.now.batch(id)!!))
        desk.change(id) { it.copy(askAll = true) }
        server.tricks += PhotoServer.Trick.NeverArrives
        desk.press(id)
        // it is part of what they said yes to
        assertEquals(true, store.all("me").single().press?.askAll)
        until { desk.now.batch(id)?.landed == true }
        assertContains(server.sent.single().body, """"askPeople":true,"askAll":true""")
        assertEquals("Create my posts" to "You’ll read every post before it is scheduled.", Words.create(false, true) to Words.afterwards(false, true))
        assertEquals("A post a day, from your next free day, once you’ve said yes to each", Words.often(1, null, true, today))
    }

    @Test fun `a server that doesn't know that choice isn't sent it`() = trying {
        val desk = desk()
        val id = ready(desk)
        desk.change(id) { it.copy(askAll = true) }
        assertNull(desk.now.askAll(desk.now.batch(id)!!))
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertFalse("askAll" in server.sent.single().body)
    }

    @Test fun `what the note said and no post does is told`() {
        fun batch(id: String, text: String, more: String = "") = """{"id":"$id","state":"done",$more"posts":[{"key":"p1","channels":[{"id":"a","state":"scheduled","text":"$text"}]}]}"""
        val said = """"unsaid":["3 January","2 pm","St John's"],"again":["2"],"""
        assertEquals(listOf("2 pm"), result(batch("1", "At St Johns", said), batch("2", "Until 3\nJANUARY")).unsaid)
        assertEquals(listOf("3 January", "2 pm", "St John's"), result(batch("1", "Hello", said)).unsaid)
        assertTrue(result(batch("1", "Hello")).unsaid.isEmpty())
        assertEquals("""None of these posts mentions “a”, “b” or “c”, which was in your note. If one should, change it in your calendar.""", Words.unsaid(listOf("a", "b", "c"), true))
        assertEquals("""None of these posts mentions “2~pm”, which was in your note. If one should, you can change it in your calendar once it’s scheduled.""".replace('~', '\u00a0'), Words.unsaid(listOf("2 pm"), false))
    }

    @Test fun `a chosen channel that stopped working stays chosen`() = trying {
        server.setup = server.setup.replace(""""chosen":true,"why":"Not for this."""", """"chosen":true,"why":"It was disconnected","missing":true""")
        val desk = desk()
        val id = ready(desk)
        fun batch() = desk.now.batch(id)!!
        assertEquals(listOf("a", "c"), desk.now.channels(batch()))
        assertNull(desk.now.missing(batch()))
        assertEquals(listOf("These posts won’t go to C. It was disconnected."), desk.now.places(batch()).mapNotNull { place -> place.why?.let { Words.wontGo(place.name, it) } })
        val names = mapOf("facebook" to "Facebook")
        assertEquals("These posts won’t go to Bloom Hove on Facebook. Needs connecting again.", Words.wontGo(Names(names, emptyList()).label(PhotoPlace("a", "Bloom Hove", "facebook")), "Needs connecting again"))
        assertEquals("Facebook", Words.channel(names, "facebook", "Facebook"))
        // with nothing else they are asked, and none is picked for them
        desk.change(id) { it.copy(channels = listOf("c")) }
        assertEquals(PhotoState.Missing.CHANNELS, desk.now.missing(batch()))
        desk.press(id)
        assertNull(batch().press)
        desk.change(id) { it.copy(channels = listOf("b", "c")) }
        desk.press(id)
        until { batch().landed }
        assertContains(server.sent.single().body, """"channels":["b","c"]""")
    }

    @Test fun `the first day is only said when it is known`() {
        fun setup(next: String?) = json.decodeFromString(PhotoSetup.serializer(), """{"on":true,"everyDays":2,"next":${next?.let { "\"$it\"" }},"channels":[{"id":"a","chosen":true},{"id":"b"}]}""")
        val batch = PhotoBatch("me", "shop")
        val state = PhotoState(setup = setup("2026-12-29"))
        assertEquals(LocalDate.of(2026, 12, 29), state.from(batch, today))
        assertEquals("A post a day, from Tue 29 Dec", Words.often(1, state.from(batch, today), false, today))
        assertEquals("A post every other day, from your next free day", Words.often(2, null, false, today))
        assertNull(state.from(batch.copy(everyDays = 1), today))
        assertNull(state.from(batch.copy(channels = listOf("a", "b")), today))
        // as it was after all
        assertNotNull(state.from(batch.copy(channels = listOf("a"), everyDays = 2), today))
        // kept on the phone since then, not there, or nothing we can read
        for (next in listOf("2026-12-28", null, "soon")) assertNull(PhotoState(setup = setup(next)).from(batch, today), next)
    }

    /** Pressed, sent and never answered, and then taken back to change something. */
    private suspend fun unanswered(desk: PhotoDesk, trick: PhotoServer.Trick): Pair<String, String> {
        val id = ready(desk)
        server.tricks += trick
        server.deaf = true
        desk.press(id)
        until { desk.now.troubles[id] is Problem.Offline }
        val name = desk.now.batch(id)!!.press!!.id
        desk.takeBack(id)
        server.deaf = false
        assertTrue(desk.now.batch(id)!!.let { it.press == null && it.before?.press?.id == name } && !desk.now.isUnfinished)
        return id to name
    }

    @Test fun `nothing changed is the same batch`() {
        for (trick in listOf(PhotoServer.Trick.LostAnswer, PhotoServer.Trick.NeverArrives)) trying {
            server.known.clear()
            server.sent.clear()
            val desk = desk()
            val (id, name) = unanswered(desk, trick)
            desk.press(id)
            until { desk.now.batch(id)?.landed == true }
            assertEquals(listOf(name), server.known.keys.toList())
            assertEquals(1, server.sent.size)
            assertEquals(name, desk.now.led[id])
        }
    }

    @Test fun `something changed takes the place of the one that arrived`() = trying {
        val desk = desk()
        val (id, name) = unanswered(desk, PhotoServer.Trick.LostAnswer)
        desk.change(id) { it.copy(note = "Two days") }
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertEquals(2, server.sent.size)
        assertContains(server.sent[1].body, """"instead":"$name"""")
        val new = desk.now.batch(id)!!.press!!.id
        assertNotEquals(name, new)
        assertEquals(new, desk.now.led[id])
    }

    @Test fun `something changed is new when nothing had arrived`() = trying {
        val desk = desk()
        val (id, name) = unanswered(desk, PhotoServer.Trick.NeverArrives)
        desk.remove(desk.now.batch(id)!!.photos[0].id, id)
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertFalse("instead" in server.sent.single().body)
        assertFalse(server.known.containsKey(name))
    }

    @Test fun `the first try stands when the changed one is refused`() = trying {
        val desk = desk()
        val (id, name) = unanswered(desk, PhotoServer.Trick.LostAnswer)
        desk.change(id) { it.copy(everyDays = 7) }
        server.refusal = 409 to """{"message":"Some posts from your first try have been changed."}"""
        desk.press(id)
        until { desk.now.batch(id)?.refusal != null }
        assertEquals("Some posts from your first try have been changed. ${Words.FIRST_STAYS}", desk.now.batch(id)!!.refusal)
        // as it was before: that one is shown
        server.refusal = null
        desk.change(id) { it.copy(everyDays = null) }
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertEquals(name, desk.now.led[id])
        assertEquals(2, server.sent.size)
    }

    @Test fun `one that was changed says that its first try may stand`() = trying {
        val desk = desk()
        val (id) = unanswered(desk, PhotoServer.Trick.LostAnswer)
        assertEquals("Carry on with your photos" to Words.MAY_STAND, Words.phoneCard(desk.now.batch(id)!!, desk.now))
        val new = ready(desk)
        assertEquals("2 photos, nothing scheduled yet.", Words.phoneCard(desk.now.batch(new)!!, desk.now).second)
    }

    @Test fun `changes that waited over a day say that the first try stands`() {
        lateinit var id: String
        trying {
            val desk = desk()
            id = unanswered(desk, PhotoServer.Trick.LostAnswer).first
            desk.change(id) { it.copy(note = "Two days") }
            server.deaf = true
            desk.press(id)
            until { desk.now.troubles[id] is Problem.Offline }
        }
        server.deaf = false
        time += Duration.ofHours(25)
        trying {
            val desk = desk()
            until { desk.now.batch(id)?.refusal != null }
            assertEquals("${Words.CHANGES_TOO_OLD} ${Words.FIRST_STAYS}", desk.now.batch(id)!!.refusal)
            assertEquals(1, server.sent.size)
        }
    }

    @Test fun `one that failed doesn't stand`() = trying {
        val desk = desk()
        val (id, name) = unanswered(desk, PhotoServer.Trick.LostAnswer)
        server.ready[name] = """{"id":"$name","state":"failed","photos":2,"posts":[]}"""
        desk.change(id) { it.copy(note = "Two days") }
        server.refusal = 402 to """{"message":"No posts left."}"""
        desk.press(id)
        until { desk.now.batch(id)?.refusal != null }
        assertEquals("No posts left.", desk.now.batch(id)!!.refusal)
    }

    @Test fun `a question is answered once`() = trying {
        server.ready["old"] = first
        val desk = desk()
        desk.reload("old")
        val id = desk.beginAgain(listOf(Media("m9", "https://example.test/9.jpg")), "A boiler", replaces = PhotoBatch.Place("old", "p2"), question = "What is it?")!!
        until { desk.now.setup != null }
        server.tricks += PhotoServer.Trick.LostAnswer
        server.deaf = true
        desk.press(id)
        until { desk.now.troubles[id] is Problem.Offline }
        desk.takeBack(id)
        server.deaf = false
        desk.change(id) { it.copy(note = "A blue boiler") }
        desk.press(id)
        until { desk.now.led[id] == "old" }
        assertEquals(1, server.sent.size)
    }

    @Test fun `one that wasn't sent is simply taken back`() = trying {
        web.close()
        val owner = owner
        store.keep(json.decodeFromString(PhotoSetup.serializer(), server.setup.replace("BATCHES", "[]")), owner)
        val desk = desk()
        val id = desk.begin(listOf(photo))!!
        until { desk.now.batch(id)?.isReady == true && desk.now.setup != null }
        desk.press(id)
        until { desk.now.troubles[id] is Problem.Offline }
        desk.takeBack(id)
        assertEquals(null to null, desk.now.batch(id)!!.let { it.press to it.before })
        assertNull(desk.now.troubles[id])
        desk.throwAway(id)
        assertTrue(store.all("me").isEmpty())
    }

    private fun post(key: String, vararg channels: String) = """{"key":"$key","channels":[${channels.joinToString()}]}"""
    private fun place(id: String, kind: String, state: String, date: String? = null, text: String = "W", problem: String? = null) =
        """{"id":"$id","name":"Page $id","identifier":"$kind","state":"$state","text":"$text","date":${date?.let { "\"$it\"" }},"postId":${date?.let { "\"p\"" }},"problem":${problem?.let { "\"$it\"" }}}"""

    @Test fun `posts are in the order they go out, answers among them`() {
        val result = result(
            """{"id":"1","state":"done","again":["2"],"posts":[${post("a", place("a", "x", "failed"))},${post("b", place("a", "x", "scheduled", "2027-01-05T09:00:00.000Z"))},${post("c", place("a", "x", "sent", "2027-01-01T09:00:00.000Z"))}]}""",
            """{"id":"2","state":"done","replaces":"1","posts":[${post("a", place("a", "x", "scheduled", "2027-01-03T09:00:00.000Z"))}]}""",
        )
        assertEquals(listOf("1 c", "2 a", "1 b", "1 a"), result.planned.map { it.id })
    }

    @Test fun `answers in the short list are counted by the server`() = trying {
        server.batches = """[{"id":"one","replaces":null,"state":"done","photos":3,"posts":4,"needsYou":2}]"""
        server.ready["one"] = """{"id":"one","state":"done","photos":3,"again":["two"],"posts":[]}"""
        server.ready["two"] = """{"id":"two","state":"done","photos":1,"replaces":"one","posts":[${post("a", place("a", "x", "scheduled", "2027-01-03T09:00:00.000Z"))}]}"""
        val desk = desk()
        desk.reload("one")
        assertEquals(listOf("4 posts, 2 need you"), desk.now.past.map { Words.outcome(it) })
        assertEquals("Your last photos: 2 need you", Words.lastPhotos(desk.now.copy(news = emptyList()).waiting))
        // not beside the card that says so
        assertEquals(0, desk.now.copy(news = listOf("one")).waiting)
    }

    @Test fun `an answer that landed is found with its question`() {
        server.ready["old"] = first
        lateinit var id: String
        trying {
            val desk = desk()
            desk.reload("old")
            id = desk.beginAgain(listOf(Media("m9", "https://example.test/9.jpg")), "A boiler", replaces = PhotoBatch.Place("old", "p2"), question = "What is it?")!!
            until { desk.now.setup != null }
            desk.press(id)
            until { desk.now.batch(id)?.landed == true }
        }
        val name = store.all("me").single().press!!.id
        server.ready[name] = """{"id":"$name","state":"done","photos":1,"replaces":"old","posts":[{"key":"p1","held":{"reason":"Here’s your post.","question":false}}]}"""
        trying {
            // the short list says nothing about it
            val desk = desk()
            assertEquals(listOf("old"), desk.now.news)
            assertEquals(listOf("$name p1"), desk.now.result("old")!!.needsYou.map { it.id })
        }
    }

    @Test fun `where a post didn't get to, and why`() {
        val off = "It is switched off."
        val one = post("a", place("a", "x", "scheduled", "2027-01-03T09:00:00.000Z"), place("b", "y", "failed", problem = "It is switched off"))
        val two = post("b", place("a", "x", "scheduled", "2027-01-04T09:00:00.000Z"), place("b", "y", "failed", problem = off, text = ""), place("c", "x", "failed", problem = "Too long."))
        val result = result("""{"id":"1","state":"done","posts":[$one,$two]}""")
        val names = names(*result.planned[1].post.channels.toTypedArray())
        assertEquals(listOf("on Instagram. $off"), names(*result.planned[0].post.channels.toTypedArray()).missed(result.planned[0].post))
        // two on one platform go by their own names
        assertEquals(listOf("on Instagram. $off", "on Page c. Too long."), names.missed(result.planned[1].post))
        assertEquals(mapOf("on Instagram. $off" to 2), names.told(result))
        assertEquals("2 posts aren’t scheduled on Instagram. $off", Words.missedBy(2, "on Instagram. $off"))
        // one without words can't be tried again
        assertEquals(listOf("b") to listOf("c"), result.planned[0].post.toRetry.map { it.id } to result.planned[1].post.toRetry.map { it.id })
        assertEquals("Try Page c again", Words.tryThere(names.of(result.planned[1].post.toRetry)))
        assertEquals("Read it in full" to "Read it in full", names.more(result.planned[0].post) to names.more(result.planned[1].post))
        val own = json.decodeFromString(PhotoPost.serializer(), post("a", place("a", "x", "scheduled", text = "One"), place("b", "y", "scheduled", text = "Two")))
        assertEquals("Read the words for Facebook and Instagram", names().more(own))
        assertEquals("Read the words for each", Words.readFor(listOf("Harbour Plumbing", "Harbour Plumbing Showroom")))
        val many = (1..4).map { PhotoPlace("$it", "Page $it", "x") }
        assertEquals("4 channels" to "Page 1 and Page 2", names(*many.toTypedArray()).run { listed(many) to listed(many.take(2)) })
        assertEquals("Facebook", names(many[0]).listed(many.take(1)))
    }

    @Test fun `the server's reasons are shown for one post too`() {
        server.ready["one"] = """{"id":"one","state":"done","photos":1,"posts":[{"key":"p1","held":{"reason":"R"}}]}"""
        for (status in listOf(400, 402, 403, 404, 409, 429, 503)) trying {
            val desk = desk()
            desk.reload("one")
            server.no = status to """{"message":"Why not $status."}"""
            desk.act("one", "posts/p1/leave")
            assertEquals("Why not $status.", desk.now.remarks["one"])
        }
        trying {
            val desk = desk()
            desk.reload("one")
            server.no = 404 to """{"message":"Not found"}"""
            desk.act("one", "undo")
            assertEquals(Words.BROKEN, desk.now.remarks["one"])
        }
    }

    @Test fun `an answer to something that isn't waiting leads back`() {
        for (status in listOf(404, 409)) trying {
            server.sent.clear()
            server.ready["old"] = first
            server.refusal = status to """{"message":"These posts changed a moment ago. Please check them and try again."}"""
            val desk = desk()
            val id = desk.beginAgain(listOf(Media("m9", "https://example.test/9.jpg")), "A boiler", replaces = PhotoBatch.Place("old", "p2"))!!
            desk.press(id)
            until { desk.now.led[id] == "old" && desk.now.answers["old"] != null }
            delay(30)
            assertNull(desk.now.batch(id))
            assertEquals(1, server.sent.size)
            assertEquals("These posts changed a moment ago. Please check them and try again.", desk.now.remarks["old"])
        }
    }

    @Test fun `answers count with their first batch`() = trying {
        val desk = desk()
        fun post(key: String, date: String) = """{"key":"$key","photos":[],"held":null,"channels":[{"id":"a","identifier":"x","postId":"1","date":"$date","state":"scheduled"}]}"""
        server.ready["one"] = """{"id":"one","state":"done","photos":3,"again":["two"],"first":"2027-01-03T09:00:00Z","posts":[${post("p1", "2027-01-03T09:00:00Z")},${post("p2", "2027-01-04T09:00:00Z")}]}"""
        server.ready["two"] = """{"id":"two","state":"done","photos":1,"again":[],"replaces":"one","first":"2027-01-02T09:00:00Z","posts":[${post("p1", "2027-01-02T09:00:00Z")}]}"""
        val soon = Instant.now().plusSeconds(5)
        server.batches = """[{"id":"two","replaces":"one","state":"done","finishedAt":"$soon","photos":1,"posts":1,"needsYou":0},{"id":"one","replaces":null,"state":"done","finishedAt":"2026-01-01T00:00:00Z","photos":3,"posts":2,"needsYou":1},{"id":"three","replaces":"long ago","state":"done","finishedAt":"2026-01-01T00:00:00Z","photos":1,"posts":1,"needsYou":0}]"""
        desk.refresh()
        val result = desk.now.result("one")!!
        assertEquals(listOf("one"), desk.now.news)
        assertEquals(3, result.planned.size)
        assertEquals(instant("2027-01-02T09:00:00Z"), result.firstAt)
        // one line for the two, and one of its own for the answer whose first batch isn't there any more
        assertEquals(listOf("one" to 3, "three" to 1), desk.now.past.map { it.id to it.posts })
        assertEquals(1, desk.now.past[0].needsYou)
        desk.look("one")
        assertTrue(desk.now.news.isEmpty() && store.wasLooked("two", owner))
        // undoing the first undoes both
        desk.act("one", "undo")
        assertNull(desk.now.answers["two"])
        assertEquals(BatchState.UNDONE, desk.now.result("one")?.state)
    }

    @Test fun `an undo that didn't reach all of it can be pressed again`() = trying {
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        val name = desk.now.batch(id)!!.press!!.id
        server.stuck = true
        desk.act(name, "undo")
        assertEquals("We couldn’t take everything off your calendar. Please try again.", desk.now.remarks[name])
        assertEquals(1, desk.now.result(name)?.still)
        assertEquals(listOf(name), desk.now.stuck.map { it.id })
        server.stuck = false
        desk.act(name, "undo")
        assertNull(desk.now.remarks[name])
        assertTrue(desk.now.result(name)?.still == 0 && desk.now.stuck.isEmpty())
        assertEquals(2, desk.now.result(name)?.first?.gone)
    }

    @Test fun `nothing is left out once one of them is scheduled`() = trying {
        fun batch(more: String = "") = """{"id":"one","state":"done","photos":3,"again":[],"posts":[{"key":"p1","held":{"reason":"R"}},{"key":"p2","held":{"reason":"R"}}$more]}"""
        server.ready["one"] = batch()
        val desk = desk()
        desk.reload("one")
        assertEquals(true, desk.now.result("one")?.canLeaveAll)
        // on the website, with the question open here
        server.ready["one"] = batch(""",{"key":"p3","channels":[{"id":"a","postId":"1","state":"scheduled","text":"W"}]}""")
        desk.act("one", "undo")
        assertEquals(BatchState.DONE to Words.CHANGED_MEANWHILE, desk.now.answers["one"]?.state to desk.now.remarks["one"])
        assertEquals(true, desk.now.result("one")?.canUndo)
        // seen, and asked in its own words
        desk.act("one", "undo")
        assertEquals(BatchState.UNDONE to null, desk.now.answers["one"]?.state to desk.now.remarks["one"])
    }

    @Test fun `a finished one is news until it is looked at`() {
        val row = """[{"id":"x1","state":"done","finishedAt":"${Instant.now().plusSeconds(5)}","photos":2,"posts":1,"needsYou":0}]"""
        server.ready["x1"] = """{"id":"x1","state":"done","photos":2,"posts":[]}"""
        trying {
            val desk = desk()
            assertTrue(desk.now.news.isEmpty())
            server.batches = row
            desk.refresh()
            assertEquals(listOf("x1"), desk.now.news)
            desk.look("x1")
            assertTrue(desk.now.news.isEmpty())
        }
        trying { assertTrue(desk().now.news.isEmpty()) }
    }

    @Test fun `without a connection the usual choices are still there`() {
        trying { desk() }
        server.setup = ""
        trying {
            val desk = desk()
            // a server that has never heard of it
            assertNull(desk.now.setup)
        }
        web.close()
        trying {
            val desk = desk()
            assertNotNull(desk.now.setup)
            assertTrue(desk.now.setupProblem is Problem.Offline)
        }
    }

    @Test fun `a full phone sends nothing it can't remember`() = trying {
        val desk = desk()
        val id = ready(desk)
        // a folder where the next copy would be written: nobody can write there, not even an administrator
        val blocked = File(folder, "$id/batch.json.next").apply { mkdirs() }
        desk.press(id)
        delay(30)
        assertTrue(desk.now.troubles[id] is Problem.Full && server.sent.isEmpty())
        // the words that were typed are still the ones that go
        desk.change(id) { it.copy(note = "Two days") }
        blocked.delete()
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertContains(server.sent.single().body, """"note":"Two days"""")
    }

    // What the reviewers found

    @Test fun `a phone that fills up meanwhile stops, and never goes round`() = trying {
        val desk = desk()
        val id = ready(desk)
        server.slow = true
        desk.press(id)
        until { store.all("me").single().press?.tried == true }
        val blocked = File(folder, "$id/batch.json.next").apply { mkdirs() }
        server.slow = false
        until { desk.now.troubles[id] is Problem.Full }
        delay(60)
        assertTrue(desk.now.batch(id)?.landed == false && server.sent.size == 1)
        blocked.delete()
        desk.tryAgain(id)
        until { desk.now.batch(id)?.landed == true }
        assertEquals(1 to 1, server.known.size to server.sent.size)
    }

    @Test fun `a photo that can't be written down is kept`() = trying {
        val desk = desk()
        var let = false
        val id = desk.begin(listOf(photo, { while (!let) delay(5); it.writeText("a photo") }))!!
        until { desk.now.batch(id)?.photos?.first()?.isReady == true }
        val blocked = File(folder, "$id/batch.json.next").apply { mkdirs() }
        let = true
        until { desk.now.troubles[id] is Problem.Full }
        assertEquals(2, desk.now.batch(id)!!.photos.size)
        blocked.delete()
        desk.tryAgain(id)
        until { desk.now.batch(id)?.sent == 2 }
    }

    @Test fun `a copy that a full phone cut short is taken again`() = trying {
        lateinit var blocked: File
        var isFirst = true
        val desk = PhotoDesk(store, this, { from, to ->
            if (from.length() == 0L) throw IOException()
            from.copyTo(to, overwrite = true)
            // no room for the rest: what was kept isn't whole either
            if (isFirst) { from.writeText(""); blocked.mkdirs() }
            isFirst = false
        }, now = { time }, pause = { delay(5) })
        desk.open(owner, api)
        val id = desk.begin(listOf({ blocked = File(it.parentFile, "batch.json.next"); it.writeText("a photo") }))!!
        until { desk.now.troubles[id] is Problem.Full }
        blocked.delete()
        desk.tryAgain(id)
        until { desk.now.batch(id)?.sent == 1 }
        assertNull(desk.now.leftOut[id])
    }

    @Test fun `a whole copy is used when the gallery won't lend the photo again`() = trying {
        lateinit var blocked: File
        var isFirst = true
        val desk = PhotoDesk(store, this, { from, to ->
            from.copyTo(to, overwrite = true)
            if (isFirst) blocked.mkdirs()
        }, now = { time }, pause = { delay(5) })
        desk.open(owner, api)
        val id = desk.begin(listOf({
            if (!isFirst) throw SecurityException("no longer allowed")
            blocked = File(it.parentFile, "batch.json.next")
            it.writeText("a photo")
        }))!!
        until { desk.now.troubles[id] is Problem.Full }
        isFirst = false
        blocked.delete()
        desk.tryAgain(id)
        until { desk.now.batch(id)?.sent == 1 }
        assertNull(desk.now.leftOut[id])
    }

    @Test fun `half a copy is never used`() = trying {
        var isFirst = true
        val desk = desk()
        val id = desk.begin(listOf({
            if (!isFirst) throw SecurityException("no longer allowed")
            it.writeText("half a ph")
            throw Problem.Full()
        }))!!
        until { desk.now.troubles[id] is Problem.Full }
        isFirst = false
        desk.tryAgain(id)
        until { desk.now.leftOut[id] == 1 }
        assertEquals(0, server.uploads)
    }

    @Test fun `photos chosen on a full phone are all there once it has room`() = trying {
        val desk = desk()
        // a file where the folder belongs: no folder can be made in it
        folder.deleteRecursively()
        folder.writeText("")
        val id = desk.begin(listOf(photo, photo))!!
        until { desk.now.troubles[id] is Problem.Full }
        folder.delete()
        folder.mkdirs()
        desk.tryAgain(id)
        until { desk.now.batch(id)?.sent == 2 }
        assertNull(desk.now.leftOut[id])
        assertEquals(1, store.all("me").size)
    }

    @Test fun `an answer for one business is never kept under another`() = trying {
        server.ready["one"] = """{"id":"one","organizationId":"shop","state":"done","photos":1,"posts":[]}"""
        server.ready["wrong"] = """{"id":"wrong","organizationId":"someone else's","state":"done","photos":1,"posts":[]}"""
        val desk = desk()
        desk.reload("wrong")
        assertTrue(desk.now.answers.isEmpty())
        server.slow = true
        val late = launch { desk.act("one", "posts/p1/leave") }
        val read = launch { desk.refresh() }
        delay(30)
        desk.open(Owner("me", Business("second", "Second")), api)
        server.slow = false
        late.join()
        read.join()
        assertTrue(desk.now.run { answers.isEmpty() && remarks.isEmpty() && news.isEmpty() && setup == null })
    }

    @Test fun `what isn't there any more isn't followed`() = trying {
        val desk = desk()
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertEquals(1, desk.now.writing.size)
        server.known.clear()
        until { desk.now.writing.isEmpty() }
        assertNull(desk.now.batch(id))
    }

    @Test fun `nothing is followed while the app is closed`() = trying {
        val desk = desk()
        val id = ready(desk)
        desk.isVisible = false
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        val looked = server.looked
        delay(60)
        assertEquals(looked to 1, server.looked to desk.now.writing.size)
        desk.isVisible = true
        until { server.looked > looked }
    }

    @Test fun `photos for a lost business are given back`() {
        lateinit var id: String
        trying {
            val desk = desk()
            id = ready(desk)
            server.tricks += List(50) { PhotoServer.Trick.NeverArrives }
            desk.press(id)
            delay(20)
        }
        server.tricks.clear()
        server.gone = setOf("shop")
        trying {
            session.business = "second"
            var told = 0
            val desk = PhotoDesk(store, this, { from, to -> from.copyTo(to) }, now = { time }, pause = { delay(5) })
            desk.refused = { told++ }
            desk.open(Owner("me", Business("second", "Second")), api)
            desk.refresh()
            until { desk.now.batch(id)?.let { it.press == null && it.sent == 2 } == true }
            assertEquals(Words.PHOTOS_NOT_YOURS, desk.now.batch(id)!!.refusal)
            assertEquals(1 to listOf(id), told to desk.now.unsent.map { it.id })
            assertTrue(server.sent.isEmpty())
            desk.press(id)
            until { desk.now.batch(id)?.landed == true }
            assertEquals("second", server.sent.single().business)
        }
    }

    @Test fun `a yes is never taken along to another business`() = trying {
        val desk = desk()
        server.gone = setOf("shop")
        val id = desk.begin(listOf(photo))!!
        until { desk.now.batch(id)?.isReady == true }
        desk.press(id)
        until { desk.now.batch(id)?.business == "" }
        // still under the one that was lost
        assertEquals(PhotoState.Missing.SETUP, desk.now.missing(desk.now.batch(id)!!))
        desk.press(id)
        assertNull(desk.now.batch(id)!!.press)
        // one that was written down with a yes before this was put right
        store.keep(PhotoBatch("me", "", "old", listOf(PhotoBatch.Photo(uploaded = Media("m9", "https://example.test/9.jpg"))), press = PhotoBatch.Press("p", time.toEpochMilli(), "Europe/London")))
        session.business = "second"
        desk.open(Owner("me", Business("second", "Second")), api)
        desk.refresh()
        until { desk.now.batch(id)?.sent == 1 }
        delay(50)
        assertEquals(setOf(id, "old"), desk.now.unsent.map { it.id }.toSet())
        assertTrue(server.sent.isEmpty() && desk.now.batches.all { it.press == null && it.business == "second" })
        desk.press(id)
        until { desk.now.batch(id)?.landed == true }
        assertEquals("second", server.sent.single().business)
    }

    @Test fun `after signing out nothing tries again by itself`() = trying {
        val desk = desk()
        val id = ready(desk)
        server.refusal = 401 to "{}"
        desk.press(id)
        assertTrue(desk.now.canGoOn)
        until { desk.now.troubles[id] is Problem.SignedOut }
        assertEquals(true to false, desk.now.isUnfinished to desk.now.canGoOn)
        server.refusal = null
        desk.carryOn()
        assertTrue(desk.now.canGoOn)
        until { desk.now.batch(id)?.landed == true }
        assertFalse(desk.now.canGoOn)
    }

    @Test fun `an answer that came too late while nobody looked is kept with the reason`() {
        lateinit var id: String
        trying {
            server.ready["old"] = first
            server.refusal = 409 to """{"message":"That one isn't waiting any more."}"""
            val desk = desk()
            desk.isVisible = false
            val told = mutableListOf<String>()
            desk.refused = { told += it.id }
            id = desk.beginAgain(listOf(Media("m9", "https://example.test/9.jpg")), "A boiler", replaces = PhotoBatch.Place("old", "p2"), question = "What is it?")!!
            desk.press(id)
            until { told.isNotEmpty() }
            assertEquals(listOf(id), told)
        }
        trying {
            val desk = desk()
            val kept = desk.now.batch(id)!!
            assertEquals(listOf("A boiler", "That one isn't waiting any more.", null), listOf(kept.note, kept.refusal, kept.press))
            assertEquals(listOf(id), desk.now.unsent.map { it.id })
            delay(30)
            assertEquals(1, server.sent.size)
            // now they are looking: back to the first batch
            desk.press(id)
            until { desk.now.led[id] == "old" }
            assertNull(desk.now.batch(id))
        }
    }

    @Test fun `a no to a yes is told`() = trying {
        server.refusal = 403 to """{"message":"No posts left."}"""
        val desk = desk()
        val told = mutableListOf<String>()
        desk.refused = { told += it.id }
        val id = ready(desk)
        desk.press(id)
        until { desk.now.batch(id)?.refusal != null }
        assertEquals(listOf(id), told)
    }

    @Test fun `photos that were never copied are said to be gone`() = trying {
        val some = PhotoBatch("me", "shop", photos = listOf(PhotoBatch.Photo(source = "in"), PhotoBatch.Photo(), PhotoBatch.Photo()))
        store.keep(some)
        store.file("in", some.id).writeText("a photo")
        val all = PhotoBatch("me", "shop", photos = listOf(PhotoBatch.Photo(), PhotoBatch.Photo()))
        store.keep(all)
        val desk = desk()
        assertEquals(2 to 1, desk.now.leftOut[some.id] to desk.now.batch(some.id)!!.photos.size)
        assertNull(desk.now.batch(all.id))
        assertEquals(Words.lost(2), desk.now.notice)
        desk.readNotice()
        assertNull(desk.now.notice)
    }

    @Test fun `whatever another app throws only leaves that photo out`() = trying {
        val desk = desk()
        val id = desk.begin(listOf(photo, { error("their mistake") }))!!
        until { desk.now.batch(id)?.sent == 1 }
        assertEquals(1, desk.now.leftOut[id])
    }

    @Test fun `a sheet that says why it is empty stays`() = trying {
        val desk = desk()
        val id = desk.begin(listOf({ error("their mistake") }))!!
        until { desk.now.leftOut[id] == 1 }
        desk.carryOn()
        assertEquals(0, desk.now.batch(id)?.photos?.size)
        // the next time the app is opened it is of no use
        assertNull(desk().now.batch(id))
    }

    @Test fun `what was planned is planned again while something waits`() {
        lateinit var id: String
        trying {
            val desk = desk()
            id = ready(desk)
            server.tricks += List(50) { PhotoServer.Trick.NeverArrives }
            desk.press(id)
            delay(20)
        }
        trying {
            var planned = 0
            val desk = PhotoDesk(store, this, { from, to -> from.copyTo(to) }, now = { time }, pause = { delay(5) })
            desk.pressed = { planned++ }
            desk.open(owner, api)
            desk.carryOn()
            assertEquals(1, planned)
            server.tricks.clear()
            until { desk.now.batch(id)?.landed == true }
            desk.carryOn()
            assertEquals(1, planned)
        }
    }

    @Test fun `an undone one with something left is found again`() = trying {
        server.batches = """[{"id":"u","state":"undone","photos":2},{"id":"v","state":"undone","photos":2}]"""
        server.ready["u"] = """{"id":"u","state":"undone","photos":2,"posts":[],"gone":0,"still":1}"""
        server.ready["v"] = """{"id":"v","state":"undone","photos":2,"posts":[],"gone":0,"still":0}"""
        val desk = desk()
        assertEquals(listOf("u") to 2, desk.now.stuck.map { it.id } to server.looked)
        desk.refresh()
        assertEquals(3, server.looked)
        assertEquals(Words.NOT_ALL_UNDONE to Words.UNDONE, Words.outcome(desk.now.past[0], 1) to Words.outcome(desk.now.past[1]))
    }

    @Test fun `only what is scheduled is called that`() {
        fun post(key: Int, state: String, id: String? = "1") = """{"key":"$key","photos":[],"channels":[{"id":"a","postId":${id?.let { "\"$it\"" }},"state":"$state","text":"W"}]}"""
        val posts = listOf(post(1, "scheduled"), post(2, "scheduled"), post(3, "sent"), post(4, "failed"), post(5, "draft"), post(6, "failed", null), post(7, "removed"))
        val result = PhotoResult(listOf(json.decodeFromString(PhotoAnswer.serializer(), """{"id":"1","state":"done","posts":[${posts.joinToString()}]}""")))
        assertEquals("2 posts are scheduled", Words.title(result))
        assertEquals("1 went out, 1 didn’t go out, 1 couldn’t be scheduled, 1 is back in drafts", Words.others(result))
        assertEquals(Words.title(result) to Words.others(result), Words.resultCard(result, null, Instant.now(), java.time.ZoneOffset.UTC))
    }

    @Test fun `every channel's words are there`() {
        val post = json.decodeFromString(PhotoPost.serializer(), """{"key":"k","held":{"reason":"R"},"channels":[{"id":"a","text":"Same"},{"id":"b","text":"Other"},{"id":"c","text":"Same"},{"id":"d"}]}""")
        assertEquals(listOf(listOf("a", "c") to "Same", listOf("b") to "Other"), post.wordings.map { (channels, words) -> channels.map { it.id } to words })
    }

    @Test fun `an undo whose answer was lost is no problem`() = trying {
        server.ready["one"] = """{"id":"one","state":"done","photos":1,"posts":[]}"""
        server.lostUndo = true
        val desk = desk()
        desk.reload("one")
        desk.act("one", "undo")
        assertEquals(BatchState.UNDONE, desk.now.answers["one"]?.state)
        assertTrue(desk.now.remarks.isEmpty())
    }

    @Test fun `an answer that can't be read keeps what was there`() = trying {
        server.ready["one"] = """{"id":"one","state":"done","photos":3,"again":[],"posts":[{"key":"p1"}]}"""
        val desk = desk()
        desk.reload("one")
        server.ready["one"] = """{"id":"one","state":"done","photos":3,"again":["two"],"posts":[]}"""
        server.ready["two"] = "nothing we can read"
        desk.reload("one")
        assertEquals(1, desk.now.answers["one"]?.posts?.size)
    }
}
