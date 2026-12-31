package com.kanosena.app.core

import java.time.Instant
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import mockwebserver3.MockResponse
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import mockwebserver3.MockWebServer
import mockwebserver3.SocketEffect

class ApiTest {
    private val server = MockWebServer()
    private val session = object : Session {
        override var token: String? = "secret"
        override var business: String? = "shop"
    }
    private lateinit var api: Api

    @BeforeTest fun start() {
        server.start()
        api = Api("http://localhost:${server.port}/api", session, "1.0.0")
    }
    @AfterTest fun stop() = server.close()

    private fun next(status: Int, body: String = "", vararg headers: Pair<String, String>) =
        server.enqueue(MockResponse.Builder().code(status).body(body).apply { headers.forEach { addHeader(it.first, it.second) } }.build())

    @Test fun `signs in with the cookie and keeps none`() = runBlocking {
        session.token = null
        next(200, """{"login":true}""", "Set-Cookie" to "auth=abc.def; Path=/; HttpOnly")
        assertEquals("abc.def", (api.signIn(" a@b.test ", "pw") as SignedIn.Session).token)
        val request = server.takeRequest()
        assertEquals("/api/auth/login", request.target)
        assertEquals("""{"provider":"LOCAL","email":"a@b.test","password":"pw"}""", request.body?.utf8())
        next(400, "Invalid user name or password")
        assertEquals("That email and password don’t match. Check them and try again.", assertFailsWith<Problem.Told> { api.signIn("a", "b") }.message)
        next(400, "User is not activated")
        assertEquals("User is not activated", assertFailsWith<Problem.Told> { api.signIn("a", "b") }.message)
        assertNull(server.takeRequest().headers["Cookie"])
        next(400, """{"message":["email must be an email"]}""")
        assertFailsWith<Problem.Broken> { api.signIn("a", "b") }
        next(429, "ThrottlerException")
        assertEquals(Words.TOO_MANY_TRIES, assertFailsWith<Problem.Told> { api.signIn("a", "b") }.message)
        next(200, "<html>")
        assertFailsWith<Problem.Broken> { api.signIn("a", "b") }
        Unit
    }

    @Test fun `nothing is sent until the server has said who this is`() = runBlocking {
        val under = api.under("shop")
        val answer = CompletableDeferred<Problem?>()
        api.held.until(answer)
        next(200, """{"total":2}""")
        // looking is fine
        assertEquals(2, under.unread())
        server.takeRequest()
        val saving = async { runCatching { under.save(JsonObject(emptyMap())) } }
        delay(200)
        assertEquals(1, server.requestCount)
        next(200, "[]")
        answer.complete(null)
        assertTrue(saving.await().isSuccess)
        assertEquals("/api/posts", server.takeRequest().target)
        // it is someone else's now: what waited is never sent
        val no = CompletableDeferred<Problem?>(Problem.NotYours())
        api.held.until(no)
        // that question is over, and this one isn't
        api.held.free(answer)
        assertFailsWith<Problem.NotYours> { under.save(JsonObject(emptyMap())) }
        assertEquals(2, server.requestCount)
        api.held.free(no)
        next(200, "[]")
        under.save(JsonObject(emptyMap()))
        assertEquals(3, server.requestCount)
        server.takeRequest()
        // there was no answer: the next thing that is sent asks first
        api.held.until(CompletableDeferred(Problem.Offline()))
        next(200, """[{"id":"other","name":"Other"}]""")
        assertFailsWith<Problem.NotYours> { under.save(JsonObject(emptyMap())) }
        assertEquals("/api/user/organizations", server.takeRequest().target)
        next(200, """[{"id":"shop","name":"Shop"}]""")
        repeat(2) { next(200, "[]") }
        // and only once
        repeat(2) { under.save(JsonObject(emptyMap())) }
        assertEquals(listOf("/api/user/organizations", "/api/posts", "/api/posts"), List(3) { server.takeRequest().target })
    }

    @Test fun `a right password can ask for a code`() = runBlocking {
        next(403, """{"twoStep":true,"ticket":"t1","offAt":"2026-12-30T09:00:00.000Z","message":"Enter your code"}""")
        val ticket = (api.signIn("a@b.test", "pw") as SignedIn.Code).ticket
        assertEquals("t1" to java.time.Instant.parse("2026-12-30T09:00:00Z"), ticket.value to ticket.offAt)
        // it can't end up in a log by accident
        assertEquals("Ticket", "$ticket")
        next(403, """{"twoStep":true,"ticket":"t2","offAt":null}""")
        assertNull((api.signIn("a", "b") as SignedIn.Code).ticket.offAt)
        // anything less is an answer like any other
        for (body in listOf("""{"twoStep":true,"ticket":""}""", """{"twoStep":true}""", """{"twoStep":false,"ticket":"t"}""", """{"ticket":"t"}""", """{"twoStep":"true","ticket":7}""", "Forbidden", "")) {
            next(403, body)
            assertFailsWith<Problem.Broken>(body) { api.signIn("a", "b") }
        }
        next(401, """{"twoStep":true,"ticket":"t"}""")
        assertFailsWith<Problem.Broken> { api.signIn("a", "b") }
        Unit
    }

    @Test fun `a code gives the session`() = runBlocking {
        val ticket = Ticket("t1", null)
        next(200, """{"login":true}""", "Set-Cookie" to "auth=abc.def; Path=/; HttpOnly")
        assertEquals("abc.def", api.signIn(ticket, " 123 456 "))
        val request = server.takeRequest()
        assertEquals("/api/ours/two-step/sign-in" to """{"ticket":"t1","code":"123 456"}""", request.target to request.body?.utf8())
        next(400, """{"message":"That code isn’t right."}""")
        assertEquals("That code isn’t right.", assertFailsWith<Problem.Told> { api.signIn(ticket, "1") }.message)
        next(410, """{"message":"That took too long. Please sign in again."}""")
        assertEquals("That took too long. Please sign in again.", assertFailsWith<Problem.Over> { api.signIn(ticket, "1") }.message)
        next(410)
        assertEquals(Words.START_AGAIN, assertFailsWith<Problem.Over> { api.signIn(ticket, "1") }.message)
        next(429, """{"message":"Too many codes. Use a recovery code, or try again later."}""")
        assertEquals("Too many codes. Use a recovery code, or try again later.", assertFailsWith<Problem.Told> { api.signIn(ticket, "1") }.message)
        next(429, "ThrottlerException")
        assertEquals(Words.TOO_MANY_TRIES, assertFailsWith<Problem.Told> { api.signIn(ticket, "1") }.message)
        next(503, """{"message":"We can’t check codes from your app at the moment."}""")
        assertEquals("We can’t check codes from your app at the moment.", assertFailsWith<Problem.Told> { api.signIn(ticket, "1") }.message)
        next(500, """{"message":"Internal server error"}""")
        assertFailsWith<Problem.Broken> { api.signIn(ticket, "1") }
        // signed in, but without a session
        next(200, """{"login":true}""")
        assertFailsWith<Problem.Broken> { api.signIn(ticket, "1") }
        server.close()
        assertFailsWith<Problem.Offline> { api.signIn(ticket, "1") }
        Unit
    }

    @Test fun `asks how the posts did only when that is on`() = runBlocking {
        next(404, """{"message":"Cannot GET /ours/post-results/status"}""")
        assertFalse(api.resultsStatus().on)
        next(200, """{"on":true}""")
        assertTrue(api.resultsStatus().on)
        next(500)
        assertFailsWith<Problem.Broken> { api.resultsStatus() }
        repeat(3) { server.takeRequest() }
        next(200, fixtureText("post-results"))
        assertEquals(7, api.postResults(ResultsChoice(), 0, 20).posts.value)
        assertEquals("/api/ours/post-results?days=30&sort=best&limit=20&offset=0", server.takeRequest().target)
        next(200, """{"list":[],"posts":{"value":0,"before":null,"counted":0},"totals":null,"more":0,"new":1}""")
        assertNull(api.postResults(ResultsChoice(7, ResultsSort.NEWEST, "c1"), 20, 20).totals)
        assertEquals("/api/ours/post-results?days=7&sort=newest&limit=20&offset=20&channel=c1", server.takeRequest().target)
        Unit
    }

    @Test fun `each problem is told apart`() = runBlocking {
        next(401)
        assertFailsWith<Problem.SignedOut> { api.user() }
        assertEquals("secret" to "shop", server.takeRequest().let { it.headers["auth"] to it.headers["showorg"] })
        next(403, "", "reload" to "true")
        assertFailsWith<Problem.NotYours> { api.user() }
        next(402, """{"message":"You've used your posts"}""")
        assertEquals("You've used your posts", assertFailsWith<Problem.Told> { api.user() }.message)
        next(500, """{"message":"Internal server error"}""")
        assertFailsWith<Problem.Broken> { api.user() }
        next(200, "<html>a proxy's page</html>")
        assertFailsWith<Problem.Broken> { api.user() }
        // never follows another address with the token
        next(302, "", "Location" to "https://example.com/")
        assertFailsWith<Problem.Broken> { api.user() }
        server.close()
        assertFailsWith<Problem.Offline> { api.user() }
        Unit
    }

    @Test fun `looks again when the kept connection was closed, but never saves twice`() = runBlocking {
        server.enqueue(MockResponse.Builder().body("[]").onResponseEnd(SocketEffect.ShutdownConnection).build())
        api.businesses()
        Thread.sleep(200)
        server.enqueue(MockResponse.Builder().body("[]").onResponseEnd(SocketEffect.ShutdownConnection).build())
        assertEquals(emptyList(), api.businesses())
        Thread.sleep(200)
        next(200, "[]")
        assertTrue(api.save(JsonObject(emptyMap())).ok)
        // the answer is lost after the post arrived
        server.enqueue(MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build())
        next(200, "[]")
        assertFailsWith<Problem.Offline> { api.save(JsonObject(emptyMap())) }
        assertEquals(4, server.requestCount)
    }

    @Test fun `a post that was changed meanwhile isn't called deleted`() = runBlocking {
        next(200, """{"id":"p1"}""")
        api.delete(seen)
        next(200, """{"error":true}""")
        assertFailsWith<Problem.Changed> { api.delete(seen) }
        Unit
    }

    private val seen = PostRow("p1", content = "Eggs are in", date = "2026-12-28T12:30:00.000Z", state = PostState.QUEUE, group = "g1", channel = RowChannel("c"))

    /** The whole post, as the server gives it. */
    private val group = """{"group":"g1","integration":"c","settings":{"__type":"x","post_type":"post"},"posts":[""" +
        """{"id":"p1","state":"QUEUE","publishDate":"${seen.date}","content":"<p>Eggs are in</p>","delay":0,"updatedAt":"2026-12-27T10:00:00.000Z","intervalInDays":null,""" +
        """"image":[{"id":"m1","path":"/eggs.jpg","url":"https://x/eggs.jpg","type":"image"}],"tags":[{"tag":{"name":"Eggs"}}]},""" +
        """{"id":"p2","state":"QUEUE","publishDate":"${seen.date}","content":"<p>Come and see</p>","delay":5,"image":[]}]}"""
    private val opened = seen.copy(whole = json.decodeFromString(PostGroup.serializer(), group).loaded())
    private val line = """{"p":[{"i":"p1","d":"${seen.date}","s":"QUEUE","g":"new","c":"<p>Eggs are in</p>","n":{"i":"c"}}]}"""

    @Test fun `a post is moved or deleted right after their own save of it`() = runBlocking {
        val now = group.replace("g1", "new").replace("2026-12-27T10", "2026-12-27T11")
        next(409, """{"calendarStale":true,"message":"x"}""")
        next(200, line)
        next(200, now)
        next(200, "{}")
        api.move(opened, Instant.parse("2026-12-29T09:00:00Z"))
        repeat(2) { server.takeRequest() }
        assertEquals("/api/posts/group/new", server.takeRequest().target)
        assertTrue(""""group":"new"""" in server.takeRequest().body!!.utf8())
        next(200, """{"error":true}""")
        next(200, line)
        next(200, now)
        next(200, """{"id":"p1"}""")
        api.delete(opened)
        repeat(3) { server.takeRequest() }
        assertEquals("DELETE /api/posts/new", server.takeRequest().let { "${it.method} ${it.target}" })
    }

    @Test fun `a post that someone else changed is looked at first`() = runBlocking {
        val changes = mapOf(
            "photo" to group.replace("eggs.jpg", "hens.jpg"), "second photo" to group.replace(""""type":"image"}""", """"type":"image"},{"id":"m2","path":"/hens.jpg"}"""),
            "words" to group.replace("Eggs are in", "No eggs"), "reply" to group.replace("Come and see", "Closed"), "delay" to group.replace(""""delay":5""", """"delay":9"""),
            "repeat" to group.replace(""""intervalInDays":null""", """"intervalInDays":7"""), "channel" to group.replace(""""integration":"c"""", """"integration":"d""""),
            "setting" to group.replace(""""post_type":"post"""", """"post_type":"story""""), "tag" to group.replace(""""name":"Eggs"""", """"name":"Hens""""),
            "date" to group.replace("12:30", "12:45"), "state" to group.replace("QUEUE", "DRAFT"), "nothing left" to """{"group":"new"}""",
        )
        suspend fun refused(what: String, post: PostRow, vararg answers: Pair<Int, String>) {
            for (move in listOf(true, false)) {
                if (move) next(409, """{"calendarStale":true,"message":"x"}""") else next(200, """{"error":true}""")
                answers.forEach { next(it.first, it.second) }
                assertFailsWith<Problem.Changed>(what) { if (move) api.move(post, Instant.parse("2026-12-29T09:00:00Z")) else api.delete(post) }
                assertEquals(1, List(1 + answers.size) { server.takeRequest() }.count { it.method != "GET" }, what)
            }
        }
        for ((what, now) in changes) {
            assertTrue(now != group, what)
            refused(what, opened, 200 to line, 200 to now.replace("g1", "new"))
        }
        refused("not on that day any more", opened, 200 to """{"p":[]}""")
        refused("no answer about it", opened, 200 to line, 500 to "")
        // a line of a list has only the first words
        refused("never opened", seen)
    }

    @Test fun `a post that was saved since the list was loaded is found again`() = runBlocking {
        val old = PostRow("p1", date = "2026-12-28T12:30:00.000Z", state = PostState.QUEUE, group = "old", channel = RowChannel("c"))
        next(404, """{"message":"Post not found"}""")
        next(200, """{"p":[{"i":"p2","d":"${old.date}","s":"QUEUE","g":"other","n":{"i":"c"}},{"i":"p1","d":"${old.date}","s":"QUEUE","g":"new","n":{"i":"c"}}]}""")
        next(200, """{"group":"new"}""")
        assertEquals("new", api.post("old", old).group)
        repeat(3) { server.takeRequest() }
        // deleted, or never on a list
        next(404, """{"message":"Post not found"}""")
        next(200, """{"p":[]}""")
        assertTrue(assertFailsWith<Problem.Broken> { api.post("old", old) }.isGone)
        next(404, """{"message":"Post not found"}""")
        assertFailsWith<Problem.Broken> { api.post("old", null) }
        Unit
    }

    @Test fun `moves a post with the card it saw`() = runBlocking {
        next(200, "{}")
        val post = PostRow("p1", date = "2026-12-28T12:30:00.000Z", state = PostState.QUEUE, group = "g1", channel = RowChannel("c"))
        api.move(post, Instant.parse("2026-12-29T09:00:00Z"))
        val request = server.takeRequest()
        assertEquals("PUT /api/posts/p1/date", "${request.method} ${request.target}")
        assertEquals(
            """{"date":"2026-12-29T09:00:00","action":"schedule","calendarCard":{"group":"g1","publishDate":"2026-12-28T12:30:00.000Z","state":"QUEUE"}}""",
            request.body?.utf8(),
        )
        next(409, """{"calendarStale":true,"message":"x"}""")
        assertFailsWith<Problem.Changed> { api.move(post, Instant.now()) }
        next(403, """{"calendarRefused":true,"message":"Open the post and send it again, so the owner can say yes."}""")
        assertEquals("Open the post and send it again, so the owner can say yes.", assertFailsWith<Problem.Told> { api.move(post, Instant.now()) }.message)
        Unit
    }

    @Test fun `uploads once and says how far it is`() = runBlocking {
        next(201, """{"id":"m1","path":"https://x/y.jpg","thumbnail":null,"organizationId":"o"}""")
        val bytes = ByteArray(200_000) { 1 }
        val seen = mutableListOf<Float>()
        val media = api.upload("photo.jpg", "image/jpeg", bytes.size.toLong(), seen::add) { bytes.inputStream() }
        assertEquals("""{"id":"m1","path":"https://x/y.jpg"}""", media.toString())
        assertEquals(1f, seen.last())
        assertTrue(seen.zipWithNext().all { (a, b) -> a <= b })
        assertTrue(server.takeRequest().body!!.size > 200_000)
    }

    @Test fun `only talks over https`() {
        assertFailsWith<IllegalArgumentException> { Api("http://app.kanosena.com/api", session, "1") }
        Api("https://app.kanosena.com/api", session, "1")
    }

    @Test fun `a post that was saved already can wait for the owner`() = runBlocking {
        next(200, """{"organizationId":"shop","on":true,"owner":false,"waits":true,"included":false,"people":[],"marks":[{"postId":"1","status":"WAITING","batch":"b","mine":true},{"postId":"2","status":"CHANGES","batch":"c","mine":true}]}""")
        val signOff = api.signOff()
        assertEquals("/api/ours/sign-off", server.takeRequest().target)
        assertTrue(signOff.holds(null) && signOff.holds("1"))
        assertFalse(signOff.holds("2") || signOff.holds("3"))
        // someone else's, one nobody waits for, or switched off
        assertFalse(signOff.copy(marks = signOff.marks.map { it.copy(mine = false) }).holds(null))
        assertFalse(signOff.copy(waits = false).holds(null))
        assertFalse(signOff.copy(on = false).holds("1"))
        next(404, "")
        assertFalse(api.signOff().on)
    }
}
