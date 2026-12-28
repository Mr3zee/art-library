package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.common.refusal
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.account.Argon2PasswordHasher
import io.github.mr3zee.artlibrary.library.account.AttemptLimit
import io.github.mr3zee.artlibrary.library.account.AttemptLimits
import io.github.mr3zee.artlibrary.library.account.PasswordHasher
import io.github.mr3zee.artlibrary.library.account.RegistrationMode
import io.github.mr3zee.artlibrary.library.account.SourceLimit
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.AuthenticateRequest
import io.github.mr3zee.artlibrary.library.v1.AuthenticateResponse
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterResponse
import io.github.mr3zee.artlibrary.library.v1.RequestSource
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import java.sql.DriverManager
import java.sql.ResultSet
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant
import kotlin.time.TimeMark
import kotlin.time.TimeSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.yield
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.withService

const val PASSWORD = "correct horse"

/** The wings of an instance without a setting. */
val BOOKS_ONLY = setOf(Wing.BOOKS)

val NO_LIMITS = AttemptLimit(Int.MAX_VALUE, 1.minutes).let { AttemptLimits(it, it, SourceLimit(it, it), SourceLimit(it, it)) }

/** A library service with an empty database, and a gRPC client for it. */
class TestServer(
    mode: RegistrationMode = RegistrationMode.OPEN,
    limits: AttemptLimits = NO_LIMITS,
    registrationLimits: AttemptLimits = limits,
    clock: Clock = Clock.System,
    passwords: PasswordHasher = Argon2PasswordHasher(),
    telemetry: OpenTelemetry = OpenTelemetry.noop(),
    passwordLinkLimits: AttemptLimits = limits,
    maxCrateItems: Int = LibraryLimits.MAX_CRATE_ITEMS,
    maxCrossedOutLines: Int = LibraryLimits.MAX_CROSSED_OUT_LINES,
    maxDeliveryLines: Int = LibraryLimits.MAX_DELIVERY_LINES,
    instanceWings: Set<Wing> = BOOKS_ONLY,
    val database: DatabaseConfig = TestPostgres.createDatabase("library"),
) : AutoCloseable {
    private val server = startLibrary(
        LibraryConfig(
            GrpcServiceConfig(LOOPBACK, port = 0, database),
            firstRegistrationMode = mode,
            attemptLimits = limits,
            registrationLimits = registrationLimits,
            passwordLinkLimits = passwordLinkLimits,
            maxCrateItems = maxCrateItems,
            maxCrossedOutLines = maxCrossedOutLines,
            maxDeliveryLines = maxDeliveryLines,
            instanceWings = instanceWings,
        ),
        telemetry,
        clock,
        passwords,
        ClockTime(clock),
    )
    val client = grpcClient("$LOOPBACK:${server.port}", OpenTelemetry.noop())
    val accounts = client.withService<AccountService>()
    val administration = client.withService<AccountAdministrationService>()
    val library = client.withService<LibraryService>()
    val sharing = client.withService<SharingService>()

    /** Creates an account with the room of the books, as the app does. */
    suspend fun register(name: String, code: String? = null, password: String = PASSWORD, from: String? = null): RegisterResponse =
        registerWithoutWing(name, code, password, from).also { AccountCalls(library, it.account.id).openWing() }

    suspend fun registerWithoutWing(name: String, code: String? = null, password: String = PASSWORD, from: String? = null): RegisterResponse =
        accounts.register(RegisterRequest {
            userName = name
            this.password = password
            displayName = " Name "
            code?.let { inviteCode = it }
            from?.let { source = testSource(it) }
        })

    suspend fun signIn(name: String, password: String = PASSWORD, from: String? = null): AuthenticateResponse =
        accounts.authenticate(AuthenticateRequest {
            userName = name
            this.password = password
            from?.let { source = testSource(it) }
        })

    suspend fun resolve(token: String, from: String? = null) = accounts.resolveSession(ResolveSessionRequest {
        sessionToken = token
        from?.let { source = testSource(it) }
    }).account

    fun execute(sql: String) {
        connect { it.createStatement().use { statement -> statement.execute(sql) } }
    }

    /** Returns the number of changed rows. */
    fun update(sql: String): Int = connect { it.createStatement().use { statement -> statement.executeUpdate(sql) } }

    /** Runs [block] while another transaction, which ran [sql], is open. */
    suspend fun duringTransaction(sql: String, block: suspend () -> Unit) {
        DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use { connection ->
            connection.autoCommit = false
            connection.createStatement().use { it.execute(sql) }
            block()
            connection.rollback()
        }
    }

    /** Runs [call] while another transaction holds the locks of [sql]. The transaction commits when the call waits for one of them. */
    suspend fun commitDuring(sql: String, call: suspend () -> Unit) = coroutineScope {
        DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use { connection ->
            connection.autoCommit = false
            connection.createStatement().use { it.execute(sql) }
            val result = async(Dispatchers.IO) { call() }
            val waiting = "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"
            while (result.isActive && select(waiting) { it.getInt(1) }.single() == 0) yield()
            check(result.isActive) { "The call didn't wait for the transaction" }
            connection.commit()
            result.await()
        }
    }

    fun <T> select(sql: String, read: (ResultSet) -> T): List<T> = connect { connection ->
        connection.createStatement().use { statement ->
            statement.executeQuery(sql).use { rows -> buildList { while (rows.next()) add(read(rows)) } }
        }
    }

    fun count(table: String): Int = select("SELECT count(*) FROM $table") { it.getInt(1) }.single()

    private fun <T> connect(block: (java.sql.Connection) -> T): T =
        DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use(block)

    override fun close() {
        client.shutdownNow()
        server.close()
    }
}

fun testSource(text: String) = RequestSource {
    address = text
    site = text
}

suspend fun assertStatus(code: GrpcStatusCode, call: suspend () -> Unit): String? {
    val status = assertFailsWith<GrpcStatusException> { call() }.status
    assertEquals(code, status.statusCode, status.getDescription())
    return status.getDescription()
}

/** The call fails with this code and exactly this [reason]. */
suspend fun assertRefusal(code: GrpcStatusCode, reason: RefusalReason?, call: suspend () -> Unit) {
    val exception = assertFailsWith<GrpcStatusException> { call() }
    assertEquals(code to reason, exception.status.statusCode to exception.refusal.reason, exception.status.getDescription())
}

class TestClock(private var now: Instant = Instant.parse("2026-12-22T10:00:00Z")) : Clock {
    @Synchronized
    override fun now(): Instant = now

    @Synchronized
    fun advance(duration: Duration) {
        now += duration
    }
}

/** The time of [clock], for the limits of attempts. */
class ClockTime(private val clock: Clock) : TimeSource {
    override fun markNow(): TimeMark = object : TimeMark {
        private val start = clock.now()
        override fun elapsedNow(): Duration = clock.now() - start
    }
}
