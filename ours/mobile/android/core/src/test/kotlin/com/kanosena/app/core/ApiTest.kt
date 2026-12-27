package com.kanosena.app.core

import java.time.Instant
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import mockwebserver3.MockResponse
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
        assertEquals("abc.def", api.signIn(" a@b.test ", "pw"))
        val request = server.takeRequest()
        assertEquals("/api/auth/login", request.target)
        assertEquals("""{"provider":"LOCAL","email":"a@b.test","password":"pw"}""", request.body?.utf8())
        next(400, "Invalid user name or password")
        assertEquals("Invalid user name or password", assertFailsWith<Problem.Told> { api.signIn("a", "b") }.message)
        assertNull(server.takeRequest().headers["Cookie"])
        next(400, """{"message":["email must be an email"]}""")
        assertFailsWith<Problem.Broken> { api.signIn("a", "b") }
        next(429, "ThrottlerException")
        assertEquals(Words.TOO_MANY_TRIES, assertFailsWith<Problem.Told> { api.signIn("a", "b") }.message)
        next(200, "<html>")
        assertFailsWith<Problem.Broken> { api.signIn("a", "b") }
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
        api.delete("g1")
        next(200, """{"error":true}""")
        assertFailsWith<Problem.Changed> { api.delete("g1") }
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
}
