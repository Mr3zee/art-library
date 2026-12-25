package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedMedia
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedRoom
import io.github.mr3zee.artlibrary.api.friends.VisitedSeason
import io.github.mr3zee.artlibrary.api.friends.VisitedShelf
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.VisitLimits
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.coroutines.test.runTest
import kotlin.time.Clock
import kotlin.time.Instant

/** How the client puts the pages of a visit together. The other instance can be hostile, and the gateway stores nothing about a visit. */
class VisitApiTest {
    /** Gives [answers] one after the other. */
    private class Pages(private vararg val answers: () -> VisitPage) : VisitApi {
        val requests = mutableListOf<String>()

        private fun answer(request: String): VisitPage {
            requests += request
            return answers[requests.size - 1]()
        }

        override suspend fun firstPage(friendId: String, wing: Wing, knownVersion: String?) = answer("first $knownVersion")
        override suspend fun nextPage(friendId: String, wing: Wing, page: String) = answer("next $page")
        override suspend fun copyCover(friendId: String, itemId: String) = error("No cover.")
    }

    private fun item(id: String, status: StatusRef? = null, reads: Int = 0) =
        VisitedItem(id, VisitedEdition(id), status, reads = List(reads) { VisitedRead(ratingQuarters = 4) })

    private fun room(vararg shelves: Int, cart: Int? = null) = VisitedRoom(
        "Kim", listOf(Wing.BOOKS), shelves.mapIndexed { index, count -> VisitedShelf("s$index", "Shelf", count) }, cart, shelves.sum() + (cart ?: 0),
        listOf(CustomStatus("c", "Lent", "#112233")),
    )

    private fun fail(code: ApiErrorCode): Nothing = throw GatewayException(code.name, 409, ApiError(code, code.name))
    private val changed: () -> VisitPage = { fail(ApiErrorCode.FRIEND_LIBRARY_CHANGED) }

    @Test
    fun putsThePagesTogether() = runTest {
        val api = Pages(
            { VisitPage("v", room(1, 0, 2, cart = 1), items = listOf(item("1"), item("2", reads = 2)), nextPage = "p1") },
            { VisitPage("v", firstItem = 2, continuedReads = List(3) { VisitedRead(ratingQuarters = 8) }, nextPage = "p2") },
            { VisitPage("v", firstItem = 2, continuedReads = List(1) { VisitedRead(ratingQuarters = 12) }, items = listOf(item("3"), item("4"))) },
        )
        val pages = mutableListOf<Int>()
        val library = assertNotNull(api.visit("f") { pages += it.page.firstItem }.library)
        assertEquals(listOf("first null", "next p1", "next p2"), api.requests)
        assertEquals(listOf(0, 2, 2), pages)
        assertEquals(listOf(listOf("1"), emptyList(), listOf("2", "3")), library.shelves.map { it.itemIds })
        assertEquals(listOf("4"), library.cart)
        assertEquals(listOf(4, 4, 8, 8, 8, 12), library.items[1].reads.map { it.ratingQuarters })
    }

    /** The room is usable before the last page, and the later pages only add books. */
    @Test
    fun givesTheRoomSoFar() = runTest {
        val api = Pages(
            { VisitPage("v", room(2, 2, 1, cart = 1), items = listOf(item("1", reads = 1), item("2")), nextPage = "p1") },
            { VisitPage("v", firstItem = 2, continuedReads = listOf(VisitedRead(ratingQuarters = 8)), items = listOf(item("3")), nextPage = "p2") },
            { VisitPage("v", firstItem = 3, items = listOf(item("4"), item("5")), nextPage = "p3") },
            { VisitPage("v", firstItem = 5, items = listOf(item("6"))) },
        )
        val clock = object : Clock {
            var seconds = 0L
            override fun now() = Instant.fromEpochSeconds(seconds++)
        }
        val steps = mutableListOf<VisitStep>()
        val parts = mutableListOf<VisitPart>()
        api.visit("f", clock = clock) {
            steps += it
            parts += assertNotNull(it.part())
        }
        // The last item of a page can get more reads, so it comes with the next page.
        assertEquals(
            listOf(
                listOf(listOf("1")), listOf(listOf("1", "2"), listOf()), listOf(listOf("1", "2"), listOf("3", "4"), listOf()),
                listOf(listOf("1", "2"), listOf("3", "4"), listOf("5")),
            ),
            parts.map { part -> part.library.shelves.map { it.itemIds } },
        )
        assertEquals(listOf("s0", "s1", "s2").map { ItemPlace.OnShelf(it) } + null, parts.map { it.growing })
        assertEquals(listOf(emptyList(), emptyList(), emptyList(), listOf("6")), parts.map { it.library.cart })
        assertEquals(1, parts[1].library.items[1].reads.size)
        assertEquals(listOf(1, 2, 3, 4), steps.map { it.pages })
        assertEquals(listOf(0L, 1L, 2L, 3L), steps.map { it.sentAt.epochSeconds })
    }

    /** A hostile instance can send any number. */
    @Test
    fun rejectsARoomWithWrongNumbers() = runTest {
        val wrong = listOf(1 to 3, -1 to 0, Int.MAX_VALUE to Int.MIN_VALUE).map { (shelf, all) -> room(shelf, 1).copy(itemCount = all) }
        for (room in wrong) {
            val first = { VisitPage("v", room, items = listOf(item("1")), nextPage = "p") }
            var parts = 0
            assertFailsWith<GatewayException> { Pages(first, first, first).visit("f") { parts++ } }
            assertEquals(0, parts)
        }
    }

    @Test
    fun startsAgainAfterAChange() = runTest {
        val first = { VisitPage("v", room(2), items = listOf(item("1")), nextPage = "p") }
        val api = Pages(first, changed, { VisitPage("w", room(1), items = listOf(item("3"))) })
        val visit = api.visit("f", "u")
        assertEquals("w" to listOf("3"), visit.version to visit.library?.items?.map { it.id })
        assertEquals(listOf("first u", "next p", "first u"), api.requests)

        // It never stops changing: three starts, and then a clear error.
        val busy = Pages(first, changed, first, changed, changed, first)
        assertEquals(ApiErrorCode.FRIEND_LIBRARY_CHANGED, assertFailsWith<GatewayException> { busy.visit("f") }.error?.code)
        assertEquals(5, busy.requests.size)
        // Another error ends the visit at once.
        val ended = Pages(first, { fail(ApiErrorCode.NOT_FRIENDS) })
        assertEquals(ApiErrorCode.NOT_FRIENDS, assertFailsWith<GatewayException> { ended.visit("f") }.error?.code)
        // The first version is back.
        assertEquals(VisitResponse("u"), Pages(first, changed, { VisitPage("u") }).visit("f", "u"))
    }

    @Test
    fun rejectsPagesThatDoNotFit() = runTest {
        val first = { VisitPage("v", room(3), items = listOf(item("1")), nextPage = "p") }
        val wrong = listOf(
            VisitPage("w", firstItem = 1, items = listOf(item("2"), item("3"))),
            VisitPage("v", firstItem = 0, items = listOf(item("2"), item("3"))),
            VisitPage("v", firstItem = 1, nextPage = "p"),
            VisitPage("v", firstItem = 1, items = listOf(item("2"))),
        )
        for (page in wrong) {
            val api = Pages(first, { page }, first, { page }, first, { page })
            assertFailsWith<GatewayException> { api.visit("f") }
            assertEquals(6, api.requests.size)
        }
    }

    /** An item with an unknown kind counts for the structure only. The room has no gap for it, and no number tells of it. */
    @Test
    fun removesItemsWithAnUnknownKind() = runTest {
        val api = Pages(
            { VisitPage("v", room(3, 2, cart = 1), items = listOf(item("1")), unknownItems = listOf(1), nextPage = "p1") },
            // More reads of the unknown item, and then one more item at the end of each shelf.
            { VisitPage("v", firstItem = 2, continuedReads = listOf(VisitedRead(ratingQuarters = 8)), items = listOf(item("2")), nextPage = "p2") },
            { VisitPage("v", firstItem = 3, unknownItems = listOf(0), nextPage = "p3") },
            { VisitPage("v", firstItem = 4, items = listOf(item("3")), unknownItems = listOf(1)) },
        )
        val steps = mutableListOf<Pair<Int, Int>>()
        val library = assertNotNull(api.visit("f") { steps += it.books to it.bookCount }.library)
        assertEquals(listOf(listOf("1", "2"), listOf("3")), library.shelves.map { it.itemIds })
        assertEquals(emptyList(), library.cart)
        assertEquals(listOf("1", "2", "3"), library.items.map { it.id })
        assertTrue(library.items.all { it.reads.isEmpty() })
        assertEquals(listOf(1 to 5, 2 to 5, 2 to 4, 3 to 3), steps)
    }

    @Test
    fun rejectsAWrongPlaceOfAnUnknownItem() = runTest {
        for (places in listOf(listOf(-1), listOf(2), listOf(0, 0))) {
            val first = { VisitPage("v", room(1 + places.size), items = listOf(item("1")), unknownItems = places) }
            assertFailsWith<GatewayException>("$places") { Pages(first, first, first).visit("f") }
        }
    }

    /** Each page is valid, and none is the last one. */
    private class EndlessPages(private val itemCount: Int, private val content: (page: Int) -> List<VisitedItem>) : VisitApi {
        var pages = 0
        private var items = 0

        private fun page(room: VisitedRoom?): VisitPage {
            val content = content(pages++)
            return VisitPage("v", room, firstItem = items, items = content, nextPage = "p").also { items += content.size }
        }

        override suspend fun firstPage(friendId: String, wing: Wing, knownVersion: String?) =
            page(VisitedRoom("Kim", listOf(Wing.BOOKS), listOf(VisitedShelf("s", "Shelf", itemCount)), itemCount = itemCount))

        override suspend fun nextPage(friendId: String, wing: Wing, page: String) = page(room = null)
        override suspend fun copyCover(friendId: String, itemId: String) = error("No cover.")
    }

    private suspend fun assertTooLarge(api: VisitApi) =
        assertEquals(ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE, assertFailsWith<GatewayException> { api.visit("f") }.error?.code)

    /** The visit doesn't start again: the other instance does the same each time. */
    @Test
    fun aVisitWithoutAnEndFails() = runTest {
        val small = EndlessPages(200_000) { listOf(item("$it")) }
        assertTooLarge(small)
        assertEquals(VisitLimits.FREE_PAGES + 1, small.pages)

        val review = "x".repeat(10_000)
        val large = EndlessPages(1_000) { page -> listOf(VisitedItem("$page", VisitedEdition(""), reads = List(100) { VisitedRead(review = review) })) }
        assertTooLarge(large)
        assertEquals((VisitLimits.maxSize(1_000) / 1_005_000).toInt() + 1, large.pages)

        // The review of an opinion counts too.
        val opinions = EndlessPages(200_000) { page -> List(100) { VisitedItem("$page-$it", VisitedEdition(""), opinion = VisitedOpinion(review = review)) } }
        assertTooLarge(opinions)
        assertTrue(opinions.pages in 95..105, "${opinions.pages}")
    }

    /** Each new text and list of a film, a series, and a game counts. Without it, a visit with only such facts has no end. */
    @Test
    fun theFactsOfOtherKindsCountForTheSize() = runTest {
        val name = "x".repeat(100)
        val seasons = List(150) { Season(it, name) }
        val cases = mapOf(
            "names of seasons" to VisitedItem("i", VisitedMedia("", details = RecordDetails.Series(seasons = seasons))),
            "seasons" to VisitedItem("i", VisitedMedia("", details = RecordDetails.Series(seasons = List(300) { Season(it) }))),
            "opinions of seasons" to VisitedItem("i", VisitedMedia("", details = RecordDetails.Series()), seasons = List(150) { VisitedSeason(it, 1, VisitedOpinion(review = name)) }),
            "seen seasons" to VisitedItem("i", VisitedMedia("", details = RecordDetails.Series()), seasons = List(300) { VisitedSeason(it, 1) }),
            "people" to VisitedItem("i", VisitedMedia("", details = RecordDetails.Film(directors = List(150) { name }))),
            "studios" to VisitedItem("i", VisitedMedia("", details = RecordDetails.Game(developers = List(150) { name }))),
            "copies" to VisitedItem("i", VisitedMedia("", details = RecordDetails.Film()), copies = Copies(holdings = List(300) { Holding.Video(VideoMedium.DVD) })),
        )
        for ((case, item) in cases) {
            val pages = EndlessPages(200_000) { page -> List(100) { item.copy(id = "$page-$it") } }
            assertTooLarge(pages)
            // Without the size of the facts, the visit ends after 23 pages, because each one is too small.
            assertTrue(pages.pages in 40..99, "$case: ${pages.pages}")
        }
    }

    /** Only the client sees all pages. The user interface needs different IDs. */
    @Test
    fun removesARepeatedItemAndAnUnknownStatus() = runTest {
        val api = Pages(
            { VisitPage("v", room(2, 1), items = listOf(item("1", StatusRef.Custom("c")), item("2", StatusRef.Custom("x"))), nextPage = "p") },
            { VisitPage("v", firstItem = 2, items = listOf(item("1"))) },
        )
        val library = assertNotNull(api.visit("f").library)
        assertEquals(listOf(listOf("1", "2"), emptyList()), library.shelves.map { it.itemIds })
        assertEquals(listOf(StatusRef.Custom("c"), null), library.items.map { it.status })
    }
}
