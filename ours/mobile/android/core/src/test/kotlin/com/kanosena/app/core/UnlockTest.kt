package com.kanosena.app.core

import java.security.InvalidKeyException
import java.security.ProviderException
import javax.crypto.AEADBadTagException
import kotlin.test.Test
import kotlin.test.assertEquals

class UnlockTest {
    private class Gone : InvalidKeyException()

    /** What came of it, how often it was tried and how often it waited. */
    private fun trying(vararg answers: Any): Triple<Unlocked, Int, Int> {
        var tries = 0
        var waits = 0
        val found = unlock({ it is Gone }, { waits++ }) {
            when (val answer = answers[tries++]) {
                is Exception -> throw answer
                else -> answer as String
            }
        }
        return Triple(found, tries, waits)
    }

    @Test fun `one that fails for a moment is tried once more`() {
        assertEquals(Triple(Unlocked.Text("me"), 1, 0), trying("me"))
        assertEquals(Triple(Unlocked.Text("me"), 2, 1), trying(ProviderException("busy"), "me"))
    }

    @Test fun `one that keeps failing isn't lost`() =
        assertEquals(Triple(Unlocked.NotNow, 2, 1), trying(ProviderException("busy"), InvalidKeyException("busy")))

    @Test fun `what will never open again is lost`() {
        for (reason in listOf(NoKey(), Gone(), AEADBadTagException(), ProviderException(AEADBadTagException()), IllegalArgumentException("not ours")))
            assertEquals(Triple(Unlocked.Lost, 1, 0), trying(reason))
        assertEquals(Triple(Unlocked.Lost, 2, 1), trying(ProviderException("busy"), NoKey()))
    }
}
