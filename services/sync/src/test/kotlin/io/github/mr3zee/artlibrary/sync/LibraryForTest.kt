package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.github.mr3zee.artlibrary.library.account.RegistrationMode
import io.github.mr3zee.artlibrary.library.startLibrary
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.OpenWingRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlin.uuid.Uuid
import kotlinx.rpc.withService

/** A real library service with an empty database. */
class LibraryForTest(maxDeliveryLines: Int = LibraryLimits.MAX_DELIVERY_LINES) : AutoCloseable {
    private val config = LibraryConfig(
        GrpcServiceConfig(LOOPBACK, port = 0, TestPostgres.createDatabase("library")), firstRegistrationMode = RegistrationMode.OPEN,
        maxDeliveryLines = maxDeliveryLines,
    )
    private val service = startLibrary(config, OpenTelemetry.noop())
    val address = "$LOOPBACK:${service.port}"
    private val client = grpcClient(address, OpenTelemetry.noop())
    private val accounts = client.withService<AccountService>()
    val library = client.withService<LibraryService>()

    /** @param opensBooks the app opens the room of the books after the registration */
    suspend fun register(name: String, opensBooks: Boolean = true): Uuid {
        val id = accounts.register(RegisterRequest {
            userName = name
            password = "correct horse"
            displayName = "Name"
        }).account.id
        if (opensBooks) library.openWing(OpenWingRequest {
            accountId = id
            wing = Wing.BOOKS
        })
        return Uuid.parse(id)
    }

    override fun close() {
        client.shutdownNow()
        service.close()
    }
}
