package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.federation.remote.CallFailure
import io.github.mr3zee.artlibrary.federation.remote.Destination
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.FriendshipService
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesRequest
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import io.github.mr3zee.artlibrary.library.v1.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Clock
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.withService

/** The first account becomes the administrator. Before it, the port for other instances answers nobody. */
class FirstAccountTest {
    private val instances = TlsInstances(listOf("a.example"))

    @Test
    fun theFirstAccountOpensThePort(): Unit = instances.Instance("a.example", library = FakeLibrary().apply { hasAccounts = false }).use { instance ->
        runBlocking {
            val key = InstanceKey.generate()
            instance.service.contact.peers.strangers.update(documentOf("b.example", key), Clock.System.now())
            val to = Destination(domain("a.example"), listOf(instance.endpoint), instance.service.key)
            val calls = instances.calls(RequestSigner(domain("b.example")) { key })
            suspend fun assertClosed() {
                val failure = assertFailsWith<CallFailure> { calls.getCapabilities(to) }
                assertEquals(Triple(false, GrpcStatusCode.UNAVAILABLE, null), Triple(failure.isSigned, failure.code, failure.reason))
            }
            assertClosed()
            // A valid signature, no signature, and more calls than the limit of a source: all answers are the same.
            val client = grpcClient("$LOOPBACK:${instance.service.server.externalPort}", OpenTelemetry.noop())
            try {
                repeat(35) {
                    assertStatus(GrpcStatusCode.UNAVAILABLE) { client.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {}) }
                    assertStatus(GrpcStatusCode.UNAVAILABLE) { client.withService<FriendshipService>().endFriendship(EndFriendshipRequest {}) }
                    val library = client.withService<SharedLibraryService>()
                    assertStatus(GrpcStatusCode.UNAVAILABLE) { library.readSharedLibrary(ReadSharedLibraryRequest {}).toList() }
                    // A later page of a visit.
                    val page = ReadSharedLibraryRequest { pageToken = ByteString(ByteArray(104)) }
                    assertStatus(GrpcStatusCode.UNAVAILABLE) { library.readSharedLibrary(page).toList() }
                    assertStatus(GrpcStatusCode.UNAVAILABLE) { library.readSharedCover(ReadSharedCoverRequest {}).toList() }
                }
            } finally {
                client.shutdownNow()
            }
            assertClosed()

            instance.service.library.hasAccounts = true
            withTimeout(10.seconds) {
                while (true) {
                    try {
                        calls.getCapabilities(to)
                        break
                    } catch (e: CallFailure) {
                        assertEquals(GrpcStatusCode.UNAVAILABLE, e.code)
                        delay(100.milliseconds)
                    }
                }
            }
            // It never closes again.
            instance.service.library.hasAccounts = false
            delay(3.seconds)
            assertEquals(listOf("friend-invites"), calls.getCapabilities(to).features)
        }
    }

    /** The setting is in `library` only. */
    @Test
    fun anInstanceAnnouncesTheWingsOfItsLibrary() {
        for ((wings, features) in mapOf<List<Wing>, List<String>>(
            listOf(Wing.BOOKS) to emptyList(),
            listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES) to listOf("wing-video", "wing-games"),
        )) {
            instances.Instance("a.example", library = FakeLibrary().apply { wingsOfInstance = wings }).use { instance ->
                runBlocking {
                    val key = InstanceKey.generate()
                    instance.service.contact.peers.strangers.update(documentOf("b.example", key), Clock.System.now())
                    val to = Destination(domain("a.example"), listOf(instance.endpoint), instance.service.key)
                    val answer = instances.calls(RequestSigner(domain("b.example")) { key }).getCapabilities(to)
                    assertEquals(features, answer.features.filter { it.startsWith("wing-") })
                }
            }
        }
    }

    /** The first request of a new user must not wait for the next question to `library`. */
    @Test
    fun aCallOfAnOwnUserOpensThePort(): Unit = instances.Instance("a.example", library = FakeLibrary().apply { hasAccounts = false }).use { instance ->
        runBlocking {
            val client = grpcClient("$LOOPBACK:${instance.service.server.externalPort}", OpenTelemetry.noop())
            suspend fun call(code: GrpcStatusCode) =
                assertStatus(code) { client.withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {}) }
            try {
                call(GrpcStatusCode.UNAVAILABLE)
                instance.service.person("ann").view()
                call(GrpcStatusCode.UNAUTHENTICATED)
            } finally {
                client.shutdownNow()
            }
        }
    }
}
