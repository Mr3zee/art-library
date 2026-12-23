package io.github.mr3zee.artlibrary.common

import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosed
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/** `artlibrary.friends.v1` uses message types of `artlibrary.federation.v1`. The test sends both over a connection. */
class FriendsContractTest {
    private class OneRoom : VisitService {
        override suspend fun readFriendLibrary(message: ReadFriendLibraryRequest) = ReadFriendLibraryResponse {
            result = if (message.from is ReadFriendLibraryRequest.From.KnownVersion) {
                ReadFriendLibraryResponse.Result.Closed(RoomClosed { reason = RoomClosedReason.PAUSED })
            } else {
                ReadFriendLibraryResponse.Result.Page(FriendLibraryPage { library = SharedLibraryHeader { itemCount = 3 } })
            }
        }

        override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow {
            val isSmall = message.presence.hasSize && message.size == SharedCoverSize.SMALL
            emit(ReadFriendCoverResponse { part = ReadFriendCoverResponse.Part.Header(SharedCoverHeader { fallback = isSmall }) })
        }
    }

    @Test
    fun sendsTypesOfBothPackages() {
        val telemetry = OpenTelemetry.noop()
        val server = grpcServer(LOOPBACK, 0, telemetry) {
            services { registerService<VisitService> { OneRoom() } }
        }.start()
        val client = grpcClient("$LOOPBACK:${server.port}", telemetry)
        try {
            runBlocking {
                val visits = client.withService<VisitService>()
                val room = visits.readFriendLibrary(ReadFriendLibraryRequest { friendId = "f" }).result
                assertEquals(3, assertIs<ReadFriendLibraryResponse.Result.Page>(room).value.library.itemCount)

                val known = ReadFriendLibraryRequest { from = ReadFriendLibraryRequest.From.KnownVersion(ByteString(1)) }
                val closed = assertIs<ReadFriendLibraryResponse.Result.Closed>(visits.readFriendLibrary(known).result)
                assertEquals(RoomClosedReason.PAUSED, closed.value.reason)

                val cover = visits.readFriendCover(ReadFriendCoverRequest { size = SharedCoverSize.SMALL }).toList().single().part
                assertTrue(assertIs<ReadFriendCoverResponse.Part.Header>(cover).value.fallback)
            }
        } finally {
            client.shutdownNow()
            server.shutdownNow()
        }
    }
}
