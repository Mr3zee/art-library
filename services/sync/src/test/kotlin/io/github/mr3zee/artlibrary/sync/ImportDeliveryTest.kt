package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.Delivery
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineState
import io.github.mr3zee.artlibrary.library.v1.DropDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.uuid.Uuid
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll

class ImportDeliveryInMemoryTest : ImportDeliveryTest(InMemoryImportStore())

class ImportDeliveryInDatabaseTest : ImportDeliveryTest(database.store) {
    companion object {
        private val database = StoreForTest()

        @AfterAll
        @JvmStatic
        fun stopDatabase() = database.close()
    }
}

/** From a file to the list on the porter's trolley, with the real library service. */
abstract class ImportDeliveryTest(private val store: ImportStore) {
    companion object {
        private lateinit var server: LibraryForTest
        private val accounts = AtomicInteger()

        @BeforeAll
        @JvmStatic
        fun start() {
            server = LibraryForTest(maxDeliveryLines = 1_100)
        }

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private lateinit var account: Uuid
    private lateinit var imports: Imports

    private fun test(library: OwnLibrary = GrpcOwnLibrary(server.library), block: suspend () -> Unit) = runBlocking {
        account = server.register("delivery-${accounts.incrementAndGet()}")
        imports = Imports(library, store)
        block()
    }

    private suspend fun deliveries(): List<Delivery> = server.library.getLibrary(GetLibraryRequest {
        accountId = account.toString()
        wing = Wing.BOOKS
    }).deliveries

    private suspend fun entries(): Map<String, ImportEntry> = checkNotNull(imports.source(account, SourceKind.GOODREADS)).entries

    private suspend fun deliver() = imports.deliver(account, SourceKind.GOODREADS)

    /** @param books the ID of each book at the source, and its ISBN */
    private suspend fun importBooks(books: Map<Int, String>) {
        val rows = books.entries.joinToString("\n") { (id, isbn) -> "$id,Book $id,$isbn,read" }
        imports.importGoodreads(account, "Book Id,Title,ISBN13,Exclusive Shelf\n$rows".toByteArray())
    }

    private fun isbn(number: Int): String {
        val body = "978" + number.toString().padStart(9, '0')
        val sum = body.withIndex().sumOf { (index, digit) -> digit.digitToInt() * if (index % 2 == 0) 1 else 3 }
        return body + (10 - sum % 10) % 10
    }

    private fun books(numbers: IntRange) = numbers.associateWith(::isbn)

    @Test
    fun aFileBecomesADelivery() = test {
        imports.importGoodreads(account, testFile("goodreads.csv"))
        val result = deliver()

        val delivery = deliveries().single()
        assertEquals(DeliveryResult(listOf(Uuid.parse(delivery.id)), waiting = 0), result)
        assertEquals(listOf("9780000000019", "9780000000026"), delivery.lines.map { it.text })
        assertEquals(setOf<DeliveryLineState>(DeliveryLineState.OPEN), delivery.lines.map { it.state }.toSet())
        // The third book has no ISBN, so it stays in the run.
        val entries = entries()
        assertEquals(listOf(EntryState.IN_CRATE, EntryState.IN_CRATE, EntryState.MATCHING), entries.values.map { it.state })
        assertEquals(delivery.lines.map { it.id } + null, entries.values.map { it.load?.lineId?.toString() })
        // The facts that the library doesn't have yet stay in the entry.
        assertEquals("Bought in the old shop.", entries.getValue("101").facts.privateNotes)
    }

    @Test
    fun aSecondImportDeliversOnlyTheNewBooks() = test {
        importBooks(books(1..2))
        deliver()
        assertEquals(DeliveryResult(emptyList(), waiting = 0), deliver())
        importBooks(books(1..2))
        assertEquals(DeliveryResult(emptyList(), waiting = 0), deliver())
        importBooks(books(1..3))
        deliver()
        assertEquals(listOf(listOf(isbn(1), isbn(2)), listOf(isbn(3))), deliveries().map { delivery -> delivery.lines.map { it.text } })
    }

    @Test
    fun aBookThatGetsAnIsbnLaterIsDelivered() = test {
        importBooks(mapOf(1 to ""))
        assertEquals(0, deliver().deliveryIds.size)
        importBooks(books(1..1))
        assertEquals(1, deliver().deliveryIds.size)
        assertEquals(EntryState.IN_CRATE, entries().getValue("1").state)
    }

    @Test
    fun twoEntriesWithOneIsbnHaveALineEach() = test {
        importBooks(mapOf(1 to isbn(1), 2 to isbn(1)))
        deliver()
        assertEquals(deliveries().single().lines.map { it.id }, entries().values.map { it.load?.lineId.toString() })
    }

    @Test
    fun aLargeFileFillsSeveralDeliveriesAndTheRestWaits() = test {
        importBooks(books(1..1_201))
        // The third delivery has 201 lines, and only 100 fit.
        assertEquals(201, deliver().waiting)
        assertEquals(listOf(LibraryLimits.MAX_LINES_OF_LIST, LibraryLimits.MAX_LINES_OF_LIST), deliveries().map { it.lines.size })
        assertEquals(201, entries().values.count { it.state == EntryState.MATCHING })

        val first = deliveries().first()
        server.library.dropDeliveryLines(DropDeliveryLinesRequest {
            accountId = account.toString()
            deliveryId = first.id
            lineIds = first.lines.map { it.id }
        })
        assertEquals(0, deliver().waiting)
        assertEquals(setOf(EntryState.IN_CRATE), entries().values.map { it.state }.toSet())
    }

    /** The library makes the delivery, and the answer doesn't arrive. */
    private class LostAnswers(private val library: OwnLibrary, var isBroken: Boolean = true) : OwnLibrary by library {
        override suspend fun createDelivery(accountId: Uuid, key: String, isbns: List<Isbn13>): CreatedDelivery? =
            library.createDelivery(accountId, key, isbns).also { if (isBroken) throw IOException("No answer") }
    }

    @Test
    fun aLostAnswerMakesNoSecondDelivery() {
        val library = LostAnswers(GrpcOwnLibrary(server.library))
        test(library) {
            importBooks(books(1..3))
            assertFailsWith<IOException> { deliver() }
            assertEquals(setOf(EntryState.MATCHING), entries().values.map { it.state }.toSet())
            library.isBroken = false
            deliver()
            assertEquals(deliveries().single().lines.map { it.id }, entries().values.map { it.load?.lineId.toString() })
        }
    }

    @Test
    fun aBookThatChangedAfterALostAnswerComesWithTheNextDelivery() {
        val library = LostAnswers(GrpcOwnLibrary(server.library))
        test(library) {
            importBooks(books(1..2))
            assertFailsWith<IOException> { deliver() }
            importBooks(mapOf(1 to isbn(1), 2 to isbn(7)))
            library.isBroken = false
            assertEquals(1, deliver().waiting)
            assertNull(entries().getValue("2").load)
            assertEquals(0, deliver().waiting)
            assertEquals(listOf(isbn(7)), deliveries().last().lines.map { it.text })
        }
    }

    @Test
    fun callsAtTheSameTimeMakeOneDelivery() = test {
        importBooks(books(1..3))
        withContext(Dispatchers.Default) { List(8) { async { deliver() } }.awaitAll() }
        assertEquals(1, deliveries().size)
        assertEquals(setOf(EntryState.IN_CRATE), entries().values.map { it.state }.toSet())
    }

    /** The private notes, the review, and the title stay in the import. */
    @Test
    fun theLibraryGetsOnlyTheIsbns() {
        val requests = mutableListOf<CreateDeliveryRequest>()
        val library = object : LibraryService by server.library {
            override suspend fun createDelivery(message: CreateDeliveryRequest) = server.library.createDelivery(message).also { requests += message }
        }
        test(GrpcOwnLibrary(library)) {
            imports.importGoodreads(account, testFile("goodreads.csv"))
            deliver()
            val loadKey = checkNotNull(entries().getValue("101").load).key
            val expected = CreateDeliveryRequest {
                accountId = account.toString()
                wing = Wing.BOOKS
                key = loadKey
                lines = listOf("9780000000019", "9780000000026")
            }
            assertEquals(listOf(expected), requests)
        }
    }
}
