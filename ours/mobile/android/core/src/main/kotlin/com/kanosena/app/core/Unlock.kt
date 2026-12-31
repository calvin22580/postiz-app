package com.kanosena.app.core

import javax.crypto.AEADBadTagException

/** What is locked away on this phone: read, lost for good, or not to be had just now. */
sealed interface Unlocked {
    data class Text(val text: String) : Unlocked
    data object Lost : Unlocked
    data object NotNow : Unlocked
}

/** There is no key to it any more. */
class NoKey : Exception()

/**
 * A phone's Keystore can fail for a moment and work the next time. Only what
 * will never open again is lost: anything else is tried once more, and then
 * left as it is.
 */
fun unlock(isLost: (Throwable) -> Boolean, pause: () -> Unit = { Thread.sleep(300) }, open: () -> String): Unlocked {
    repeat(2) { time ->
        if (time > 0) pause()
        try {
            return Unlocked.Text(open())
        } catch (it: Exception) {
            // the reason can be inside another one
            val reasons = generateSequence<Throwable>(it) { inner -> inner.cause }.take(10)
            if (it is IllegalArgumentException || reasons.any { why -> why is NoKey || why is AEADBadTagException || isLost(why) }) return Unlocked.Lost
        }
    }
    return Unlocked.NotNow
}
