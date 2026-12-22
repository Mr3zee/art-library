package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.BookEdition
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.TestPostgres
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/** The path from the HTTP client through the gateway and real gRPC to the catalog. */
class BookLookupEndToEndTest {
    companion object {
        private lateinit var app: AllInOne
        private lateinit var client: GatewayClient

        @BeforeAll
        @JvmStatic
        fun start() {
            val databases = listOf("catalog", "library").associateWith { TestPostgres.createDatabase(it) }
            app = AllInOne.start(
                Environment(
                    databases.flatMap { (service, config) ->
                        val prefix = "${service.uppercase()}_DB"
                        listOf(
                            "${prefix}_URL" to config.jdbcUrl,
                            "${prefix}_USER" to config.user,
                            "${prefix}_PASSWORD" to config.password,
                        )
                    }.toMap() + ("GATEWAY_HTTP_PORT" to "0"),
                ),
            )
            client = GatewayClient("http://localhost:${app.port}")
        }

        @AfterAll
        @JvmStatic
        fun stop() {
            client.close()
            app.close()
        }
    }

    @Test
    fun findsEditionByIsbn10() = runBlocking {
        assertEquals(
            BookEdition("Fantastic Mr. Fox", listOf("Roald Dahl"), "9780140328721"),
            client.lookupBook("0-14-032872-6"),
        )
    }

    @Test
    fun reportsUnknownIsbn() = runBlocking {
        val exception = assertFailsWith<GatewayException> { client.lookupBook("9780306406157") }
        assertEquals(404, exception.status)
        assertEquals(ApiErrorCode.EDITION_NOT_FOUND, exception.error?.code)
    }

    @Test
    fun reportsInvalidIsbn() = runBlocking {
        val exception = assertFailsWith<GatewayException> { client.lookupBook("9780306406158") }
        assertEquals(400, exception.status)
        assertEquals(ApiErrorCode.INVALID_ISBN, exception.error?.code)
    }
}
