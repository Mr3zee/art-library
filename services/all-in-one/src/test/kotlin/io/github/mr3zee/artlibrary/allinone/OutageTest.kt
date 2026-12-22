package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.catalog.FOX_ISBN
import io.github.mr3zee.artlibrary.catalog.GOOGLE_BOOKS
import io.github.mr3zee.artlibrary.catalog.OPEN_LIBRARY
import io.github.mr3zee.artlibrary.client.GatewayException
import kotlin.test.Test
import kotlin.test.assertEquals

class OutageTest {
    @Test
    fun changesAreSavedWithoutCatalog() = stackTest { ann ->
        val bob = client()
        bob.register("bob")
        val start = ann.library.getLibrary()
        val shelf = ItemPlace.OnShelf(start.shelves.single().id)
        val edition = ann.books.createManual(ManualBookRequest("Mine"))
        val other = ann.books.createManual(ManualBookRequest("Other"))
        val added = ann.library.addItem(edition.id, ItemTarget(ItemPlace.Cart, 0))
        var library = start.after(added.change)

        stopCatalog()
        library = library.after(ann.library.moveItem(added.itemId, ItemTarget(shelf, 0)))
        library = library.after(ann.library.addRead(added.itemId, ReadRequest("2020", 8)).change)
        library = library.after(ann.library.createShelf("New", 0).change)
        // A new item needs its edition from the catalog. The failed call changes nothing.
        assertUnavailable { ann.library.addItem(other.id, ItemTarget(ItemPlace.Cart, 0)) }
        assertUnavailable { ann.books.lookup(FOX_ISBN) }
        // `docs/architecture.md`: a library with items needs the editions. A library without items doesn't.
        assertUnavailable { ann.library.getLibrary() }
        assertEquals(0, bob.library.getLibrary().items.size)

        startCatalog()
        waitUntil {
            try {
                ann.library.getLibrary() == library
            } catch (e: GatewayException) {
                assertEquals(503, e.status)
                false
            }
        }
    }

    @Test
    fun lookupsAreUnavailableWithoutSources() = stackTest { ann ->
        val fox = ann.books.lookup(FOX_ISBN)
        web.down("$OPEN_LIBRARY/*")
        assertUnavailable { ann.books.lookup(MATILDA_ISBN) }
        assertUnavailable { ann.books.importBook(ImportBookRequest(BookSource.OPEN_LIBRARY, "OL45846M")) }
        // Google Books still answers.
        assertEquals(emptyList(), ann.books.search("matilda"))

        web.down("$GOOGLE_BOOKS*")
        assertUnavailable { ann.books.search("matilda") }
        assertEquals(fox, ann.books.lookup(FOX_ISBN))
        ann.library.addItem(fox.id, ItemTarget(ItemPlace.Cart, 0))

        web.addBooks()
        assertEquals("Matilda", ann.books.lookup(MATILDA_ISBN).title)
    }
}
