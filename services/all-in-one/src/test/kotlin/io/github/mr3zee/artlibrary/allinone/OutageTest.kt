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
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.common.RestartablePostgres
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OutageTest {
    /** A slow answer of a service that starts or stops is 504. */
    private val outage = setOf(503, 504)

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
        library = library.after(ann.library.addRead(added.itemId, ReadRequest("2020", 32)).change)
        library = library.after(ann.library.createShelf("New", 0).change)
        // A new item needs its edition from the catalog. The failed call changes nothing.
        assertUnavailable { ann.library.addItem(other.id, ItemTarget(ItemPlace.Cart, 0)) }
        assertUnavailable { ann.books.lookup(FOX_ISBN) }
        // `docs/architecture.md`: a library with items needs the editions. A library without items doesn't.
        assertUnavailable { ann.library.getLibrary() }
        assertEquals(0, bob.library.getLibrary().items.size)

        startCatalog()
        waitUntilAvailable { assertEquals(library, ann.library.getLibrary()) }
    }

    @Test
    fun sessionStaysWithoutLibrary() = stackTest {
        RawBrowser(this).use { browser ->
            browser.signIn("ann")
            stopLibrary()
            val answers = listOf(browser.get("/api/v1/auth/me"), browser.post("/api/v1/auth/logout", ""))
            for (answer in answers) {
                assertEquals(503, answer.statusCode())
                assertNull(answer.header("Set-Cookie"))
            }
            assertEquals(503, browser.get("/api/v1/ready").statusCode())

            startLibrary()
            waitUntil { browser.get("/api/v1/ready").statusCode() == 200 }
            assertEquals(200, browser.get("/api/v1/auth/me").statusCode())
        }
    }

    @Test
    fun servicesWorkAfterRestartOfPostgres() = RestartablePostgres().use { postgres ->
        stackTest(postgres = postgres) { ann ->
            val edition = ann.books.createManual(ManualBookRequest("Mine"))
            ann.library.addItem(edition.id, ItemTarget(ItemPlace.Cart, 0))
            val library = ann.library.getLibrary()

            postgres.stop()
            val failure = assertFailsWith<GatewayException> { ann.library.getLibrary() }
            assertTrue(failure.status in outage)

            postgres.restart()
            waitUntilAvailable { assertEquals(library, ann.library.getLibrary()) }
            assertEquals(library.revision + 1, ann.library.createShelf("New", 0).change.revision)
        }
    }

    private suspend fun waitUntilAvailable(call: suspend () -> Unit) = waitUntil {
        try {
            call()
            true
        } catch (e: GatewayException) {
            assertTrue(e.status in outage, "${e.status}")
            false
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
