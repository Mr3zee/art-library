package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.suite.AuthApiSuite
import io.github.mr3zee.artlibrary.client.suite.BooksApiSuite
import io.github.mr3zee.artlibrary.client.suite.FriendsApiSuite
import io.github.mr3zee.artlibrary.client.suite.LibraryApiSuite
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.suite.VisitApiSuite
import io.github.mr3zee.artlibrary.common.closeAll
import kotlinx.coroutines.runBlocking
import java.awt.Color
import kotlin.test.AfterTest

/** The stacks of one test. */
private class Stacks : AutoCloseable {
    private val stacks = mutableListOf<RealStack>()

    fun newClient(mode: RegistrationMode, clock: TestClock): GatewayApi =
        RealStack(mode, clock).also { stacks += it }.client()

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

class RealLibraryApiTest : LibraryApiSuite() {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
    override fun run(test: suspend () -> Unit) = runBlocking { test() }

    @AfterTest
    fun stop() = stacks.close()
}

class RealFriendsApiTest : FriendsApiSuite() {
    private val stacks = Stacks()

    override fun newGateway(mode: RegistrationMode) = stacks.newClient(mode, clock)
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
