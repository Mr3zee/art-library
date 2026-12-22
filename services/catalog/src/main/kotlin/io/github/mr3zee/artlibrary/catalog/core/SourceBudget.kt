package io.github.mr3zee.artlibrary.catalog.core

import kotlinx.coroutines.withTimeoutOrNull
import org.slf4j.LoggerFactory
import java.io.IOException
import kotlin.coroutines.cancellation.CancellationException
import kotlin.time.Duration
import kotlin.time.TimeSource

/** The time that all requests to the sources in one call share. It starts with the construction. */
internal class SourceBudget(total: Duration) {
    private val end = TimeSource.Monotonic.markNow() + total

    /** The longest time for a source when another source comes after it. */
    private val share = total * 5 / 8

    /**
     * Asks a source. A failure and a timeout give [Answer.Unavailable].
     *
     * @param isLast the source can use all the time that is left
     */
    suspend fun <T> ask(name: String, isLast: Boolean = true, request: suspend () -> T): Answer<T> {
        val left = -end.elapsedNow()
        val answer = withTimeoutOrNull(if (isLast) left else minOf(left, share)) {
            try {
                Answer.Value(request())
            } catch (e: CancellationException) {
                throw e
            } catch (e: IOException) {
                log.warn("{} isn't available: {}", name, e.toString())
                Answer.Unavailable
            } catch (e: Exception) {
                log.error("The request to {} failed", name, e)
                Answer.Unavailable
            }
        }
        if (answer == null) log.warn("{} didn't answer in time", name)
        return answer ?: Answer.Unavailable
    }

    private companion object {
        private val log = LoggerFactory.getLogger(SourceBudget::class.java)
    }
}

internal sealed interface Answer<out T> {
    data class Value<out T>(val value: T) : Answer<T>
    data object Unavailable : Answer<Nothing>
}
