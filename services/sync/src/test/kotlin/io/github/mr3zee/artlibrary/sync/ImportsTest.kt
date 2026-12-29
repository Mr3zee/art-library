package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.sync.file.FileProblem
import io.github.mr3zee.artlibrary.sync.file.RowProblem
import io.github.mr3zee.artlibrary.sync.file.SkippedRow
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.uuid.Uuid
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext

class ImportsTest {
    private val account = Uuid.random()
    private val imports = Imports(FakeLibrary(), InMemoryImportStore())
    private val header = "Book Id,Title,My Rating,Exclusive Shelf"

    private suspend fun run(text: String, accountId: Uuid = account): ImportRun =
        assertIs<ImportResult.Done>(imports.importGoodreads(accountId, "$header\n$text".toByteArray())).run

    private suspend fun source(accountId: Uuid = account): ImportSource = checkNotNull(imports.source(accountId, SourceKind.GOODREADS))

    private fun ImportRun.counts() = EntryChange.entries.map(::count)

    @Test
    fun aFileBecomesARunWithItsEntries() = runBlocking {
        val run = assertIs<ImportResult.Done>(imports.importGoodreads(account, testFile("goodreads.csv"))).run
        assertEquals(RunResult.COMPLETE to listOf(3, 0, 0), run.result to run.counts())
        val source = source()
        assertEquals(listOf(run), source.runs)
        assertEquals(listOf("101", "102", "103"), source.entries.keys.toList())
        assertEquals(setOf(EntryState.MATCHING), source.entries.values.map { it.state }.toSet())
    }

    @Test
    fun theSameFileAgainChangesNothing() = runBlocking {
        run("1,A,4,read")
        val before = source()
        val again = run("1,A,4,read")
        assertEquals(RunResult.SAME_FILE to listOf(0, 0, 0), again.result to again.counts())
        assertEquals(before.entries, source().entries)
        assertEquals(2, source().runs.size)
    }

    @Test
    fun anOlderFileAgainBringsNoOldValuesBack() = runBlocking {
        run("1,A,4,read")
        run("1,A,5,read")
        assertEquals(RunResult.SAME_FILE, run("1,A,4,read").result)
        assertEquals("5", source().entries.getValue("1").facts.original.stars)
    }

    @Test
    fun aNewFileMakesNoSecondCopy() = runBlocking {
        run("1,A,4,read\n2,B,0,read\n3,C,0,read")
        val before = source().entries
        val run = run("4,D,0,read\n2,B,3,read\n1,A,4,read")
        assertEquals(mapOf("4" to EntryChange.NEW, "2" to EntryChange.CHANGED, "1" to EntryChange.EQUAL), run.changes)
        val after = source().entries
        // Book 3 isn't in the new file, and it stays.
        assertEquals(listOf("1", "2", "3", "4"), after.keys.toList())
        assertEquals(before.mapValues { it.value.id }, after.minus("4").mapValues { it.value.id })
        assertEquals("3", after.getValue("2").facts.original.stars)
    }

    @Test
    fun theRunHasTheSkippedRows() = runBlocking {
        val run = run("1,A,4,read\n2,B\n3,C,0,read")
        assertEquals(listOf(SkippedRow(3, RowProblem.WRONG_COLUMN_COUNT)), run.skipped)
        assertEquals(2, run.count(EntryChange.NEW))
    }

    @Test
    fun aRefusedFileStoresNothing() = runBlocking {
        assertEquals(ImportResult.Refused(FileProblem.OTHER_FORMAT), imports.importGoodreads(account, "x".toByteArray()))
        assertNull(imports.source(account, SourceKind.GOODREADS))
    }

    @Test
    fun accountsShareNothing() = runBlocking {
        val other = Uuid.random()
        run("1,A,4,read")
        assertNull(imports.source(other, SourceKind.GOODREADS))
        // The same file is new for another account.
        assertEquals(RunResult.COMPLETE, run("1,A,4,read", other).result)
        assertEquals(2, setOf(source().entries.getValue("1").id, source(other).entries.getValue("1").id).size)
    }

    @Test
    fun runsAtTheSameTimeMakeNoSecondCopy() = runBlocking {
        val runs = withContext(Dispatchers.Default) { List(20) { index -> async { run("1,A,4,read\n${index + 2},B,0,read") } }.awaitAll() }
        assertEquals(1, runs.count { it.changes["1"] == EntryChange.NEW })
        assertEquals(21 to 20, source().entries.size to source().runs.size)
    }
}
