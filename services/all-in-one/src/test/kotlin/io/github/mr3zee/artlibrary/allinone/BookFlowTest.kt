package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.catalog.FOX_COVER
import io.github.mr3zee.artlibrary.catalog.FOX_ISBN
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.ShelfBook
import io.github.mr3zee.artlibrary.domain.ShelfSort
import io.github.mr3zee.artlibrary.domain.shelfRating
import io.github.mr3zee.artlibrary.domain.valueOrNull
import java.awt.Color
import java.security.MessageDigest
import java.util.HexFormat
import javax.imageio.ImageIO
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class BookFlowTest {
    private val png = stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png")

    private fun rating(quarters: Int?): Rating? = quarters?.let { Rating.ofQuarters(it).valueOrNull() }

    /** Computes the order as a client does it. */
    private fun Library.order(shelfId: String, sort: ShelfSort): List<String> {
        val books = shelves.single { it.id == shelfId }.itemIds.map { id ->
            val item = items.single { it.id == id }
            val edition = editions.single { it.id == item.recordId }
            ShelfBook(
                itemId = id,
                title = edition.title,
                authors = edition.authors,
                latestReadDate = item.latestRead?.date?.let { PartialDate.parse(it).valueOrNull() },
                shelfRating = shelfRating(item.reads.map { rating(it.ratingQuarters) }, rating(item.opinion?.ratingQuarters)),
                spineColor = checkNotNull(RgbColor.parse("#808080").valueOrNull()),
            )
        }
        return sort.order(books)
    }

    @Test
    fun bookGoesFromLookupToTidyShelf() = stackTest { ann ->
        var library = ann.library.getLibrary()
        val shelf = library.shelves.single().id
        val foxEdition = ann.books.lookup("0-14-032872-6")
        assertEquals(listOf("Roald Dahl"), foxEdition.authors)
        val matildaEdition = ann.books.lookup(MATILDA_ISBN)
        val odysseyEdition = ann.books.search("homer odyssey").single().let {
            ann.books.importBook(ImportBookRequest(it.source, it.sourceKey))
        }
        val (matilda, fox, odyssey) = listOf(matildaEdition, foxEdition, odysseyEdition).map { edition ->
            val added = ann.library.addItem(edition.id, ItemTarget(ItemPlace.OnShelf(shelf), Int.MAX_VALUE))
            library = library.after(added.change)
            added.itemId
        }

        val read = ann.library.addRead(fox, ReadRequest("2020-05", 34, "Clever."))
        library = library.after(read.change)
        library = library.after(ann.library.addRead(odyssey, ReadRequest("2024", 35)).change)
        library = library.after(ann.library.setOpinion(matilda, OpinionRequest(40, "Not finished.")))
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.FINISHED), library.items.single { it.id == fox }.status)

        for ((sort, order) in listOf(
            ShelfSort.TITLE to listOf(fox, matilda, odyssey),
            ShelfSort.RATING to listOf(matilda, odyssey, fox),
        )) {
            assertEquals(order, library.order(shelf, sort))
            library = library.after(ann.library.reorderShelf(shelf, order))
            assertEquals(order, library.shelves.single().itemIds)
        }

        val second = ann.library.createShelf("Second", 1)
        library = library.after(second.change)
        library = library.after(ann.library.moveItem(fox, ItemTarget(ItemPlace.OnShelf(second.shelfId), 0)))
        val ofBook = ApiErrorValues(itemKind = ItemKind.BOOK)
        assertError(409, ApiErrorCode.ITEM_HAS_READS, ApiErrorReason.ITEM_HAS_LINES, ofBook) { ann.library.moveItem(fox, ItemTarget(ItemPlace.Cart, 0)) }
        library = library.after(ann.library.crossOutRead(read.readId))
        library = library.after(ann.library.moveItem(fox, ItemTarget(ItemPlace.Cart, 0)))
        assertNull(library.items.single { it.id == fox }.status)

        fun Library.sorted() = copy(items = items.sortedBy { it.id }, editions = editions.sortedBy { it.id })
        assertEquals(ann.library.getLibrary().sorted(), library.sorted())
    }

    @Test
    fun coverOfManualEditionComesBackThroughTheGateway() = stackTest { ann ->
        val cover = ann.books.uploadCover(png, "image/png")
        assertEquals(50 to 40, cover.width to cover.height)
        val edition = ann.books.createManual(ManualBookRequest("Mine", coverKey = cover.key))
        ann.library.addItem(edition.id, ItemTarget(ItemPlace.Cart, 0))
        assertEquals(cover, ann.library.getLibrary().editions.single().cover)
        assertEquals("/api/v1/covers/${cover.key}", cover.coverUrl)

        RawBrowser(this).use { browser ->
            assertEquals(401, browser.get(cover.coverUrl).statusCode())
            browser.signIn("ann")
            val answer = browser.get(cover.coverUrl)
            assertEquals(200, answer.statusCode())
            assertEquals("image/jpeg", answer.header("Content-Type"))
            assertEquals(answer.body().size.toString(), answer.header("Content-Length"))
            assertEquals("private, max-age=31536000, immutable", answer.header("Cache-Control"))
            assertEquals("nosniff", answer.header("X-Content-Type-Options"))
            val hash = MessageDigest.getInstance("SHA-256").digest(answer.body())
            assertEquals(cover.key, HexFormat.of().formatHex(hash))
            val image = ImageIO.read(answer.body().inputStream())
            assertEquals(50 to 40, image.width to image.height)

            val tag = assertNotNull(answer.header("ETag"))
            val cached = browser.get(cover.coverUrl, "If-None-Match" to tag)
            assertEquals(304, cached.statusCode())
            assertEquals(0, cached.body().size)
            assertEquals(tag, cached.header("ETag"))
            assertEquals("private, max-age=31536000, immutable", cached.header("Cache-Control"))
        }
    }

    @Test
    fun coverHasThreeSizes() = stackTest { ann ->
        val upload = stripes(2_400, Color.RED to 900, Color.BLUE to 700).encode("jpeg")
        val cover = ann.books.uploadCover(upload, "image/jpeg")
        assertEquals(1_333 to 2_000, cover.width to cover.height)
        RawBrowser(this).use { browser ->
            browser.signIn("ann")
            val images = listOf(
                cover.smallUrl to (171 to 256),
                cover.mediumUrl to (512 to 768),
                cover.coverUrl to (1_333 to 2_000),
            ).map { (url, size) ->
                val answer = browser.get(url)
                assertEquals(200, answer.statusCode(), url)
                assertEquals("image/jpeg", answer.header("Content-Type"))
                val image = ImageIO.read(answer.body().inputStream())
                assertEquals(size, image.width to image.height)
                assertContentEquals(answer.body(), browser.get(url).body())
                val tag = assertNotNull(answer.header("ETag"))
                assertEquals(304, browser.get(url, "If-None-Match" to tag).statusCode())
                tag to answer.body()
            }
            assertEquals(3, images.map { it.first }.toSet().size)
            val (small, medium, large) = images.map { it.second }
            assertTrue(small.size < medium.size && medium.size < large.size)
            assertEquals(cover.key, HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(large)))
            assertEquals(400, browser.get("${cover.coverUrl}?size=tiny").statusCode())
        }
    }

    @Test
    fun lookupStoresTheCoverOfTheSource() = stackTest { ann ->
        web.bytes(FOX_COVER, png)
        val cover = assertNotNull(ann.books.lookup(FOX_ISBN).cover)
        val requests = web.requests.size
        assertEquals(cover, ann.books.lookup(FOX_ISBN).cover)
        assertEquals(requests, web.requests.size)
        RawBrowser(this).use { browser ->
            browser.signIn("ann")
            assertEquals(200, browser.get(cover.coverUrl).statusCode())
        }
    }

    @Test
    fun searchStoresNothing() = stackTest { ann ->
        ann.books.lookup(FOX_ISBN)
        assertEquals(1, countEditions())
        val candidate = ann.books.search("matilda").single()
        assertEquals(1, countEditions())
        ann.books.importBook(ImportBookRequest(candidate.source, candidate.sourceKey))
        assertEquals(2, countEditions())
    }

    @Test
    fun secondBrowserReloadsAfterGapInRevisions() = stackTest { laptop ->
        val phone = client()
        phone.auth.login(LoginRequest("ann", PASSWORD))
        val start = phone.library.getLibrary()
        val shelf = start.shelves.single().id
        assertEquals(start, laptop.library.getLibrary())

        laptop.library.createShelf("From the laptop", 1)
        val change = phone.library.renameShelf(shelf, "From the phone")
        assertEquals(ApplyResult.ReloadNeeded, start.with(change))

        val library = phone.library.getLibrary()
        assertEquals(listOf("From the phone", "From the laptop"), library.shelves.map { it.name })
        assertEquals(library.after(phone.library.moveShelf(shelf, 1)), laptop.library.getLibrary())
    }
}
