package io.github.mr3zee.artlibrary.common

import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse

private const val SECRET = "canarypass"

/** Managed databases often have the password in the URL. */
class DatabaseUrlTest {
    private fun safe(url: String) = DatabaseConfig(url, "ann", SECRET).safeUrl

    @Test
    fun keepsHostsAndDatabase() {
        for (url in listOf(
            "jdbc:postgresql://localhost:15432/library", "jdbc:postgresql://a-1.example:5432,b.example/library", "jdbc:postgresql://[::1]:5432/x",
            "jdbc:postgresql:library", "jdbc:postgresql://host/",
        )) assertEquals(url, safe(url))
    }

    @Test
    fun removesPasswords() {
        val clean = "jdbc:postgresql://host:5432/library"
        assertEquals(clean, safe("$clean?password=$SECRET&ssl=true"))
        assertEquals(clean, safe("$clean?password=a@$SECRET"))
        assertEquals(clean, safe("jdbc:postgresql://ann:$SECRET@host:5432/library?user=ann"))
        assertEquals(clean, safe("jdbc:postgresql://ann:a@b/$SECRET@host:5432/library"))
        for (url in listOf("jdbc:postgresql://ann:$SECRET?x@host/library", "jdbc:postgresql://ann:a/$SECRET?x@host/library", "postgres://$SECRET")) {
            assertEquals("jdbc:postgresql:...", safe(url))
        }
    }

    @Test
    fun logOfAnOutageAndOfTheStartHasNoPassword() {
        TelemetryRecorder("test").use { recorder ->
            val config = DatabaseConfig("jdbc:postgresql://$LOOPBACK:1/library?password=$SECRET", "ann", SECRET)
            runBlocking { assertFalse(DatabaseProbe(config).isAvailable()) }
            val error = assertFailsWith<StartupException> { ServiceDatabase.open("library", config) }
            assertFalse(SECRET in error.message.orEmpty() + config, error.message)
            assertContains(recorder.exported("logs"), "The database jdbc:postgresql://127.0.0.1:1/library isn't available")
            assertEquals("", recorder.leaks(mapOf("password" to SECRET)).joinToString("\n"))
        }
    }
}
