package com.kanosena.app.core

import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable

/** How each post did. A number that is null is one nobody gave us: "We don't know", never 0. */
enum class Count { VIEWS, LIKES, COMMENTS, SHARES, CLICKS }

enum class ResultsSort { BEST, VIEWS, LIKES, COMMENTS, SHARES, CLICKS, NEWEST }

data class ResultsChoice(val days: Int = 30, val sort: ResultsSort = ResultsSort.BEST, val channel: String? = null)

@Serializable
data class ResultsStatus(val on: Boolean = false)

@Serializable
data class PostResults(
    val days: Int = 30,
    // null for all channels
    val channel: String? = null,
    val simulated: Boolean = false,
    val channels: List<ChannelResults> = emptyList(),
    val posts: Posts = Posts(),
    val totals: Totals? = null,
    val list: List<PostResult> = emptyList(),
    val more: Int = 0,
    val checking: Checking = Checking(),
) {
    /** `counted` are those on channels that can give numbers; `repeated` means that nothing can be compared. */
    @Serializable
    data class Posts(val value: Long = 0, val before: Long? = null, val repeated: Boolean = false, val counted: Long = 0) {
        val earlier get() = before?.takeIf { it > 0 && !repeated }
    }

    /** `left` posts were never asked about; look `again` after that many seconds. */
    @Serializable
    data class Checking(val left: Int = 0, val again: Int? = null)
}

@Serializable
data class Total(val value: Long? = null, val from: Long = 0, val before: Long? = null, val beforeFrom: Long = 0) {
    val earlier get() = before?.takeIf { beforeFrom > 0 && value != null }
}

@Serializable
data class Totals(val views: Total? = null, val likes: Total? = null, val comments: Total? = null, val shares: Total? = null, val clicks: Total? = null) {
    operator fun get(count: Count) = when (count) {
        Count.VIEWS -> views
        Count.LIKES -> likes
        Count.COMMENTS -> comments
        Count.SHARES -> shares
        Count.CLICKS -> clicks
    }
}

@Serializable
data class ChannelResults(
    val id: String,
    val name: String = "",
    val picture: String? = null,
    val identifier: String = "",
    val platform: String = "",
    // why there are none, as a sentence for the owner
    val noNumbers: String? = null,
    val reconnect: Boolean = false,
)

@Serializable
data class PostResult(
    val id: String,
    val group: String,
    val channelId: String = "",
    val at: String,
    val text: String = "",
    val picture: String? = null,
    // one row, with the numbers of the last time it went out
    val repeats: Boolean = false,
    val views: Long? = null,
    val likes: Long? = null,
    val comments: Long? = null,
    val shares: Long? = null,
    val clicks: Long? = null,
) {
    operator fun get(count: Count) = when (count) {
        Count.VIEWS -> views
        Count.LIKES -> likes
        Count.COMMENTS -> comments
        Count.SHARES -> shares
        Count.CLICKS -> clicks
    }
    val hasNumbers get() = Count.entries.any { get(it) != null }
}

/** What the Results screen shows for one choice, and the posts further down the list. */
class ResultsFeed(private val ask: suspend (choice: ResultsChoice, offset: Int, limit: Int) -> PostResults) {
    data class State(
        val choice: ResultsChoice = ResultsChoice(),
        // `data` is the answer to this one: another is on its way when they differ
        val shown: ResultsChoice? = null,
        val data: PostResults? = null,
        val problem: Problem? = null,
        /** An answer is on its way. */
        val asking: Boolean = false,
        val loadingMore: Boolean = false,
        val problemMore: Problem? = null,
        internal val next: Int = 0,
    ) {
        val isCurrent get() = shown == choice
    }

    private val now = MutableStateFlow(State())
    val state: StateFlow<State> = now.asStateFlow()

    fun choose(choice: ResultsChoice) = now.update { if (it.choice == choice) it else it.copy(choice = choice, problem = null, problemMore = null) }

    /** Asks for what is chosen now, and again for as long as the server is still counting. Runs while the screen is open. */
    suspend fun watch() {
        while (true) {
            val choice = now.value.choice
            val limit = now.value.takeIf { it.isCurrent }?.data?.list.orEmpty().size.coerceIn(PAGE, MOST)
            now.update { it.copy(asking = true) }
            val answer = try {
                ask(choice, 0, limit)
            } catch (it: Problem) {
                now.update { old -> if (old.choice == choice) old.copy(problem = it) else old }
                return
            } finally {
                now.update { it.copy(asking = false) }
            }
            now.update { if (it.choice == choice) it.with(answer, limit) else it }
            delay((answer.checking.again ?: return).coerceAtLeast(2) * 1000L)
        }
    }

    suspend fun more() {
        val start = now.value
        if (!start.isCurrent || start.loadingMore || (start.data?.more ?: 0) == 0) return
        now.update { it.copy(loadingMore = true, problemMore = null) }
        try {
            val answer = ask(start.choice, start.next, PAGE)
            now.update {
                val data = it.data
                if (data == null || it.shown != start.choice || !it.isCurrent) it
                else it.copy(data = data.copy(list = (data.list + answer.list).distinctBy(PostResult::id), more = if (answer.list.isEmpty()) 0 else answer.more), next = start.next + answer.list.size)
            }
        } catch (it: Problem) {
            now.update { old -> if (old.choice == start.choice) old.copy(problemMore = it) else old }
        } finally {
            now.update { it.copy(loadingMore = false) }
        }
    }

    private fun State.with(answer: PostResults, limit: Int): State {
        // a channel that is gone: the server answers for all of them
        val choice = choice.copy(channel = answer.channel)
        // the posts further down than it was asked about stay
        val list = data?.list.orEmpty().takeIf { isCurrent && it.size > limit }?.let { (answer.list + it).distinctBy(PostResult::id) }
        val data = if (list == null) answer else answer.copy(list = list, more = (answer.posts.value - list.size).coerceAtLeast(0).toInt())
        return copy(choice = choice, shown = choice, data = data, problem = null, next = data.list.size)
    }

    private companion object {
        const val PAGE = 20
        // the server's own limit for one answer
        const val MOST = 100
    }
}
