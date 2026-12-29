package com.kanosena.app.core

import java.io.IOException
import java.io.InputStream
import java.time.Instant
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import okhttp3.Call
import okhttp3.Callback
import okhttp3.ConnectionPool
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okio.BufferedSink
import okio.source

/** Who is signed in, and for which business. The app keeps it in the Keystore. */
interface Session {
    val token: String?
    val business: String?
}

/** Why a call didn't give an answer. */
sealed class Problem(message: String? = null) : IOException(message) {
    /** The server couldn't be reached, or it didn't answer in time. */
    class Offline : Problem()
    class SignedOut : Problem()

    /** This person can't open that business any more. */
    class NotYours : Problem()

    /** The calendar changed since it was loaded. */
    class Changed : Problem()

    /** Too much was asked in a short time. */
    class TooMany : Problem()

    /** Signing in has to start again, with the server's own words for why. */
    class Over(message: String) : Problem(message)

    /** There is no room on this phone. */
    class Full : Problem()

    /** The server's own words for the owner. */
    class Told(message: String) : Problem(message)

    /** Anything else. The status is for us, never for the screen. */
    class Broken(val status: Int) : Problem()

    /** What was asked for isn't there, or not any more. */
    val isGone get() = this is Broken && status == 404
}

/** What a right password gives: the session, or first a question for a code. */
sealed interface SignedIn {
    class Session(val token: String) : SignedIn
    class Code(val ticket: Ticket) : SignedIn
}

/** Becomes the session together with a code. It is a secret: kept in memory only, and it doesn't say what it is. */
class Ticket(val value: String, val offAt: Instant?) {
    override fun toString() = "Ticket"
}

class Answer(val status: Int, val body: JsonElement?, val signedOut: Boolean = status == 401, val notYours: Boolean = false) {
    val ok get() = status in 200..299
    val fields get() = body as? JsonObject
    fun says(key: String) = (fields?.get(key) as? JsonPrimitive)?.booleanOrNull == true

    /** A list of reasons (from the server's checks) is for developers, so only a sentence counts. */
    val message: String? get() = fields?.text("message")?.takeIf(String::isNotBlank)?.let(Words::shown)

    /** Why the server said no to something about photos. When they are switched off it has no words for the owner. */
    val told: String? get() = message.takeIf { status in setOf(400, 402, 403, 404, 409, 429, 503) && !(status == 404 && it == "Not found") }
}

/** While the server is still asked who this is, nothing is sent. Looking is fine. */
class Held {
    @Volatile private var answer: Deferred<Problem?>? = null

    /** What is sent waits for this: null lets it go. When there was no answer, whatever is sent next asks again first. */
    fun until(answer: Deferred<Problem?>) {
        this.answer = answer
    }

    /** The question is over. Another one may have been asked since. */
    fun free(answer: Deferred<Problem?>) {
        if (this.answer === answer) this.answer = null
    }

    internal suspend fun pass(ask: suspend () -> Unit) {
        val asked = answer ?: return
        val no = asked.await() ?: return
        if (no is Problem.SignedOut || no is Problem.NotYours) throw no
        ask()
        free(asked)
    }
}

class Api(
    private val address: String, private val session: Session, private val version: String, client: OkHttpClient = OkHttpClient(),
    val held: Held = Held(),
) {
    private val base: HttpUrl = address.toHttpUrl().also {
        require(it.isHttps || it.host in LOCAL) { "The server's address must start with https" }
    }
    private val agent = "Kanosena Android/$version"
    private val client = client.newBuilder()
        // the token is kept by us, and sent only to our own server
        .cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false)
        // a post is sent once for each press, never again behind the owner's back
        .retryOnConnectionFailure(false)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        // and never on a connection that was kept: the server may have closed it, and
        // then nobody could say whether the post arrived
        .connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS))
        .build()

    /** Looking twice is harmless, so these keep a connection, and try again when it was closed. */
    private val looking = this.client.newBuilder().connectionPool(client.connectionPool).retryOnConnectionFailure(true).build()

    val isSignedIn get() = session.token != null

    /** The same person, for one business whatever else is opened. */
    fun under(business: String) = Api(address, object : Session {
        override val token get() = session.token
        override val business = business
    }, version, looking, held)

    // Signing in

    suspend fun signIn(email: String, password: String): SignedIn {
        val request = request("auth/login").post(
            buildJsonObject {
                put("provider", "LOCAL")
                put("email", email.trim())
                put("password", password)
            }.toString().toRequestBody(JSON)
        ).build()
        return client.newCall(request).await { response ->
            val text = response.body.string()
            when {
                response.isSuccessful -> SignedIn.Session(session(response))
                response.code == 403 -> SignedIn.Code(ticket(text) ?: throw Problem.Broken(403))
                response.code == 429 -> throw Problem.Told(Words.TOO_MANY_TRIES)
                // its own words for this are for a developer
                response.code == 400 && text.trim() == "Invalid user name or password" -> throw Problem.Told(Words.WRONG_PASSWORD)
                // a plain sentence, not a page or a list of checks
                response.code == 400 && text.length in 1..200 && text[0] !in "{[<" -> throw Problem.Told(Words.shown(text))
                else -> throw Problem.Broken(response.code)
            }
        }
    }

    /** The second step. The code is the six digits, or a recovery code. */
    suspend fun signIn(ticket: Ticket, code: String): String {
        val body = buildJsonObject {
            put("ticket", ticket.value)
            put("code", code.trim())
        }
        return client.newCall(request("ours/two-step/sign-in").post(body.toString().toRequestBody(JSON)).build()).await { response ->
            if (response.isSuccessful) return@await session(response)
            val message = answer(response).message
            throw when (response.code) {
                400, 503 -> message?.let(Problem::Told)
                410 -> Problem.Over(message ?: Words.START_AGAIN)
                429 -> Problem.Told(message ?: Words.TOO_MANY_TRIES)
                else -> null
            } ?: Problem.Broken(response.code)
        }
    }

    private fun session(response: Response) = response.headers("Set-Cookie")
        .firstOrNull { it.startsWith("auth=") }
        ?.substringAfter('=')?.substringBefore(';')?.takeIf(String::isNotEmpty)
        ?: throw Problem.Broken(response.code)

    /** Only when the server really asks for a code. */
    private fun ticket(text: String): Ticket? {
        val fields = parse(text) as? JsonObject ?: return null
        val value = fields.text("ticket")?.takeIf(String::isNotEmpty) ?: return null
        if (fields["twoStep"] != JsonPrimitive(true)) return null
        return Ticket(value, fields.text("offAt")?.let { runCatching { Instant.parse(it) }.getOrNull() })
    }

    suspend fun user(): User = get("user/self", User.serializer())
    suspend fun businesses(): List<Business> = get("user/organizations", ListSerializer(Business.serializer()))
    suspend fun phone(): PhoneInfo = get("ours/phone", PhoneInfo.serializer())

    suspend fun saveNotifications(token: String, sent: Boolean, failed: Boolean, other: Boolean) {
        done(send("POST", "ours/phone/notifications", buildJsonObject {
            put("token", token)
            put("platform", "ANDROID")
            put("onSuccess", sent)
            put("onFail", failed)
            put("onInfo", other)
        }))
    }

    suspend fun stopNotifications(token: String) {
        done(send("POST", "ours/phone/notifications/stop", buildJsonObject { put("token", token) }))
    }

    // Looking

    suspend fun channels(): List<Channel> = get("integrations/list", Channels.serializer()).integrations
    suspend fun calendar(from: Instant, to: Instant): List<PostRow> =
        get("posts", Calendar.serializer(), "startDate" to from.toString(), "endDate" to to.toString()).posts
    suspend fun posts(state: String, page: Int): PostPage =
        get("posts/list", PostPage.serializer(), "page" to "$page", "limit" to "20", "state" to state)
    suspend fun post(group: String): PostGroup = get("posts/group/$group", PostGroup.serializer())

    /** Every save gives a post a new group, and the list it was opened from may still have the old one. */
    suspend fun post(group: String, seen: PostRow?): PostGroup = try {
        post(group)
    } catch (it: Problem.Broken) {
        val now = seen?.takeIf { _ -> it.isGone }?.let { calendar(it.at.minusSeconds(3600), it.at.plusSeconds(3600)) }?.firstOrNull { it.id == seen.id }?.group
        if (now == null || now == group) throw it
        post(now)
    }
    suspend fun waiting(): Waiting = get("ours/connector", Waiting.serializer())
    suspend fun captions(): Captions = get("ours/captions", Captions.serializer())
    suspend fun performance(): Performance = get("ours/performance", Performance.serializer())
    suspend fun results(channel: String, days: Int): List<Metric> =
        get("analytics/$channel", ListSerializer(Metric.serializer()), "date" to "$days")

    /** Off as well when the server doesn't know it yet. */
    suspend fun resultsStatus(): ResultsStatus {
        val answer = looking.newCall(request("ours/post-results/status").get().build()).await(::answer)
        return if (answer.status == 404) ResultsStatus() else read(done(answer), ResultsStatus.serializer())
    }
    suspend fun postResults(choice: ResultsChoice, offset: Int, limit: Int): PostResults = get(
        "ours/post-results", PostResults.serializer(), "days" to "${choice.days}", "sort" to choice.sort.name.lowercase(),
        "limit" to "$limit", "offset" to "$offset", *listOfNotNull(choice.channel?.let { "channel" to it }).toTypedArray(),
    )
    suspend fun unread(): Int = get("notifications", Unread.serializer()).total
    suspend fun notices(): Notices = get("notifications/list", Notices.serializer())
    suspend fun plan(): PlanInfo = get("ours/plan", PlanInfo.serializer())
    suspend fun library(page: Int): MediaPage = get("media", MediaPage.serializer(), "page" to "$page")
    suspend fun freeTime(channel: String? = null): Instant =
        get(if (channel == null) "posts/find-slot" else "posts/find-slot/$channel", FreeTime.serializer()).at

    /** A channel's own list, such as its boards. */
    suspend fun choices(channel: String, list: String): List<Choice> {
        val answer = done(send("POST", "integrations/function", buildJsonObject {
            put("id", channel)
            put("name", list)
        }))
        return (answer.body as? JsonArray).orEmpty().mapNotNull { row ->
            val item = row as? JsonObject ?: return@mapNotNull null
            Choice(item.text("id") ?: return@mapNotNull null, item.text("name") ?: "")
        }
    }

    // Photos into posts

    suspend fun photoSetup(): PhotoSetup = get("ours/photo-posts", PhotoSetup.serializer())

    /** Null when the server has no such batch. */
    suspend fun photoPosts(id: String): PhotoAnswer? {
        val answer = looking.newCall(request("ours/photo-posts/$id").get().build()).await(::answer)
        return if (answer.status == 404) null else photoAnswer(answer)
    }

    /** The bare answer: PhotoDesk decides what it means. */
    suspend fun makePosts(body: JsonObject): Answer = send("POST", "ours/photo-posts", body)

    /** "undo", or "posts/p1/schedule" or "posts/p1/leave". */
    suspend fun decide(id: String, what: String): Answer = send("POST", "ours/photo-posts/$id/$what", JsonObject(emptyMap()))
    fun photoAnswer(answer: Answer): PhotoAnswer = read(done(answer), PhotoAnswer.serializer())

    /** Whose posts wait for the owner's yes. Off as well when the server doesn't know it yet. */
    suspend fun signOff(): SignOff {
        val answer = looking.newCall(request("ours/sign-off").get().build()).await(::answer)
        return if (answer.status == 404) SignOff() else read(done(answer), SignOff.serializer())
    }

    // Changing

    suspend fun check(body: JsonObject): List<PostCheck> {
        val answer = done(send("POST", "posts/valid", JsonObject(body.filterKeys { it == "posts" })))
        return read(answer, ListSerializer(PostCheck.serializer()))
    }

    /** The bare answer: Saver decides what it means. */
    suspend fun save(body: JsonObject): Answer = send("POST", "posts", body)

    /**
     * The owner's own last save gave the post a new group, and what they look at may still have the one before.
     * When anything in it is different now, or that can't be told, they look at it first.
     */
    private suspend fun current(post: PostRow, work: suspend (PostRow) -> Unit) = try {
        work(post)
    } catch (it: Problem.Changed) {
        work(post.copy(group = newGroup(post) ?: throw it))
    }

    private suspend fun newGroup(post: PostRow): String? = try {
        val whole = post.whole
        val group = if (whole == null) null else calendar(post.at.minusSeconds(3600), post.at.plusSeconds(3600)).firstOrNull { it.id == post.id && it.group != post.group }?.group
        group?.takeIf { post(it).takeIf { now -> now.posts.isNotEmpty() }?.loaded()?.reads(whole!!) == true }
    } catch (_: Problem) {
        null
    }

    suspend fun move(seen: PostRow, to: Instant) = current(seen) { post ->
        done(send("PUT", "posts/${post.id}/date", buildJsonObject {
            put("date", wireTime(to))
            // a draft that is moved stays a draft
            put("action", if (post.state == PostState.DRAFT) "update" else "schedule")
            put("calendarCard", buildJsonObject {
                put("group", post.group)
                put("publishDate", post.date)
                put("state", post.state.name)
            })
        }))
    }

    suspend fun delete(seen: PostRow) = current(seen) { post ->
        // a group that is no longer there is a success that says so: the post itself may have a new one
        if (done(send("DELETE", "posts/${post.group}", null)).says("error")) throw Problem.Changed()
    }

    /** Sends one photo or video. The answer goes into the post as it came. */
    suspend fun upload(name: String, type: String, size: Long, progress: (Float) -> Unit, open: () -> InputStream): JsonObject {
        confirmed()
        val file = object : RequestBody() {
            override fun contentType() = type.toMediaType()
            override fun contentLength() = size
            override fun isOneShot() = true
            override fun writeTo(sink: BufferedSink) {
                open().source().use { source ->
                    var sent = 0L
                    while (true) {
                        val read = source.read(sink.buffer, 64 * 1024L)
                        if (read < 0) break
                        sink.emitCompleteSegments()
                        sent += read
                        progress(if (size > 0) (sent.toFloat() / size).coerceAtMost(1f) else 0f)
                    }
                }
            }
        }
        val form = MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("file", name, file).build()
        val answer = done(client.newCall(request("media/upload-simple").post(form).build()).await(::answer))
        val fields = answer.fields
        if (fields?.text("id") == null || fields.text("path") == null) throw Problem.Broken(answer.status)
        // only what a post keeps
        return JsonObject(fields.filterKeys { it in setOf("id", "path", "alt", "thumbnail") }.filterValues { (it as? JsonPrimitive)?.contentOrNull != null })
    }

    // Below

    private fun request(path: String, vararg query: Pair<String, String>): Request.Builder {
        val url = base.newBuilder().addPathSegments(path)
        for ((name, value) in query) url.addQueryParameter(name, value)
        return Request.Builder().url(url.build()).header("User-Agent", agent).header("Accept", "application/json").apply {
            session.token?.let { header("auth", it) }
            session.business?.let { header("showorg", it) }
        }
    }

    /** Before anything is sent: the server has said that this business is theirs. */
    suspend fun confirmed() = held.pass { session.business?.let { own -> if (businesses().none { it.id == own }) throw Problem.NotYours() } }

    private suspend fun send(method: String, path: String, body: JsonObject?): Answer {
        confirmed()
        return client.newCall(request(path).method(method, body?.toString()?.toRequestBody(JSON)).build()).await(::answer)
    }

    private suspend fun <T> get(path: String, type: DeserializationStrategy<T>, vararg query: Pair<String, String>): T =
        read(done(looking.newCall(request(path, *query).get().build()).await(::answer)), type)

    private fun answer(response: Response): Answer {
        return Answer(
            response.code, parse(response.body.string()),
            signedOut = response.code == 401 || response.header("logout") != null,
            notYours = response.code == 403 && response.header("reload") != null,
        )
    }

    private fun parse(text: String): JsonElement? = try {
        json.parseToJsonElement(text)
    } catch (_: SerializationException) {
        null
    }

    private fun <T> read(answer: Answer, type: DeserializationStrategy<T>): T = try {
        json.decodeFromJsonElement(type, answer.body ?: throw Problem.Broken(answer.status))
    } catch (_: IllegalArgumentException) {
        throw Problem.Broken(answer.status)
    }

    private fun done(answer: Answer): Answer {
        if (answer.signedOut) throw Problem.SignedOut()
        if (answer.ok) return answer
        if (answer.notYours) throw Problem.NotYours()
        if (answer.status == 409 && answer.says("calendarStale")) throw Problem.Changed()
        if (answer.status == 429) throw Problem.TooMany()
        val message = answer.message
        if (message != null && answer.status in 400..499 && answer.status != 404) throw Problem.Told(message)
        throw Problem.Broken(answer.status)
    }

    private companion object {
        val JSON = "application/json".toMediaType()

        // a private copy of the server, on this computer or beside the emulator
        val LOCAL = setOf("localhost", "127.0.0.1", "10.0.2.2")
    }
}

/** Reads the answer away from the screen's thread, and gives up when the screen does. */
private suspend fun <T> Call.await(read: (Response) -> T): T = suspendCancellableCoroutine { waiting ->
    waiting.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) = waiting.resumeWithException(Problem.Offline())
        override fun onResponse(call: Call, response: Response) {
            val result = runCatching { response.use(read) }
            result.fold(waiting::resume) { waiting.resumeWithException(if (it is Problem) it else if (it is IOException) Problem.Offline() else it) }
        }
    })
}
