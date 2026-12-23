package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.TestPostgres
import kotlin.io.path.createTempDirectory
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/** The service has its keys and its rules in memory, so one database can have only one process. */
class OneProcessTest {
    @Test
    fun aSecondProcessDoesNotStart() {
        val database = TestPostgres.createDatabase()
        val keyFile = createTempDirectory("one-process").resolve("instance.key")
        val key = TestFederation("a.example", database = database, keyFile = keyFile).use { first ->
            val message = assertFailsWith<StartupException> { TestFederation("a.example", database = database, keyFile = keyFile) }.message
            assertContains(message.orEmpty(), "Another process of `federation` already uses the database")
            first.key
        }
        assertEquals(key, TestFederation("a.example", database = database, keyFile = keyFile).use { it.key })
    }
}
