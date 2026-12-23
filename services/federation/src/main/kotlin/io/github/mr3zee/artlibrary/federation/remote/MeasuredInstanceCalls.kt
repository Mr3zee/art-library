package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.common.federation.CallDirection
import io.github.mr3zee.artlibrary.common.federation.CallMetric
import io.github.mr3zee.artlibrary.common.federation.FederationReason
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverResponse
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import kotlin.time.TimeSource
import kotlinx.coroutines.CancellationException
import kotlinx.rpc.grpc.GrpcStatusCode

/** Records the time and the result of each call. The labels never have the [Destination]. */
internal class MeasuredInstanceCalls(private val calls: InstanceCalls, private val metric: CallMetric) : InstanceCalls {
    override suspend fun getCapabilities(to: Destination) = measure("GetCapabilities") { calls.getCapabilities(to) }

    override suspend fun requestFriendship(to: Destination, request: RequestFriendshipRequest) =
        measure("RequestFriendship") { calls.requestFriendship(to, request) }

    override suspend fun confirmFriendship(to: Destination, request: ConfirmFriendshipRequest) =
        measure("ConfirmFriendship") { calls.confirmFriendship(to, request) }

    override suspend fun endFriendship(to: Destination, request: EndFriendshipRequest) =
        measure("EndFriendship") { calls.endFriendship(to, request) }

    override suspend fun <T> readSharedLibrary(
        to: Destination,
        request: ReadSharedLibraryRequest,
        check: (List<ReadSharedLibraryResponse>) -> T,
    ): T = measure("ReadSharedLibrary") { calls.readSharedLibrary(to, request, check) }

    override suspend fun <T> readSharedCover(
        to: Destination,
        request: ReadSharedCoverRequest,
        check: (List<ReadSharedCoverResponse>) -> T,
    ): T = measure("ReadSharedCover") { calls.readSharedCover(to, request, check) }

    private suspend fun <T> measure(method: String, call: suspend () -> T): T {
        val start = TimeSource.Monotonic.markNow()
        fun record(status: GrpcStatusCode, reason: FederationReason? = null) =
            metric.record(CallDirection.OUT, method, status.name, reason, start.elapsedNow())
        return try {
            call().also { record(GrpcStatusCode.OK) }
        } catch (e: CallFailure) {
            record(e.code, e.reason)
            throw e
        } catch (e: CancellationException) {
            record(GrpcStatusCode.CANCELLED)
            throw e
        }
    }
}
