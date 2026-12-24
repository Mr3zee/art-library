package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.RecordCandidate
import io.github.mr3zee.artlibrary.catalog.core.SourceRecord
import io.github.mr3zee.artlibrary.domain.ItemKind
import kotlin.test.Test
import kotlin.test.assertEquals

class SourceRegistryTest {
    private object Films : MediaSource {
        override val name = "Films"
        override val kind = ItemKind.FILM
        override suspend fun search(words: String, limit: Int): List<RecordCandidate> = emptyList()
        override suspend fun findByKey(key: String): SourceRecord? = null
    }

    private fun SourceRegistry.kinds() = ItemKind.entries.filter(::hasSource)

    @Test
    fun saysWhichKindsHaveASource() {
        assertEquals(emptyList(), SourceRegistry(emptyList()).kinds())
        assertEquals(listOf(ItemKind.FILM), SourceRegistry(emptyList(), listOf(Films)).kinds())
    }
}
