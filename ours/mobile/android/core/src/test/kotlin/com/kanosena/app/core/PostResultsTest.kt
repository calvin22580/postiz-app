package com.kanosena.app.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

class PostResultsTest {
    private val example = fixture("post-results", PostResults.serializer())
    private fun post(id: Int) = PostResult("p$id", "g$id", at = "2026-12-24T13:18:38.348Z", likes = id.toLong())
    private fun answer(ids: IntRange, all: Int, again: Int? = null, channel: String? = null) =
        PostResults(channel = channel, posts = PostResults.Posts(all.toLong()), list = ids.map(::post), more = all - ids.last - 1, checking = PostResults.Checking(again = again))
    private fun ResultsFeed.ids() = state.value.data?.list.orEmpty().map { it.id }

    @Test fun `a number we don't have is never nought`() {
        assertEquals(1840, example.list[0][Count.VIEWS])
        assertNull(example.list[0][Count.CLICKS])
        assertFalse(example.list[1].hasNumbers)
        assertTrue(PostResult("a", "a", at = "", likes = 0).hasNumbers)
        assertEquals("We don’t know", Words.counted(null))
        assertEquals("0", Words.counted(0L))
        assertEquals("126 likes", Words.said(Count.LIKES, 126))
        assertEquals("1 comment", Words.said(Count.COMMENTS, 1))
        assertEquals("0 shares", Words.said(Count.SHARES, 0))
        assertEquals("We don’t know the clicks", Words.said(Count.CLICKS, null))
        // totals can be missing altogether, and so can views that can't be added up
        assertNull(example.totals?.get(Count.VIEWS))
        assertNull(example.channels.last().noNumbers.let { json.decodeFromString(PostResults.serializer(), """{"totals":null}""").totals })
        // a post on a channel that isn't in the list
        assertNull(example.channels.firstOrNull { it.id == example.list[1].channelId })
    }

    @Test fun `compares only what can be compared`() {
        val likes = example.totals!!.likes!!
        assertEquals("Up from 119", Words.compared(likes.value!!, likes.earlier!!))
        assertEquals("From 5 of 6 posts", Words.outOf(likes, example.posts.counted))
        assertNull(Words.outOf(likes, 5))
        assertEquals("Down from 1,200", Words.compared(5, 1200))
        assertEquals("Same as before", Words.compared(5, 5))
        assertNull(Total(5, 1, before = 0, beforeFrom = 0).earlier)
        assertEquals(0, Total(5, 1, before = 0, beforeFrom = 2).earlier)
        assertNull(Total(null, 0, before = 4, beforeFrom = 2).earlier)
        // the server says nothing at all about before when the two can't be compared
        val week = fixture("post-results-week", PostResults.serializer())
        assertEquals(375, week.totals?.likes?.value)
        assertNull(week.totals?.likes?.earlier)
        assertEquals(8, week.totals?.shares?.earlier)
        assertEquals(2, example.posts.earlier)
        val repeated = PostResults.Posts(3, 2, repeated = true)
        assertNull(repeated.earlier)
        assertEquals("A repeating post counts once, with its latest numbers, so we can’t compare with the 90 days before.", Words.comparison(repeated, 90))
        assertEquals("No posts went out in the 7 days before, so there’s nothing to compare with yet.", Words.comparison(PostResults.Posts(3, 0), 7))
        assertNull(Words.comparison(PostResults.Posts(3, null), 7))
    }

    @Test fun `shows more, and no post twice`() = runBlocking {
        val asked = mutableListOf<Pair<Int, Int>>()
        val feed = ResultsFeed { _, offset, limit ->
            asked += offset to limit
            // one more came in at the top since
            if (offset == 0) answer(0..19, 45) else answer(offset - 1..minOf(offset + 18, 45), 46)
        }
        feed.watch()
        feed.more()
        assertEquals((0..38).map { "p$it" }, feed.ids())
        feed.more()
        assertEquals((0..45).map { "p$it" }, feed.ids())
        assertEquals(0, feed.state.value.data?.more)
        feed.more()
        assertEquals(listOf(0 to 20, 20 to 20, 40 to 20), asked)
    }

    @Test fun `looking again keeps what is further down`() = runBlocking {
        var limit = 0
        val feed = ResultsFeed { _, offset, most -> limit = most; answer(offset..minOf(offset + most, 130) - 1, 130) }
        feed.watch()
        repeat(5) { feed.more() }
        assertEquals(120, feed.ids().size)
        feed.watch()
        assertEquals(100, limit)
        assertEquals(120, feed.ids().size)
        feed.more()
        assertEquals((0..129).map { "p$it" }, feed.ids())
    }

    @Test fun `asks again while the server counts, and then stops`() = runBlocking {
        var times = 0
        val feed = ResultsFeed { _, _, _ -> answer(0..1, 2, again = if (++times < 2) 1 else null) }
        withTimeout(5_000) { feed.watch() }
        assertEquals(2, times)
    }

    @Test fun `a late answer never lands under another choice`() = runBlocking {
        var asking = { true }
        val feed = ResultsFeed { choice, _, _ ->
            assertTrue(asking())
            if (choice.channel == null) delay(50)
            if (choice.channel == "down") throw Problem.Offline()
            answer(if (choice.channel == null) 0..4 else 5..6, 7, channel = choice.channel.takeIf { it != "gone" })
        }
        asking = { feed.state.value.asking }
        assertFalse(asking())
        val slow = launch { feed.watch() }
        delay(10)
        feed.choose(ResultsChoice(channel = "a"))
        async { feed.watch() }.await()
        slow.join()
        assertEquals(listOf("p5", "p6"), feed.ids())
        assertTrue(feed.state.value.isCurrent)
        // the old numbers stay, but aren't said to be this channel's
        feed.choose(ResultsChoice(channel = "down"))
        feed.watch()
        assertTrue(feed.state.value.problem is Problem.Offline && !feed.state.value.isCurrent && !asking())
        feed.choose(ResultsChoice(channel = "gone"))
        feed.watch()
        assertNull(feed.state.value.choice.channel)
        assertTrue(feed.state.value.isCurrent)
    }
}
