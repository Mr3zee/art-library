package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

/** @property text the text in the ISBN field */
data class LookupState(val text: String, val lookup: Lookup = Lookup.Idle) {
    val isbn: IsbnParseResult = Isbn13.parse(text)
    val canSubmit: Boolean get() = isbn is IsbnParseResult.Valid && lookup != Lookup.Loading
}

sealed interface Lookup {
    data object Idle : Lookup
    data object Loading : Lookup
    data class Found(val edition: BookEdition) : Lookup
    data class Failed(val message: String) : Lookup
}

/** Finds a book by its ISBN. */
class LookupViewModel(
    private val books: BooksApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<LookupState>(LookupState(text = ""), dispatcher) {
    private var request: Job? = null

    /** Changes the ISBN and drops the result for the previous ISBN. */
    fun changeText(text: String) {
        request?.cancel()
        mutableState.value = LookupState(text)
    }

    /** Starts the lookup. Does nothing when [LookupState.canSubmit] is false. */
    fun submit() {
        val current = state.value
        val isbn = (current.isbn as? IsbnParseResult.Valid)?.isbn
        if (isbn == null || !current.canSubmit) return

        mutableState.value = current.copy(lookup = Lookup.Loading)
        request = scope.launch {
            val result = try {
                Lookup.Found(books.lookup(isbn.value))
            } catch (e: GatewayException) {
                Lookup.Failed(e.message)
            }
            // The user can change the text while a call that ignores cancellation completes.
            ensureActive()
            mutableState.value = current.copy(lookup = result)
        }
    }
}
