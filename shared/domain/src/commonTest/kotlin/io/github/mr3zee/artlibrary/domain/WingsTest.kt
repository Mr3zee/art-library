package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals

class WingsTest {
    @Test
    fun filmsAndSeriesShareAWing() {
        val wings = ItemKind.entries.associateWith(::wingOf)
        val expected = mapOf(
            ItemKind.BOOK to Wing.BOOKS, ItemKind.FILM to Wing.VIDEO, ItemKind.SERIES to Wing.VIDEO, ItemKind.GAME to Wing.GAMES,
        )
        assertEquals(expected, wings)
    }
}
