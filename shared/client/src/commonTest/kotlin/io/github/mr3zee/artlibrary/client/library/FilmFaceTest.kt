package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** A film in the room: its words, and the size of its can. */
class FilmFaceTest {
    private val shape = BookcaseShape()

    private suspend fun films(generated: Int = 0, crated: Int = 0) =
        InMemoryGateway(generatedBooks = generated, cratedBooks = crated, openWings = setOf(Wing.BOOKS, Wing.VIDEO)).library(Wing.VIDEO).getLibrary()

    @Test
    fun theLengthGivesOneOfThreeThicknesses() {
        assertEquals(listOf(19, 19, 22, 22, 27, 27), listOf(7, 89, 90, 135, 136, 566).map(::canThickness))
        assertEquals(22, canThickness(null))
    }

    @Test
    fun aFilmHasTheWordsOfItsRecord() = runTest {
        val library = films()
        val face = library.bookFace(library.items.first { it.recordId == "film-4" }, shape)
        assertEquals("A Tram Named Gideon Moss", face.title)
        assertEquals(listOf("Ilario Pestrane"), face.authors)
        assertEquals(1947 to 88, face.record?.year to face.runtimeMinutes)
        assertNotNull(face.cover)
        assertEquals(Triple(19, 184, 184), face.look.run { Triple(thicknessMm, heightMm, widthMm) })
        // The faces that the room keeps are the same ones.
        assertEquals(face, BookFaces(shape).update(library)[face.itemId])
        val series = library.bookFace(library.items.first { it.kind == ItemKind.SERIES }, shape)
        assertEquals(19 to null, series.look.thicknessMm to series.runtimeMinutes)
        assertTrue(series.title.isNotEmpty() && series.authors.isNotEmpty())
    }

    @Test
    fun anUnknownFilmIsAUsualCan() = runTest {
        val library = films().copy(records = emptyList())
        val face = library.bookFace(library.items.first { it.kind == ItemKind.FILM }, shape)
        assertNull(face.record)
        assertEquals(listOf(22, 184, 184), face.look.run { listOf(thicknessMm, heightMm, widthMm) })
    }

    @Test
    fun aNewRecordChangesOnlyItsOwnFace() = runTest {
        val library = films()
        val old = BookFaces(shape).update(library)
        val record = library.records.first()
        val next = old.update(library.copy(records = listOf(record.copy(title = "Another title")) + library.records.drop(1)))
        val changed = library.items.filter { old[it.id] !== next[it.id] }
        assertEquals(listOf(record.id), changed.map { it.recordId })
        assertEquals("Another title", next[changed.single().id]?.title)
    }

    @Test
    fun aCanDoesNotLean() = runTest {
        val library = films()
        val rows = BookcaseRows(shape).apply { updateFaces(library) }
        val shelf = library.shelves.first()
        assertTrue(rows.arrange(ItemPlace.OnShelf(shelf.id), shelf.itemIds).all { it.leanDegrees == 0.0 })
        val books = InMemoryGateway().library(Wing.BOOKS).getLibrary()
        val rowsOfBooks = BookcaseRows(shape).apply { updateFaces(books) }
        assertTrue(books.shelves.any { row -> rowsOfBooks.arrange(ItemPlace.OnShelf(row.id), row.itemIds).any { it.leanDegrees > 0 } })
    }

    @Test
    fun theGeneratedFilmsAreDifficult() = runTest {
        val library = films(generated = 2_000)
        assertEquals(films(generated = 2_000), library)
        assertEquals(2_000, library.shelves.sumOf { it.itemIds.size })
        assertEquals(150, library.cart.size)
        assertTrue(library.items.all { it.kind == ItemKind.FILM })
        val faces = library.items.map { library.bookFace(it, shape) }
        assertEquals(setOf(19, 22, 27), faces.map { it.look.thicknessMm }.toSet())
        assertTrue(faces.any { it.record == null } && faces.any { it.record?.year == null && it.record != null } && faces.any { it.cover == null })
        assertTrue(faces.minOf { it.title.length } == 1 && faces.maxOf { it.title.length } > 120)
        // The wing of the books stays as it is without the films.
        assertEquals(InMemoryGateway(generatedBooks = 300).library(Wing.BOOKS).getLibrary().editions, InMemoryGateway(generatedBooks = 300, openWings = setOf(Wing.BOOKS, Wing.VIDEO)).library(Wing.BOOKS).getLibrary().editions)
    }

    @Test
    fun theCrateOfTheFilmsHasFilms() = runTest {
        assertEquals(3, films(crated = 3).crate.size)
        val full = films(crated = Int.MAX_VALUE)
        assertTrue(full.crate.size in 6..8, "${full.crate.size}")
        assertTrue(full.crate.all { it.item.kind != ItemKind.BOOK })
    }
}
