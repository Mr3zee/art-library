package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.catalog.FOX_ISBN
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.library
import java.awt.Color
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals

class RestartTest {
    @Test
    fun restartKeepsDataAndSessions() = stackTest { ann ->
        val account = ann.auth.me()
        val shelf = ItemPlace.OnShelf(ann.library.getLibrary().shelves.single().id)
        val cover = ann.books.uploadCover(stripes(40, Color.GREEN to 30).encode("png"), "image/png")
        val manual = ann.books.createManual(ManualBookRequest("Mine", coverKey = cover.key))
        val fox = ann.books.lookup(FOX_ISBN)
        val item = ann.library.addItem(manual.id, ItemTarget(shelf, 0)).itemId
        ann.library.addRead(item, ReadRequest("2020", 32, "Good."))
        ann.library.addItem(fox.id, ItemTarget(ItemPlace.Cart, 0))
        val library = ann.library.getLibrary()

        RawBrowser(this).use { browser ->
            browser.signIn("ann")
            val image = browser.get(cover.coverUrl).body()

            stop()
            start()

            assertEquals(200, browser.get("/api/v1/auth/me").statusCode())
            assertContentEquals(image, browser.get(cover.coverUrl).body())
        }
        val again = client()
        assertEquals(account, again.auth.login(LoginRequest("ann", PASSWORD)))
        assertEquals(library, again.library.getLibrary())
        assertEquals(manual.copy(title = "New title", cover = null), again.books.updateManual(manual.id, ManualBookRequest("New title")))
    }
}
