package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.js.export.createJsExportViewModel
import kotlin.js.Promise
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.await
import kotlinx.coroutines.test.runTest

private external fun fetch(url: String): Promise<dynamic>

/** The copy of the user's data as the web app gets it. */
class ExportExportsTest {
    @Test
    fun aLinkGetsTheFile() = runTest {
        val model = createJsExportViewModel(createInMemoryGateway())
        val isReady = CompletableDeferred<Unit>()
        val stop = model.subscribe { if (model.getSnapshot().file != null) isReady.complete(Unit) }
        assertTrue(model.getSnapshot().withPrivateNotes)
        model.setPrivateNotes(false)
        model.start()
        isReady.await()
        val view = model.getSnapshot()
        assertEquals(false to false, view.withPrivateNotes to view.isRunning)
        val file = assertNotNull(view.file)
        assertTrue(Regex("art-library-\\d{4}-\\d\\d-\\d\\d\\.zip").matches(file.name) && file.address.startsWith("blob:"), "${file.name} ${file.address}")

        val content = fetch(file.address).await().arrayBuffer().unsafeCast<Promise<dynamic>>().await()
        assertEquals(file.bytes, content.byteLength as Double)
        assertTrue(file.bytes > 10_000)

        model.putAway()
        assertNull(model.getSnapshot().file)
        val failure = runCatching { fetch(file.address).await().unsafeCast<Any?>() }
        assertTrue(failure.isFailure)
        stop()
        model.close()
    }
}
