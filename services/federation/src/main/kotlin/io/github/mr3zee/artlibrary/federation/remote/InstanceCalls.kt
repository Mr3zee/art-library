package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.common.federation.EndpointException
import io.github.mr3zee.artlibrary.common.federation.EndpointResolver
import io.github.mr3zee.artlibrary.common.federation.FederationCallException
import io.github.mr3zee.artlibrary.common.federation.FederationClients
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.FederationReason
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipResponse
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.FriendshipService
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesRequest
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesResponse
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverResponse
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.client.GrpcClient
import kotlinx.rpc.grpc.status
import kotlinx.rpc.withService

/** @property key the key that must sign the answer */
internal class Destination(val domain: FederationDomain, val endpoints: List<PublicEndpoint>, val key: InstancePublicKey)

/**
 * A call of another instance failed.
 *
 * @property isSigned only a signed error can change a record
 * @property code the status of the other instance, or UNAVAILABLE without a connection
 * @property retryAfter the time that the other instance asks for, at most 1 hour
 * @property hasUnknownKey the answer names another key than [Destination.key]
 */
internal class CallFailure(
    val isSigned: Boolean,
    val code: GrpcStatusCode,
    val reason: FederationReason? = null,
    val retryAfter: Duration? = null,
    val hasUnknownKey: Boolean = false,
    cause: Throwable? = null,
) : Exception("The call of another instance failed: $code, $reason, signed: $isSigned", cause)

/** The calls of other instances. Each one throws only a [CallFailure]. A test has its own network. */
internal interface InstanceCalls {
    suspend fun getCapabilities(to: Destination): GetCapabilitiesResponse
    suspend fun requestFriendship(to: Destination, request: RequestFriendshipRequest)
    suspend fun confirmFriendship(to: Destination, request: ConfirmFriendshipRequest): ConfirmFriendshipResponse
    suspend fun endFriendship(to: Destination, request: EndFriendshipRequest)

    /**
     * Runs [check] with the messages after the check of the signature. Their content can still have any value. The memory of the messages
     * counts until the end of [check].
     */
    suspend fun <T> readSharedLibrary(
        to: Destination,
        request: ReadSharedLibraryRequest,
        check: (List<ReadSharedLibraryResponse>) -> T,
    ): T

    suspend fun <T> readSharedCover(to: Destination, request: ReadSharedCoverRequest, check: (List<ReadSharedCoverResponse>) -> T): T
}

/** The real network. Each message resolves the endpoint again and has its own connection. The reads use [connections]. */
internal class SignedInstanceCalls(
    private val signer: RequestSigner,
    private val resolver: EndpointResolver,
    private val clients: FederationClients,
    private val connections: InstanceConnections,
) : InstanceCalls {
    override suspend fun getCapabilities(to: Destination) =
        call(to) { it.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {}) }

    override suspend fun requestFriendship(to: Destination, request: RequestFriendshipRequest) {
        call(to) { it.withService<FriendshipService>().requestFriendship(request) }
    }

    override suspend fun confirmFriendship(to: Destination, request: ConfirmFriendshipRequest) =
        call(to) { it.withService<FriendshipService>().confirmFriendship(request) }

    override suspend fun endFriendship(to: Destination, request: EndFriendshipRequest) {
        call(to) { it.withService<FriendshipService>().endFriendship(request) }
    }

    override suspend fun <T> readSharedLibrary(
        to: Destination,
        request: ReadSharedLibraryRequest,
        check: (List<ReadSharedLibraryResponse>) -> T,
    ): T = call(to, LIBRARY_TIME, isRead = true) { check(it.withService<SharedLibraryService>().readSharedLibrary(request).toList()) }

    override suspend fun <T> readSharedCover(
        to: Destination,
        request: ReadSharedCoverRequest,
        check: (List<ReadSharedCoverResponse>) -> T,
    ): T = call(to, COVER_TIME, isRead = true) { check(it.withService<SharedLibraryService>().readSharedCover(request).toList()) }

    private suspend fun <T> call(
        to: Destination,
        time: Duration = TIME,
        isRead: Boolean = false,
        call: suspend (GrpcClient) -> T,
    ): T = try {
        withTimeout(time) { callEndpoints(to, isRead, call) }
    } catch (e: TimeoutCancellationException) {
        throw CallFailure(isSigned = false, GrpcStatusCode.UNAVAILABLE, cause = e)
    }

    /** Tries the addresses in their order. Each changing call is idempotent, so a second try is safe. */
    private suspend fun <T> callEndpoints(to: Destination, isRead: Boolean, call: suspend (GrpcClient) -> T): T {
        var failure = CallFailure(isSigned = false, GrpcStatusCode.UNAVAILABLE)
        for (endpoint in to.endpoints) {
            val kept = if (isRead) connections.take(to.domain, endpoint) else null
            if (kept != null) {
                var isAnswered = false
                try {
                    return callOne(to, kept.client, call).also { isAnswered = true }
                } catch (e: CallFailure) {
                    isAnswered = e.isSigned
                    if (!e.isConnectionFailure) throw e
                } finally {
                    // Without a signed answer, the connection can be dead, also after a time limit. The next call makes a new one.
                    if (!isAnswered) connections.discard(to.domain, endpoint, kept)
                    connections.giveBack(kept)
                }
            }
            val addresses = try {
                resolver.resolve(endpoint.host, endpoint.port)
            } catch (e: EndpointException) {
                failure = CallFailure(isSigned = false, GrpcStatusCode.UNAVAILABLE, cause = e)
                continue
            }
            for (address in addresses) {
                val connection = connections.Connection(clients.create(address))
                try {
                    val answer = callOne(to, connection.client, call)
                    if (isRead) connections.keep(to.domain, endpoint, connection)
                    return answer
                } catch (e: CallFailure) {
                    failure = e
                    // Without a connection, another address can work. Each other answer comes from the instance or its proxy.
                    if (!e.isConnectionFailure) throw e
                } finally {
                    connections.giveBack(connection)
                }
            }
        }
        throw failure
    }

    private val CallFailure.isConnectionFailure get() = !isSigned && code == GrpcStatusCode.UNAVAILABLE

    private suspend fun <T> callOne(to: Destination, client: GrpcClient, call: suspend (GrpcClient) -> T): T = try {
        signer.call(to.domain, to.key) { call(client) }
    } catch (e: FederationCallException) {
        throw CallFailure(e.isSigned, e.code, e.reason, e.retryAfter, e.hasUnknownKey, e)
    }

    private companion object {
        val TIME = 25.seconds

        // The limits of the contract, and some time for a new connection.
        val LIBRARY_TIME = 31.seconds
        val COVER_TIME = 16.seconds
    }
}
