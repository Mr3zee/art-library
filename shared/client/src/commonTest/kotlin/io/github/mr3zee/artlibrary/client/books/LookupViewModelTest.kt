package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private const val FOX = "9780140328721"
private const val OTHER = "9780306406157"

class LookupViewModelTest {
    /** Answers a lookup when the test completes the deferred value. Ignores cancellation. */
    private class ControlledBooks : BooksApi by InMemoryGateway().books {
        val calls = mutableListOf<Pair<String, CompletableDeferred<BookEdition>>>()

        override suspend fun lookup(isbn: String): BookEdition {
            val answer = CompletableDeferred<BookEdition>()
            calls += isbn to answer
            return withContext(NonCancellable) { answer.await() }
        }
    }

    private val books = ControlledBooks()

    @OptIn(ExperimentalCoroutinesApi::class)
    private fun TestScope.viewModel() = LookupViewModel(books, UnconfinedTestDispatcher(testScheduler))

    private fun edition(isbn: String) = BookEdition(id = isbn, title = "Title of $isbn", isbn13 = isbn, sourceKey = isbn)

    @Test
    fun findsBook() = runTest {
        viewModel().use { model ->
            model.changeText("0-14-032872-6")
            assertTrue(model.state.value.canSubmit)

            model.submit()
            assertEquals(Lookup.Loading, model.state.value.lookup)
            assertFalse(model.state.value.canSubmit)

            books.calls.single().second.complete(edition(FOX))
            assertEquals(LookupState("0-14-032872-6", Lookup.Found(edition(FOX))), model.state.value)
            assertEquals(listOf(FOX), books.calls.map { it.first })
        }
    }

    @Test
    fun reportsFailure() = runTest {
        viewModel().use { model ->
            model.changeText(FOX)
            model.submit()
            books.calls.single().second.completeExceptionally(GatewayException("No edition."))
            assertEquals(Lookup.Failed("No edition."), model.state.value.lookup)
            assertTrue(model.state.value.canSubmit)
        }
    }

    @Test
    fun ignoresSubmitWithInvalidIsbnOrDuringLookup() = runTest {
        viewModel().use { model ->
            model.changeText("123")
            model.submit()
            assertEquals(0, books.calls.size)

            model.changeText(FOX)
            model.submit()
            model.submit()
            assertEquals(1, books.calls.size)
        }
    }

    @Test
    fun ignoresAnswerForPreviousText() = runTest {
        viewModel().use { model ->
            model.changeText(FOX)
            model.submit()
            model.changeText(OTHER)
            model.submit()

            books.calls[0].second.complete(edition(FOX))
            assertEquals(LookupState(OTHER, Lookup.Loading), model.state.value)

            books.calls[1].second.complete(edition(OTHER))
            assertEquals(Lookup.Found(edition(OTHER)), model.state.value.lookup)
        }
    }

    @Test
    fun ignoresAnswerAfterClose() = runTest {
        val model = viewModel()
        model.changeText(FOX)
        model.submit()
        model.close()
        books.calls.single().second.complete(edition(FOX))
        assertEquals(Lookup.Loading, model.state.value.lookup)
    }
}
