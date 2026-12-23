package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.SharedPageStart
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.invoke
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.single
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.withService
import java.io.File
import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.time.Duration.Companion.seconds

class FederationLimitsTest {
    private fun contract(file: String): String =
        File(System.getProperty("federation.contract"), file).readText().replace(Regex("\\s*//\\s*|\\s+"), " ")

    private fun number(value: Number): String = String.format(Locale.ROOT, "%,d", value.toLong())

    @Test
    fun agreesWithTheCommentsOfTheContract() {
        val library = FederationLimits.of(LIBRARY)
        val instance = contract("instance.proto")
        assertContains(instance, "at most 64 KiB (${number(FederationLimits.REQUEST_BYTES)} bytes)")
        assertContains(instance, "at most 8 KiB (${number(FederationLimits.REQUEST_HEADER_BYTES)} bytes)")
        assertContains(instance, "at most 1 MiB (${number(FederationLimits.ANSWER_MESSAGE_BYTES)} bytes)")
        val shared = contract("shared_library.proto")
        assertContains(shared, "at most ${number(library.answerMessages)} messages and at most 1 MiB (${number(library.answerBytes)} bytes)")
        assertContains(shared, "at most ${number(FederationLimits.of(COVER).answerMessages)} messages")
        assertContains(shared, "At most 8 MiB (${number(FederationLimits.COVER_BYTES)} bytes)")
    }

    @Test
    fun hasTheTimeLimitsOfTheDesign() {
        assertEquals(listOf(30, 15, 10).map { it.seconds }, listOf(LIBRARY, COVER, CAPABILITIES).map { FederationLimits.of(it).time })
    }

    /** 2,000 shelves and 100 statuses must fit into one message, because the header can't be split. */
    @Test
    fun transfersTheLargestHeader() {
        fun name(length: Int) = "\uD83D\uDCDA".repeat(length)
        fun id(index: Int) = index.toString().padStart(36, '0')
        val header = SharedLibraryHeader {
            ownerDisplayName = name(60)
            shelves = List(2_000) { shelf ->
                SharedShelf {
                    id = id(shelf)
                    name = name(60)
                    itemCount = 100
                }
            }
            cart = SharedCart {}
            customStatuses = List(100) {
                SharedCustomStatus {
                    id = id(it)
                    name = name(30)
                    color = "#123456"
                }
            }
            itemCount = 200_000
        }
        val start = SharedPageStart {
            version = ByteString(ByteArray(16))
            library = header
            nextPageToken = ByteString(ByteArray(256))
        }
        val answer = ReadSharedLibraryResponse { part = ReadSharedLibraryResponse.Part.Start(start) }
        TestInstance(services = TestServices(library = flowOf(answer))).use { instance ->
            TlsProxy(instance.port).use { proxy ->
                val received = withClient(testClient(proxy.port)) {
                    it.withService<SharedLibraryService>().readSharedLibrary(ReadSharedLibraryRequest {}).single()
                }
                val shelves = assertIs<ReadSharedLibraryResponse.Part.Start>(received.part).value.library.shelves
                assertEquals(200_000, shelves.sumOf { it.itemCount })
            }
        }
    }
}
