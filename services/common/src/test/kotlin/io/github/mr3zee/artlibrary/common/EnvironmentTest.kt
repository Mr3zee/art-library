package io.github.mr3zee.artlibrary.common

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse

class EnvironmentTest {
    @Test
    fun usesDefaultForAbsentAndEmptyValues() {
        assertEquals(1, Environment(emptyMap()).port("PORT", 1))
        assertEquals(1, Environment(mapOf("PORT" to "")).port("PORT", 1))
        assertEquals(2, Environment(mapOf("PORT" to "2")).port("PORT", 1))
    }

    @Test
    fun rejectsWrongPort() {
        for (text in listOf("x", "-1", "65536")) {
            assertFailsWith<StartupException> { Environment(mapOf("PORT" to text)).port("PORT", 1) }
        }
    }

    @Test
    fun requiresDatabasePassword() {
        val exception = assertFailsWith<StartupException> {
            DatabaseConfig.fromEnvironment("catalog", Environment(mapOf("CATALOG_DB_PASSWORD" to "")))
        }
        assertEquals("The environment variable CATALOG_DB_PASSWORD isn't set.", exception.message)
    }

    @Test
    fun databaseConfigHidesPassword() {
        val config = DatabaseConfig.fromEnvironment("catalog", Environment(mapOf("CATALOG_DB_PASSWORD" to "hunter2")))
        assertEquals("hunter2", config.password)
        assertFalse("hunter2" in config.toString())
    }
}
