package com.kanosena.app

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.kanosena.app.core.Captions
import com.kanosena.app.core.PostPage
import com.kanosena.app.core.PostRow
import com.kanosena.app.core.Problem
import com.kanosena.app.core.Waiting
import com.kanosena.app.core.joined
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable

/**
 * One list on a screen: what it last held, whether it is loading, and what
 * went wrong. What it held stays on screen when a refresh fails.
 */
class Board<T>(private val kept: Kept, private val name: String, private val type: KSerializer<T>, private val load: suspend () -> T) {
    var value by mutableStateOf<T?>(null)
        private set
    var problem by mutableStateOf<Problem?>(null)
        private set
    var loading by mutableStateOf(false)
        private set

    /** When the list on screen came from the server, if that wasn't just now. */
    var from by mutableStateOf<Long?>(null)
        private set
    private var turn = 0
    private var last: Long? = null

    /** Gives a problem that is about the session, for the app to act on. */
    suspend fun refresh(): Problem? {
        val mine = ++turn
        loading = true
        if (value == null) withContext(Dispatchers.IO) { kept.load(name, type) }?.let {
            if (mine == turn && value == null) {
                value = it.value
                from = it.at
            }
        }
        try {
            val fresh = load()
            // a later refresh has the newer answer
            if (mine != turn) return null
            value = fresh
            problem = null
            from = null
            last = System.currentTimeMillis()
            withContext(Dispatchers.IO) { kept.save(name, type, fresh) }
        } catch (it: Problem) {
            if (mine != turn) return null
            problem = it
            if (from == null) from = last
            if (it is Problem.SignedOut || it is Problem.NotYours) return it
        } finally {
            if (mine == turn) loading = false
        }
        return null
    }

    fun change(to: (T) -> T) {
        value = value?.let(to)
    }
}

@Serializable
data class HomeData(val calendar: List<PostRow>, val waiting: Waiting? = null, val captions: Captions? = null)

/** The next page of a list, joined to what is there. */
suspend fun Board<PostPage>.more(load: suspend (Int) -> PostPage) {
    val now = value ?: return
    if (!now.more || loading) return
    val next = load(now.page + 1)
    change { if (it.page == now.page) next.copy(posts = joined(it.posts, next.posts)) else it }
}
