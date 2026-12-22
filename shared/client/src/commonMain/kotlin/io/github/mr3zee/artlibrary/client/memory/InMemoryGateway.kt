package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlin.time.Clock
import kotlin.time.Duration

/**
 * A gateway without a server, for the development of the UI and for tests. It has the rules, the limits,
 * and the error codes of the HTTP API. The data is lost when the object is lost.
 *
 * Differences from the server:
 * - One object is one browser: it has one session.
 * - The IDs aren't UUIDs. The seed always has the same IDs.
 * - An uploaded cover always has the size 400 x 600 and one generated color. The gateway checks only the
 *   first bytes of the image, and not the number of pixels.
 * - The number of attempts to sign in has no limit.
 *
 * @param seed the data at the start
 * @param signedIn signs in the account of [MemorySeed.DEMO]. [MemorySeed.EMPTY] ignores it.
 * @param delay the duration of each call
 * @param generatedBooks more than 0 gives the account of [MemorySeed.DEMO] this number of generated books on
 * its shelves in place of the 40 books, and more books on the cart. For tests of the visuals.
 */
class InMemoryGateway(
    seed: MemorySeed = MemorySeed.DEMO,
    signedIn: Boolean = true,
    registrationMode: RegistrationMode = RegistrationMode.OPEN,
    delay: Duration = Duration.ZERO,
    clock: Clock = Clock.System,
    generatedBooks: Int = 0,
) : GatewayApi {
    private val state = MemoryState(registrationMode, clock)
    private val calls = MemoryCalls(delay)

    override val auth: AuthApi = MemoryAuthApi(state, calls)
    override val library: LibraryApi = MemoryLibraryApi(state, calls)
    override val books: BooksApi = MemoryBooksApi(state, calls)

    init {
        if (seed == MemorySeed.DEMO) {
            if (generatedBooks > 0) state.addGeneratedAccount(signedIn, generatedBooks) else state.addDemoAccount(signedIn)
        }
    }

    companion object {
        /** The user name and the password of the account in [MemorySeed.DEMO]. */
        const val DEMO_USER_NAME = "reader"
        const val DEMO_PASSWORD = "art-library-demo"
    }
}

enum class MemorySeed {
    /** One account, which is the administrator, with 40 books on three shelves and on the cart. */
    DEMO,

    /** No accounts. The lookup and the search still find books. */
    EMPTY,
}

/** Runs one call at a time, so a call sees no unfinished change. */
internal class MemoryCalls(private val delay: Duration) {
    private val mutex = Mutex()

    suspend operator fun <T> invoke(call: () -> T): T {
        delay(delay)
        return mutex.withLock { call() }
    }
}
