package io.github.mr3zee.artlibrary.sync.grpc

import io.github.mr3zee.artlibrary.sync.ImportResult
import io.github.mr3zee.artlibrary.sync.Imports
import io.github.mr3zee.artlibrary.sync.NoAccountException
import io.github.mr3zee.artlibrary.sync.SourceKind
import io.github.mr3zee.artlibrary.sync.v1.DeleteAccountDataRequest
import io.github.mr3zee.artlibrary.sync.v1.DeleteAccountDataResponse
import io.github.mr3zee.artlibrary.sync.v1.DeliverBooksRequest
import io.github.mr3zee.artlibrary.sync.v1.DeliverBooksResponse
import io.github.mr3zee.artlibrary.sync.v1.GetRunRequest
import io.github.mr3zee.artlibrary.sync.v1.GetRunResponse
import io.github.mr3zee.artlibrary.sync.v1.ImportFileRequest
import io.github.mr3zee.artlibrary.sync.v1.ImportFileResponse
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.github.mr3zee.artlibrary.sync.v1.ListRunsRequest
import io.github.mr3zee.artlibrary.sync.v1.ListRunsResponse
import io.github.mr3zee.artlibrary.sync.v1.ReadEntriesRequest
import io.github.mr3zee.artlibrary.sync.v1.ReadEntriesResponse
import io.github.mr3zee.artlibrary.sync.v1.RunEntry
import io.github.mr3zee.artlibrary.sync.v1.invoke
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** Only converts the messages. [Imports] checks the account in each function. */
internal class ImportServiceImpl(private val imports: Imports) : ImportService {
    override suspend fun importFile(message: ImportFileRequest): ImportFileResponse {
        val account = accountOf(message.accountId)
        val kind = message.source.toCore()
        val file = message.file.toByteArray()
        val imported = when (kind) {
            SourceKind.GOODREADS -> orNotFound { imports.importGoodreads(account, file) }
        }
        return ImportFileResponse {
            result = when (imported) {
                is ImportResult.Done -> ImportFileResponse.Result.Run(imported.run.toProto(kind))
                is ImportResult.Refused -> ImportFileResponse.Result.Problem(imported.problem.toProto())
            }
        }
    }

    override suspend fun listRuns(message: ListRunsRequest): ListRunsResponse {
        val sources = imports.sources(accountOf(message.accountId))
        val newestFirst = sources.flatMap { source -> source.runs.asReversed().map { source.kind to it } }.sortedByDescending { (_, run) -> run.startedAt }
        return ListRunsResponse { runs = newestFirst.map { (kind, run) -> run.toProto(kind) } }
    }

    override fun getRun(message: GetRunRequest): Flow<GetRunResponse> = flow {
        val sources = imports.sources(accountOf(message.accountId))
        val runId = parseId(message.runId, NO_RUN)
        val source = sources.find { source -> source.runs.any { it.id == runId } } ?: throw GrpcStatusCode.NOT_FOUND.asException(NO_RUN)
        val run = source.runs.single { it.id == runId }
        emit(GetRunResponse { part = GetRunResponse.Part.Run(run.toProto(source.kind)) })
        for ((sourceKey, runChange) in run.changes) {
            val runEntry = RunEntry {
                change = runChange.toProto()
                entry = source.entries.getValue(sourceKey).toProto(source.kind)
            }
            emit(GetRunResponse { part = GetRunResponse.Part.Entry(runEntry) })
        }
    }

    override fun readEntries(message: ReadEntriesRequest): Flow<ReadEntriesResponse> = flow {
        for (source in imports.sources(accountOf(message.accountId))) {
            for (next in source.entries.values) emit(ReadEntriesResponse { entry = next.toProto(source.kind) })
        }
    }

    override suspend fun deliverBooks(message: DeliverBooksRequest): DeliverBooksResponse {
        val result = orNotFound { imports.deliver(accountOf(message.accountId), message.source.toCore()) }
        return DeliverBooksResponse {
            deliveryIds = result.deliveryIds.map { it.toString() }
            waiting = result.waiting
        }
    }

    override suspend fun deleteAccountData(message: DeleteAccountDataRequest): DeleteAccountDataResponse {
        imports.deleteAccount(accountOf(message.accountId))
        return DeleteAccountDataResponse {}
    }

    private companion object {
        const val NO_RUN = "This run doesn't exist."

        inline fun <T> orNotFound(call: () -> T): T = try {
            call()
        } catch (e: NoAccountException) {
            throw GrpcStatusCode.NOT_FOUND.asException(e.message)
        }

        fun accountOf(id: String): Uuid = parseId(id, "This account doesn't exist.")
    }
}
