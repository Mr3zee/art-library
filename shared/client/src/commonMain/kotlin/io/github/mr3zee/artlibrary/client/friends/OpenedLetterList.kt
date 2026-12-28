package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.OpenedLetters
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.domain.LetterLimits
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * The letters that one reader opened, on each device (P-263). Nobody sees an error of these calls, because the letters themselves are safe. Make a new
 * list for the next reader.
 *
 * All code runs on the main thread, as in a view model.
 */
internal class OpenedLetterList(private val api: AuthApi) {
    /** The last answer of the server. */
    private var saved: Set<String> = emptySet()

    /** Opened here, and the server doesn't know it yet. */
    private var unsent: Set<String> = emptySet()

    val ids: Set<String> get() = saved + unsent

    /** The first call ended, with an answer or without. Before that, nobody knows which letters are opened. */
    var isAsked = false
        private set

    /** The calls run one at a time, so the last answer is the newest one. */
    private val turn = Mutex()

    /** The reader opened a letter. */
    fun add(id: String) {
        if (id !in saved) unsent = unsent + id
    }

    /**
     * Sends what the server doesn't know yet, or asks for the list.
     *
     * @return the list of the server, or `null` after a failure
     */
    suspend fun synchronize(): Set<String>? = turn.withLock {
        val answer = if (unsent.isEmpty()) call { openedLetters() } else change(opened = unsent)
        isAsked = true
        answer
    }

    /** Sends the letters that the reader opened just now. */
    suspend fun send() {
        turn.withLock { if (unsent.isNotEmpty()) change(opened = unsent) }
    }

    /** Takes letters that don't exist any more off the list. */
    suspend fun forget(gone: Set<String>) {
        if (gone.isNotEmpty()) turn.withLock { change(gone = gone) }
    }

    /** One call has a limit. The next question sends the other ones. */
    private suspend fun change(opened: Set<String> = emptySet(), gone: Set<String> = emptySet()): Set<String>? {
        val sent = opened.take(LetterLimits.MAX_IDS_IN_CALL)
        return call { changeOpenedLetters(ChangeOpenedLettersRequest(sent, gone.take(LetterLimits.MAX_IDS_IN_CALL))) }
            ?.also { unsent = unsent - sent.toSet() }
    }

    private suspend fun call(send: suspend AuthApi.() -> OpenedLetters): Set<String>? = try {
        api.send().ids.toSet().also { saved = it }
    } catch (_: GatewayException) {
        null
    }
}
