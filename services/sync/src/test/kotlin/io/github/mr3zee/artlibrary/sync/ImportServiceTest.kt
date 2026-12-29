package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.common.tablesWith
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.sync.grpc.toProto
import io.github.mr3zee.artlibrary.sync.file.FileLimits
import io.github.mr3zee.artlibrary.sync.v1.BookFacts as ProtoBookFacts
import io.github.mr3zee.artlibrary.sync.v1.DeleteAccountDataRequest
import io.github.mr3zee.artlibrary.sync.v1.DeliverBooksRequest
import io.github.mr3zee.artlibrary.sync.v1.EntryChange as ProtoEntryChange
import io.github.mr3zee.artlibrary.sync.v1.EntryState as ProtoEntryState
import io.github.mr3zee.artlibrary.sync.v1.FactMark as ProtoFactMark
import io.github.mr3zee.artlibrary.sync.v1.FileProblem as ProtoFileProblem
import io.github.mr3zee.artlibrary.sync.v1.GetRunRequest
import io.github.mr3zee.artlibrary.sync.v1.GetRunResponse
import io.github.mr3zee.artlibrary.sync.v1.ImportFileRequest
import io.github.mr3zee.artlibrary.sync.v1.ImportFileResponse
import io.github.mr3zee.artlibrary.sync.v1.ImportRun as ProtoImportRun
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.github.mr3zee.artlibrary.sync.v1.ImportedRead as ProtoImportedRead
import io.github.mr3zee.artlibrary.sync.v1.ListRunsRequest
import io.github.mr3zee.artlibrary.sync.v1.OriginalValues as ProtoOriginalValues
import io.github.mr3zee.artlibrary.sync.v1.ReadEntriesRequest
import io.github.mr3zee.artlibrary.sync.v1.RunEntry
import io.github.mr3zee.artlibrary.sync.v1.RunResult as ProtoRunResult
import io.github.mr3zee.artlibrary.sync.v1.SourceKind as ProtoSourceKind
import io.github.mr3zee.artlibrary.sync.v1.SourceShelf as ProtoSourceShelf
import io.github.mr3zee.artlibrary.sync.v1.SuggestedPlace as ProtoSuggestedPlace
import io.github.mr3zee.artlibrary.sync.v1.invoke
import io.github.mr3zee.artlibrary.sync.v1.presence
import io.opentelemetry.api.OpenTelemetry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.withService
import org.junit.jupiter.api.AfterAll

/** The contract of `imports.proto`, with the real service, its database, and the real library service. */
class ImportServiceTest {
    companion object {
        private val library = LibraryForTest()
        private val database = TestPostgres.createDatabase("sync")
        private val sync = startSync(
            SyncConfig(GrpcServiceConfig(LOOPBACK, port = 0, database), library.address, FileLimits(maxRows = 500)), OpenTelemetry.noop(),
        )
        private val client = grpcClient("$LOOPBACK:${sync.port}", OpenTelemetry.noop())
        private val service = client.withService<ImportService>()

        @AfterAll
        @JvmStatic
        fun stop() = closeAll(listOf(library, sync, AutoCloseable { client.shutdownNow() }))
    }

    private suspend fun import(account: Uuid, bytes: ByteArray, kind: ProtoSourceKind = ProtoSourceKind.GOODREADS): ImportFileResponse =
        service.importFile(ImportFileRequest {
            accountId = account.toString()
            source = kind
            file = ByteString(bytes)
        })

    private suspend fun importRun(account: Uuid, bytes: ByteArray): ProtoImportRun = assertIs<ImportFileResponse.Result.Run>(import(account, bytes).result).value

    private suspend fun runs(account: Uuid): List<ProtoImportRun> = service.listRuns(ListRunsRequest { accountId = account.toString() }).runs

    private suspend fun deliver(account: Uuid, kind: ProtoSourceKind = ProtoSourceKind.GOODREADS) = service.deliverBooks(DeliverBooksRequest {
        accountId = account.toString()
        source = kind
    })

    private suspend fun run(account: Uuid, id: String): Pair<ProtoImportRun, List<RunEntry>> {
        val parts = service.getRun(GetRunRequest {
            accountId = account.toString()
            runId = id
        }).toList().map { it.part }
        return assertIs<GetRunResponse.Part.Run>(parts.first()).value to parts.drop(1).map { assertIs<GetRunResponse.Part.Entry>(it).value }
    }

    private suspend fun entries(account: Uuid) = service.readEntries(ReadEntriesRequest { accountId = account.toString() }).toList()

    private suspend fun assertStatus(code: GrpcStatusCode, call: suspend () -> Unit) {
        assertEquals(code, assertFailsWith<GrpcStatusException> { call() }.status.statusCode)
    }

    @Test
    fun aFileBecomesARunWithEntriesAndADelivery() = runBlocking {
        val account = library.register("service-owner")
        val run = importRun(account, testFile("goodreads.csv"))
        assertEquals(listOf(3, 0, 0), listOf(run.new, run.changed, run.equal))
        assertEquals(listOf(run), runs(account))
        val (sameRun, entries) = run(account, run.id)
        assertEquals(run, sameRun)
        assertEquals(listOf("101", "102", "103"), entries.map { it.entry.sourceKey })
        assertEquals(setOf<ProtoEntryState>(ProtoEntryState.MATCHING), entries.map { it.entry.state }.toSet())
        assertEquals(setOf<ProtoEntryChange>(ProtoEntryChange.NEW), entries.map { it.change }.toSet())

        val delivered = deliver(account)
        val inLibrary = library.library.getLibrary(GetLibraryRequest {
            accountId = account.toString()
            wing = Wing.BOOKS
        }).deliveries.single()
        assertEquals(listOf(inLibrary.id) to 0, delivered.deliveryIds to delivered.waiting)
        val after = run(account, run.id).second.map { it.entry }
        assertEquals(listOf<ProtoEntryState>(ProtoEntryState.IN_CRATE, ProtoEntryState.IN_CRATE, ProtoEntryState.MATCHING), after.map { it.state })
        assertEquals(inLibrary.lines.map { it.id }, after.filter { it.presence.hasLineId }.map { it.lineId })
        assertEquals(listOf(true, true, false), after.map { it.presence.hasDeliveryId && it.deliveryId == inLibrary.id })
    }

    /** The owner gets each value back, also the ones that nobody else can see. */
    @Test
    fun anEntryHasTheValuesOfTheFile() = runBlocking {
        val account = library.register("service-values")
        val facts = run(account, importRun(account, testFile("goodreads.csv")).id).second.map { it.entry.facts }
        val expected = ProtoBookFacts {
            title = "The Glass Orchard (Orchard, #1)"
            authors = listOf("Ida Fenn", "Tom Reed", "Ana Vale")
            publisher = "Plum Press"
            pages = 312
            year = 2015
            originalYear = 1998
            binding = "Paperback"
            isbn = "9780000000019"
            place = ProtoSuggestedPlace.SHELF
            status = BuiltInStatus.FINISHED
            format = BookFormat.PAPER
            shelves = listOf("favorites" to 3, "poetry" to 1).map { (shelf, number) ->
                ProtoSourceShelf {
                    name = shelf
                    position = number
                }
            }
            reads = listOf(ProtoImportedRead {
                date = "2020-10-25"
                ratingQuarters = checkNotNull(ratingOfStars("4").rating).quarters
                review = "A fine book.\n\nI said \"yes\", twice."
            })
            privateNotes = "Bought in the old shop."
            readCount = 1
            original = ProtoOriginalValues {
                isbn10 = "0000000019"
                isbn13 = "9780000000019"
                stars = "4"
                dateRead = "2020/10/25"
                exclusiveShelf = "read"
            }
        }
        assertEquals(expected, facts.first())
        // A missing value is absent and not empty.
        val presence = facts[1].presence
        assertEquals(
            List(5) { false }, listOf(presence.hasPublisher, presence.hasPages, presence.hasStatus, presence.hasOpinionReview, presence.hasPrivateNotes),
        )
    }

    /** The other tests have no entry with all values. */
    @Test
    fun theMessageHasEachValueOfTheModel() {
        val full = factsForTest().single { it.privateNotes == "Notes" }
        val entry = ImportEntry(Uuid.random(), "7", full, newFacts = full.copy(privateNotes = "New"), EntryState.PLACED, Load("key", Uuid.random(), Uuid.random()))
            .toProto(SourceKind.GOODREADS)
        assertEquals("New", entry.newFacts.privateNotes)
        assertEquals("Notes", entry.facts.privateNotes)
        assertEquals("Opinion" to 17, entry.facts.opinionReview to entry.facts.opinionRatingQuarters)
        assertEquals("group", entry.facts.statusGroup)
        assertEquals(listOf("Review 😀\n\nEnd", null, "", null), entry.facts.reads.map { if (it.presence.hasReview) it.review else null })
        assertEquals(listOf("2020-10-25", "2019-03", "2018", null), entry.facts.reads.map { if (it.presence.hasDate) it.date else null })
        assertEquals(ProtoFactMark.entries.size - 1, entry.facts.marks.toSet().size)
    }

    @Test
    fun theSameFileAgainIsARunWithoutEntries() = runBlocking {
        val account = library.register("service-again")
        val first = importRun(account, testFile("goodreads.csv"))
        val again = importRun(account, testFile("goodreads.csv"))
        assertEquals<ProtoRunResult>(ProtoRunResult.SAME_FILE, again.result)
        assertEquals(listOf(again.id, first.id), runs(account).map { it.id })
        assertEquals(0, run(account, again.id).second.size)
    }

    @Test
    fun aRefusedFileHasItsReason() = runBlocking {
        val account = library.register("service-refused")
        assertEquals<ImportFileResponse.Result?>(ImportFileResponse.Result.Problem(ProtoFileProblem.OTHER_FORMAT), import(account, "x".toByteArray()).result)
        // The limit of this instance.
        val large = "Book Id,Title,Exclusive Shelf" + (1..501).joinToString("") { "\n$it,A,read" }
        assertEquals<ImportFileResponse.Result?>(ImportFileResponse.Result.Problem(ProtoFileProblem.TOO_LARGE), import(account, large.toByteArray()).result)
        assertEquals(emptyList(), runs(account))
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { import(account, testFile("goodreads.csv"), ProtoSourceKind.UNSPECIFIED) }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { deliver(account, ProtoSourceKind.UNSPECIFIED) }
    }

    /** The rules at the top of the contract, for each call. */
    @Test
    fun onlyTheOwnerReachesTheImports() = runBlocking {
        val owner = library.register("service-private")
        val run = importRun(owner, testFile("goodreads.csv"))
        val other = library.register("service-other")
        assertStatus(GrpcStatusCode.NOT_FOUND) { run(other, run.id) }
        assertEquals(emptyList(), runs(other))
        assertEquals(0, deliver(other).deliveryIds.size)
        assertEquals(0 to run.new, entries(other).size to entries(owner).size)

        val withoutRoom = library.register("service-no-room", opensBooks = false)
        for (account in listOf(Uuid.random(), withoutRoom)) {
            assertStatus(GrpcStatusCode.NOT_FOUND) { import(account, testFile("goodreads.csv")) }
            assertStatus(GrpcStatusCode.NOT_FOUND) { runs(account) }
            assertStatus(GrpcStatusCode.NOT_FOUND) { run(account, run.id) }
            assertStatus(GrpcStatusCode.NOT_FOUND) { deliver(account) }
            assertStatus(GrpcStatusCode.NOT_FOUND) { entries(account) }
        }
        for (id in listOf("", "x", Uuid.random().toString())) assertStatus(GrpcStatusCode.NOT_FOUND) { run(owner, id) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { service.listRuns(ListRunsRequest { accountId = "x" }) }
        assertEquals(listOf(run), runs(owner))
    }

    @Test
    fun withoutTheLibraryNothingIsReadOrStored() = runBlocking {
        val account = library.register("service-alone")
        val alone = startSync(SyncConfig(GrpcServiceConfig(LOOPBACK, port = 0, database), "$LOOPBACK:1"), OpenTelemetry.noop())
        val aloneClient = grpcClient("$LOOPBACK:${alone.port}", OpenTelemetry.noop())
        try {
            assertStatus(GrpcStatusCode.UNAVAILABLE) {
                aloneClient.withService<ImportService>().importFile(ImportFileRequest {
                    accountId = account.toString()
                    source = ProtoSourceKind.GOODREADS
                    file = ByteString(testFile("goodreads.csv"))
                })
            }
        } finally {
            closeAll(listOf(alone, AutoCloseable { aloneClient.shutdownNow() }))
        }
        assertEquals(emptyList(), runs(account))
    }

    @Test
    fun theDeletionOfAnAccountLeavesOnlyItsIdForADay() = runBlocking {
        val account = library.register("service-deleted")
        importRun(account, testFile("goodreads.csv"))
        deliver(account)
        assertEquals(listOf("source"), database.tablesWith(account.toString()))
        assertEquals(listOf("entry_facts"), database.tablesWith("Bought in the old shop."))
        repeat(2) { service.deleteAccountData(DeleteAccountDataRequest { accountId = account.toString() }) }
        assertEquals(listOf("deleted_account"), database.tablesWith(account.toString()))
        // `library` still knows the account here, as in a call that asked before the deletion.
        assertStatus(GrpcStatusCode.NOT_FOUND) { import(account, testFile("goodreads.csv")) }
        assertEquals(listOf("deleted_account"), database.tablesWith(account.toString()))
    }
}
