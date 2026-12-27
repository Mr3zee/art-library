package io.github.mr3zee.artlibrary.client.session

import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class SessionStoreTest {
    /** The app loads the fonts for the letters of the reader before the room shows the texts. */
    @Test
    fun theLibraryWaitsForTheFontsOfItsTexts() = runTest {
        val dispatcher = UnconfinedTestDispatcher(testScheduler)
        val session = SessionStore(InMemoryGateway(), dispatcher)
        val fonts = CompletableDeferred<Unit>()
        val texts = mutableListOf<String>()
        session.prepareText = { text ->
            texts += text
            if ("shelves=" in text) fonts.await()
        }
        launch(dispatcher) { session.library(Wing.BOOKS).load() }
        testScheduler.advanceUntilIdle()
        assertNull(session.library.state.value.library)

        fonts.complete(Unit)
        testScheduler.advanceUntilIdle()
        val library = assertNotNull(session.library.state.value.library)
        for (title in library.editions.map { it.title } + library.shelves.map { it.name }) assertTrue(texts.any { title in it }, title)
    }
}
