package io.github.mr3zee.artlibrary.federation.remote

import com.google.protobuf.kotlin.Timestamp
import com.google.protobuf.kotlin.invoke
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.CallAuthorization
import io.github.mr3zee.artlibrary.common.federation.CallKind
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.VerifiedCaller
import io.github.mr3zee.artlibrary.federation.grpc.InstanceWings
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.nowInMicros
import io.github.mr3zee.artlibrary.federation.peers.PeerStore
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipResponse
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipResponse
import io.github.mr3zee.artlibrary.federation.v1.FriendshipService
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesRequest
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesResponse
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipResponse
import io.github.mr3zee.artlibrary.federation.v1.invoke
import java.util.Properties
import kotlin.time.Clock

private val softwareVersion: String by lazy {
    val properties = Properties()
    FriendshipServiceImpl::class.java.getResourceAsStream("/federation.properties").use(properties::load)
    properties.getProperty("version").take(50)
}

internal fun VerifiedCaller.toCaller() = Caller(domain, key)

/**
 * Checks a call before its handler. The messages about a friendship compare the key in the transaction of their change, because the
 * answer depends on the state of the record. A call that isn't in this list fails.
 */
internal class FriendshipAuthorization(private val messages: ReceivedMessages) : CallAuthorization {
    override suspend fun authorize(caller: VerifiedCaller, request: Any) {
        when (request) {
            is GetCapabilitiesRequest, is RequestFriendshipRequest, is ConfirmFriendshipRequest, is EndFriendshipRequest -> Unit
            is ReadSharedLibraryRequest -> messages.authorizeRead(caller.toCaller(), request.friendshipId, request.readerUserName, CallKind.LIBRARY)
            is ReadSharedCoverRequest -> messages.authorizeRead(caller.toCaller(), request.friendshipId, request.readerUserName, CallKind.COVER)
            else -> throw FederationException(FederationError.NOT_FRIENDS)
        }
    }
}

internal class FriendshipServiceImpl(private val messages: ReceivedMessages) : FriendshipService {
    override suspend fun requestFriendship(message: RequestFriendshipRequest): RequestFriendshipResponse {
        messages.request(VerifiedCaller.current().toCaller(), message)
        return RequestFriendshipResponse {}
    }

    override suspend fun confirmFriendship(message: ConfirmFriendshipRequest): ConfirmFriendshipResponse =
        messages.confirm(VerifiedCaller.current().toCaller(), message)

    override suspend fun endFriendship(message: EndFriendshipRequest): EndFriendshipResponse {
        messages.end(VerifiedCaller.current().toCaller(), message)
        return EndFriendshipResponse {}
    }
}

internal class InstanceServiceImpl(
    private val database: ServiceDatabase,
    private val wings: InstanceWings,
    private val clock: Clock,
) : InstanceService {
    override suspend fun getCapabilities(message: GetCapabilitiesRequest): GetCapabilitiesResponse =
        capabilities(VerifiedCaller.current().toCaller())

    suspend fun capabilities(caller: Caller): GetCapabilitiesResponse {
        val now = clock.nowInMicros()
        // A new key without a proof belongs to no friendship yet.
        val isFriend = database.query { PeerStore.hasRecord(caller.domain, listOf(FriendshipState.ACTIVE), now, caller.key) }
        return GetCapabilitiesResponse {
            features = ownFeatures(wings.open)
            if (isFriend) softwareVersion = io.github.mr3zee.artlibrary.federation.remote.softwareVersion
            serverTime = Timestamp {
                seconds = now.epochSeconds
                nanos = now.nanosecondsOfSecond
            }
        }
    }
}
