package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.client.books.ManualInput
import io.github.mr3zee.artlibrary.client.library.ReadInput
import io.github.mr3zee.artlibrary.client.library.ReadKey

/**
 * The texts that the user wrote and didn't save. They stay when the UI removes a view model, for example when the
 * session ends while the user writes a review. They don't stay when the user signs out or when another account signs in.
 */
class Drafts {
    internal val reads = mutableMapOf<ReadKey, ReadInput>()

    /** The line that the user writes, by the ID of the book. */
    internal val openReads = mutableMapOf<String, ReadKey>()

    internal var catalogText = ""
    internal var manual: ManualInput? = null

    /** Increases when the drafts go away. Then a view model also forgets the texts of its own state. */
    internal var owner = 0
        private set

    internal fun clear() {
        owner++
        reads.clear()
        openReads.clear()
        catalogText = ""
        manual = null
    }
}
