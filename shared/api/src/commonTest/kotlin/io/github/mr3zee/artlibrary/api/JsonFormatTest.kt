package io.github.mr3zee.artlibrary.api

import io.github.mr3zee.artlibrary.api.books.BookCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.library.AddItemRequest
import io.github.mr3zee.artlibrary.api.library.BookRead
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.SetFormatRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Instant

/** The JSON that other clients depend on. */
class JsonFormatTest {
    private inline fun <reified T> assertJson(json: String, value: T) {
        assertEquals(json, Json.encodeToString(value))
        assertEquals(value, Json.decodeFromString<T>(json))
    }

    @Test
    fun writesPlaceWithType() {
        assertJson(
            """{"editionId":"e","target":{"place":{"type":"SHELF","shelfId":"s"},"index":2}}""",
            AddItemRequest("e", ItemTarget(ItemPlace.OnShelf("s"), index = 2)),
        )
        assertJson("""{"place":{"type":"CART"},"index":0}""", ItemTarget(ItemPlace.Cart, index = 0))
    }

    @Test
    fun writesStatusWithType() {
        assertJson<StatusRef>("""{"type":"BUILT_IN","status":"READ"}""", StatusRef.BuiltIn(BuiltInStatus.READ))
        assertJson<StatusRef>("""{"type":"CUSTOM","statusId":"c"}""", StatusRef.Custom("c"))
    }

    @Test
    fun acceptsAbsentValues() {
        val item = LibraryItem(
            id = "i",
            editionId = "e",
            place = ItemPlace.Cart,
            format = BookFormat.EBOOK,
            reads = listOf(BookRead("r", "2015-03")),
            addedAt = Instant.parse("2026-12-22T10:00:00Z"),
        )
        assertJson(
            """{"revision":7,"items":[{"id":"i","editionId":"e",""" +
                """"place":{"type":"CART"},"format":"EBOOK","reads":[{"id":"r","date":"2015-03"}],""" +
                """"addedAt":"2026-12-22T10:00:00Z"}],""" +
                """"editions":[{"id":"e","title":"T","source":"MANUAL","sourceKey":"e"}]}""",
            LibraryChange(
                revision = 7,
                items = listOf(item),
                editions = listOf(BookEdition("e", "T", source = BookSource.MANUAL, sourceKey = "e")),
            ),
        )
    }

    @Test
    fun coverWithoutSizesHasOneAddress() {
        assertJson(
            """{"key":"k","coverUrl":"/k","width":2,"height":3,"dominantColors":["#112233"]}""",
            BookCover("k", "/k", 2, 3, listOf("#112233"), smallUrl = "/k", mediumUrl = "/k"),
        )
        assertJson(
            """{"key":"k","coverUrl":"/k","width":2,"height":3,"dominantColors":[],"smallUrl":"/s","mediumUrl":"/m"}""",
            BookCover("k", "/k", 2, 3, emptyList(), smallUrl = "/s", mediumUrl = "/m"),
        )
    }

    @Test
    fun requiresFormatInRequest() {
        assertJson("""{"format":null}""", SetFormatRequest(null))
        assertFailsWith<SerializationException> { Json.decodeFromString<SetFormatRequest>("{}") }
    }
}
