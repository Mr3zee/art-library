package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.suite.CardApiSuite
import io.github.mr3zee.artlibrary.client.suite.AccountAdminApiSuite
import io.github.mr3zee.artlibrary.client.suite.AuthApiSuite
import io.github.mr3zee.artlibrary.client.suite.BooksApiSuite
import io.github.mr3zee.artlibrary.client.suite.ExportApiSuite
import io.github.mr3zee.artlibrary.client.suite.FederationAdminApiSuite
import io.github.mr3zee.artlibrary.client.suite.FriendsApiSuite
import io.github.mr3zee.artlibrary.client.suite.LibraryApiSuite
import io.github.mr3zee.artlibrary.client.suite.RecordsApiSuite
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.suite.VisitApiSuite
import io.github.mr3zee.artlibrary.client.suite.VisitRoomsSuite
import io.github.mr3zee.artlibrary.client.suite.WingsApiSuite
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.federation.TestInternet
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.library.account.AttemptLimits
import io.github.mr3zee.artlibrary.library.account.SourceLimit
import io.opentelemetry.api.OpenTelemetry
import java.awt.Color
import java.nio.file.Files
import java.util.zip.ZipInputStream
import kotlin.test.AfterTest
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.minutes
import kotlinx.coroutines.runBlocking

/** The stacks of one test. */
private class Stacks : AutoCloseable {
    private val stacks = mutableListOf<RealStack>()

    fun newClient(
        mode: RegistrationMode, clock: TestClock, registrationLimits: AttemptLimits = AttemptLimits.REGISTRATION, wings: Set<Wing> = Wing.entries.toSet(),
    ): GatewayApi =
        RealStack(mode, clock, registrationLimits = registrationLimits, wings = wings).also { stacks += it }.client()

    override fun close() = closeAll(stacks)
}

class RealAuthApiTest : AuthApiSuite() {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealBooksApiTest : BooksApiSuite() {
    private val stacks = Stacks()

    override val png = stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png")

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealRecordsApiTest : RecordsApiSuite() {
    private val stacks = Stacks()

    override val png = stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png")

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealExportApiTest : ExportApiSuite() {
    private val stacks = Stacks()

    override val png = stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png")

    override fun unzip(file: ByteArray) = file.unzip()
    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

/** The files by their names, in the order of the archive. */
fun ByteArray.unzip(): Map<String, ByteArray> = ZipInputStream(inputStream()).use { zip ->
    generateSequence { zip.nextEntry }.associate { it.name to zip.readBytes() }
}

class RealLibraryApiTest : LibraryApiSuite() {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

/** The second wing. */
class RealFilmsApiTest : LibraryApiSuite(Wing.VIDEO) {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealCardApiTest : CardApiSuite() {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = newGateway(Wing.entries.toSet())
    override fun newGateway(wings: Set<Wing>) = stacks.newClient(RegistrationMode.OPEN, clock, wings = wings)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealWingsApiTest : WingsApiSuite() {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun newGateway(wings: Set<Wing>) = stacks.newClient(RegistrationMode.OPEN, clock, wings = wings)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealFriendsApiTest : FriendsApiSuite() {
    private val stacks = Stacks()

    /** Some tests need more than 100 users, and all of them have the same source. The default is 30 attempts in 1 minute and 20 accounts in 1 day. */
    private val manyAccounts = AttemptLimits.REGISTRATION.copy(requests = SourceLimit(100, 1.minutes), successes = SourceLimit(200, 1.days))

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock, manyAccounts)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealVisitApiTest : VisitApiSuite() {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealVisitRoomsTest : VisitRoomsSuite() {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = newGateway(Wing.entries.toSet())
    override fun newGateway(wings: Set<Wing>) = stacks.newClient(RegistrationMode.OPEN, clock, wings = wings)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealAccountAdminApiTest : AccountAdminApiSuite() {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }
    override suspend fun finishDeletions(isDone: suspend () -> Boolean) = waitUntil(isDone)

    @AfterTest
    fun stop() = stacks.close()
}

/** The instance has the domain `a.example`, a reverse proxy with TLS, and no other instance in its network. */
class RealFederationAdminApiTest : FederationAdminApiSuite() {
    private val stacks = Stacks()
    private val open = mutableListOf<AutoCloseable>()

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)

    override fun newFederatedGateway(): GatewayApi {
        val internet = TestInternet(listOf("a.example"))
        lateinit var stack: RealStack
        val site = internet.Site("a.example", { stack.port }, { stack.externalPort }).also { open += it }
        stack = RealStack(
            clock = clock,
            configureFederation = { config ->
                config.copy(
                    domain = "a.example", firstMode = FederationMode.OPEN, publicEndpoint = site.endpoint, externalPort = 0,
                    keyFile = Files.createTempDirectory("federation-key").resolve("instance.key"),
                )
            },
            startsFederation = { internet.startFederation(it, OpenTelemetry.noop(), clock) },
        ).also { open += it }
        return stack.client()
    }

    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = closeAll(open + stacks)
}
