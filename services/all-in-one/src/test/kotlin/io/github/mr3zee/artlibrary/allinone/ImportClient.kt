package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.sync.v1.DeliverBooksRequest
import io.github.mr3zee.artlibrary.sync.v1.DeliverBooksResponse
import io.github.mr3zee.artlibrary.sync.v1.GetRunRequest
import io.github.mr3zee.artlibrary.sync.v1.GetRunResponse
import io.github.mr3zee.artlibrary.sync.v1.ImportEntry
import io.github.mr3zee.artlibrary.sync.v1.ImportFileRequest
import io.github.mr3zee.artlibrary.sync.v1.ImportFileResponse
import io.github.mr3zee.artlibrary.sync.v1.ImportRun
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.github.mr3zee.artlibrary.sync.v1.SourceKind
import io.github.mr3zee.artlibrary.sync.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlin.test.assertIs
import kotlinx.coroutines.flow.toList
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.withService

/** Calls the imports of one account over gRPC, as the gateway will do. The gateway has no routes for it yet. */
internal class ImportClient(stack: RealStack, private val account: String) : AutoCloseable {
    private val client = grpcClient("$LOOPBACK:${stack.syncPort}", OpenTelemetry.noop())
    private val service = client.withService<ImportService>()

    suspend fun import(vararg rows: String): ImportRun {
        val request = ImportFileRequest {
            accountId = account
            source = SourceKind.GOODREADS
            file = ByteString((listOf(HEADER) + rows).joinToString("\n").encodeToByteArray())
        }
        return assertIs<ImportFileResponse.Result.Run>(service.importFile(request).result).value
    }

    suspend fun entries(run: ImportRun): List<ImportEntry> = service.getRun(GetRunRequest { accountId = account; runId = run.id }).toList()
        .mapNotNull { (it.part as? GetRunResponse.Part.Entry)?.value?.entry }

    suspend fun deliver(): DeliverBooksResponse = service.deliverBooks(DeliverBooksRequest { accountId = account; source = SourceKind.GOODREADS })

    override fun close() {
        client.shutdownNow()
    }

    companion object {
        private const val HEADER = "Book Id,Title,Author,Additional Authors,ISBN,ISBN13,My Rating,Publisher,Binding,Number of Pages,Year Published," +
            "Original Publication Year,Date Read,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies"

        /** A row with a finished read, a review, and private notes. */
        fun row(id: String, title: String, isbn: String = "", review: String = "", notes: String = "", stars: String = "4", publisher: String = "Plum Press") =
            "$id,$title,Ida Fenn,,,$isbn,$stars,$publisher,Paperback,312,2015,1998,2020/10/25,poetry,poetry (#17),read,$review,,$notes,2,1"

        /** A row without a read, on a shelf that the import doesn't know. */
        fun openRow(id: String, title: String, review: String) =
            "$id,$title,Uwe Lindt,,=\"0000000027\",=\"0000000000\",3,,ebook,,,,,,,elsewhere,$review,,,0,0"
    }
}
