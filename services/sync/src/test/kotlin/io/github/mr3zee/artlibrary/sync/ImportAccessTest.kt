package io.github.mr3zee.artlibrary.sync

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import org.junit.jupiter.api.AfterAll

/** Who can import. */
class ImportAccessTest {
    companion object {
        private val server = LibraryForTest()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private val store = InMemoryImportStore()
    private val imports = Imports(GrpcOwnLibrary(server.library), store)

    private suspend fun assertNotFound(accountId: Uuid) {
        val calls = listOf<suspend () -> Unit>(
            { imports.importGoodreads(accountId, testFile("goodreads.csv")) },
            { imports.source(accountId, SourceKind.GOODREADS) },
            { imports.deliver(accountId, SourceKind.GOODREADS) },
        )
        for (call in calls) assertEquals(GrpcStatusCode.NOT_FOUND, assertFailsWith<GrpcStatusException> { call() }.status.statusCode)
        assertNull(store.find(accountId, SourceKind.GOODREADS))
    }

    @Test
    fun onlyAnAccountThatCanAddABookCanImport() = runBlocking {
        val owner = server.register("import-owner")
        assertIs<ImportResult.Done>(imports.importGoodreads(owner, testFile("goodreads.csv")))
        assertEquals(3, imports.source(owner, SourceKind.GOODREADS)?.entries?.size)

        assertNotFound(Uuid.random())
        assertNotFound(server.register("import-no-room", opensBooks = false))
    }
}
