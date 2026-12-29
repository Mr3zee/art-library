package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.sync.file.FileLimits
import io.github.mr3zee.artlibrary.sync.file.GoodreadsFile
import io.github.mr3zee.artlibrary.sync.file.readGoodreadsFile
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking

class ImportLogTest {
    /** A log or an exception can get an object, and then it has the text of `toString`. */
    @Test
    fun noObjectShowsAValueOfTheUser() = runBlocking {
        val store = InMemoryImportStore()
        val account = Uuid.random()
        val result = assertIs<ImportResult.Done>(Imports(FakeLibrary(), store).importGoodreads(account, testFile("goodreads.csv")))
        val source = checkNotNull(store.find(account, SourceKind.GOODREADS))
        val rows = assertIs<GoodreadsFile.Books>(readGoodreadsFile(testFile("goodreads.csv"), FileLimits())).rows
        val entries = source.entries.values
        val facts = entries.map { it.facts }
        val objects = listOf(result, result.run, source) + rows + entries + facts + facts.map { it.details } + facts.map { it.original } +
            facts.flatMap { it.reads } + facts.mapNotNull { it.opinion } + facts.flatMap { it.shelves }
        assertTrue(objects.size > 20)
        val values = listOf("Orchard", "Fenn", "Plum", "Paperback", "favorites", "fine", "shop", "/10/", "to-read")
        assertEquals(emptyList(), objects.map { it.toString() }.filter { text -> values.any { it in text } })
        // The ID at the source names a book too.
        assertEquals(entries.map { "ImportEntry(${it.id}, MATCHING)" }, entries.map { it.toString() })
        assertEquals("ImportRun(${source.runs.single().id}, COMPLETE)", source.runs.single().toString())
        assertEquals("ImportSource(${source.id}, GOODREADS)", source.toString())
    }
}
