package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.export.ArchiveKey
import io.github.mr3zee.artlibrary.api.export.ArchiveRoom
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.catalog.FOX_ISBN
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.friends.CopyResult
import io.github.mr3zee.artlibrary.client.friends.WishlistCopy
import io.github.mr3zee.artlibrary.client.library
import java.awt.Color
import java.io.ByteArrayOutputStream
import javax.imageio.ImageIO
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json

/** What an export has about other people, and what other people can get of it. */
class ExportPrivacyTest {
    private suspend fun GatewayClient.download(): Map<String, ByteArray> = ByteArrayOutputStream().also { file ->
        export.export(ExportRequest(privateNotes = true)) { file.write(it) }
    }.toByteArray().unzip()

    private fun Map<String, ByteArray>.allText() = values.joinToString("\n") { it.toString(Charsets.ISO_8859_1) }

    private fun Map<String, ByteArray>.books(): ArchiveRoom = Json.decodeFromString(getValue("rooms/books.json").decodeToString())

    /** Olga is the owner, Bob is a friend, and the first account is the administrator. */
    @Test
    fun nobodyElseGetsAnythingAndTheOwnerGetsNothingOfAFriend() = stackTest { administrator ->
        val olga = client().also { it.register("olga") }
        val bob = client().also { it.register("bob") }
        val cover = olga.books.uploadCover(stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png"), "image/png").key
        val book = olga.books.createManual(ManualBookRequest("Olgabook", coverKey = cover)).id
        val shelf = ItemPlace.OnShelf(olga.library.getLibrary().shelves.first().id)
        val item = olga.library.addItem(book, ItemTarget(shelf, 0)).itemId
        olga.library.setPrivateNotes(item, PrivateNotesRequest(PRIVATE_MARKER))
        olga.confirmWhatFriendsSee()
        bob.friends.sendRequest("olga")
        olga.friends.acceptLetter(olga.friends.getFriends().letters.single().id)

        // The administrator and a friend get their own data. Nothing in the request can name another account.
        for (other in listOf(administrator, bob)) {
            val text = other.download().allText()
            assertFalse(PRIVATE_MARKER in text || "olga" in text.lowercase())
        }

        val ofOlga = olga.download()
        assertEquals("covers/$cover.jpg", ofOlga.books().records.single().cover?.file)
        assertTrue(PRIVATE_MARKER in ofOlga.allText())
        assertFalse("bob" in ofOlga.filterKeys { !it.startsWith("covers/") }.allText().lowercase())
    }

    /** P-196: Bob copies a book of Olga to the own wishlist. The picture is in Bob's export, like an own upload. Nothing else shows Olga. */
    @Test
    fun aCopyHasTheCoverAndNothingElseOfTheFriend() = stackTest {
        val olga = client().also { it.register("olga") }
        val bob = client().also { it.register("bob") }
        val coverOfOlga = olga.books.uploadCover(stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png"), "image/png").key
        val book = olga.books.createManual(ManualBookRequest("Lighthouse", coverKey = coverOfOlga)).id
        val shelf = ItemPlace.OnShelf(olga.library.getLibrary().shelves.first().id)
        val item = olga.library.addItem(book, ItemTarget(shelf, 0)).itemId
        olga.library.setPrivateNotes(item, PrivateNotesRequest(PRIVATE_MARKER))
        olga.confirmWhatFriendsSee()
        bob.friends.sendRequest("olga")
        olga.friends.acceptLetter(olga.friends.getFriends().letters.single().id)
        val friend = bob.friends.getFriends().friends.single().id
        val seen = assertNotNull(bob.visits.visit(friend).library).items.single()
        val copy = assertIs<CopyResult.Added>(WishlistCopy(bob.books, bob.library, bob.visits).copy(friend, seen, bob.library.getLibrary()))
        assertFalse(copy.isCoverMissing)

        val files = bob.download()
        val record = files.books().records.single()
        assertEquals("Lighthouse", record.title)
        val picture = assertNotNull(record.cover)
        assertEquals(listOf(picture.file), files.keys.filter { it.startsWith("covers/") })
        val image = ImageIO.read(files.getValue(picture.file).inputStream())
        assertEquals(picture.width to picture.height, image.width to image.height)

        val text = files.keys.joinToString("\n") + files.allText()
        for (ofOlga in listOf(PRIVATE_MARKER, friend, seen.id, item, book, coverOfOlga)) assertFalse(ofOlga in text, ofOlga)
        val withoutPictures = files.keys.joinToString("\n") + files.filterKeys { !it.startsWith("covers/") }.allText()
        assertFalse("olga" in withoutPictures.lowercase())
    }

    /** The other library finds a book of a source with its key. */
    @Test
    fun aBookOfASourceHasItsKey() = stackTest { ann ->
        val shelf = ItemPlace.OnShelf(ann.library.getLibrary().shelves.first().id)
        val fox = ann.books.lookup(FOX_ISBN)
        ann.library.addItem(fox.id, ItemTarget(shelf, 0))
        val files = ann.download()
        val record = files.books().records.single()
        assertFalse(record.typedByHand)
        assertEquals(listOf(ArchiveKey("open_library", fox.sourceKey)), record.keys)
        assertEquals(FOX_ISBN, record.book?.isbn13)
        assertNull(record.cover)
        assertTrue(files.keys.none { it.startsWith("covers/") })
    }
}
