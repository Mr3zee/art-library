package io.github.mr3zee.artlibrary.federation.remote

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
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.invoke
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.client.GrpcClient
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
}

/** The real network. Each call resolves the endpoint again and has its own connection. */
internal class SignedInstanceCalls(
    private val signer: RequestSigner,
    private val resolver: EndpointResolver,
    private val clients: FederationClients,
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

    private suspend fun <T> call(to: Destination, call: suspend (GrpcClient) -> T): T = try {
        withTimeout(TIME) { callEndpoints(to, call) }
    } catch (e: TimeoutCancellationException) {
        throw CallFailure(isSigned = false, GrpcStatusCode.UNAVAILABLE, cause = e)
    }

    /** Tries the addresses in their order. Each changing call is idempotent, so a second try is safe. */
    private suspend fun <T> callEndpoints(to: Destination, call: suspend (GrpcClient) -> T): T {
        var failure = CallFailure(isSigned = false, GrpcStatusCode.UNAVAILABLE)
        for (endpoint in to.endpoints) {
            val addresses = try {
                resolver.resolve(endpoint.host, endpoint.port)
            } catch (e: EndpointException) {
                failure = CallFailure(isSigned = false, GrpcStatusCode.UNAVAILABLE, cause = e)
                continue
            }
            for (address in addresses) {
                val client = clients.create(address)
                try {
                    return signer.call(to.domain, to.key) { call(client) }
                } catch (e: FederationCallException) {
                    failure = CallFailure(e.isSigned, e.code, e.reason, e.retryAfter, e.hasUnknownKey, e)
                    // Without a connection, another address can work. Each other answer comes from the instance or its proxy.
                    if (e.isSigned || e.code != GrpcStatusCode.UNAVAILABLE) throw failure
                } finally {
                    client.shutdownNow()
                }
            }
        }
        throw failure
    }

    private companion object {
        val TIME = 25.seconds
    }
}
