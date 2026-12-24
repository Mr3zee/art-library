package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class GamePlatformsTest {
    private val codes = GamePlatform.entries.mapNotNull { it.code } + GameStore.entries.map { it.code }

    @Test
    fun noCodeIsUsedTwice() {
        assertEquals(codes.distinct(), codes)
        assertEquals(codes.toSet(), BUILT_IN_CODES)
    }

    @Test
    fun codesAreShort() {
        for (code in codes) assertTrue(code.length in 1..4 && code.all { it in 'A'..'Z' || it in '0'..'9' }, code)
    }

    /** The table "The marks" of `docs/media-rooms.md`. */
    @Test
    fun hasAllMarksOfTheRoom() {
        val marks = "PS1 PS2 PS3 PS4 PS5 PSP PSV X X360 X1 XS NES SNES N64 GC WII WIIU NS NS2 GB GBC GBA DS 3DS PC STM GOG EPIC ITCH BNET UBI EA MS IOS GPL"
        assertEquals(marks.split(' ').toSet(), codes.toSet())
        assertEquals(listOf(GamePlatform.OTHER), GamePlatform.entries.filter { it.code == null })
    }

    @Test
    fun proposesFreeCode() {
        assertEquals("AMI", proposePlatformCode("Amiga", emptySet()))
        assertEquals("GAM", proposePlatformCode("Game Boy clone", emptySet()))
        assertEquals("AM", proposePlatformCode("Amiga", setOf("AMI")))
        assertEquals("AMG", proposePlatformCode("Amiga", setOf("AMI", "AM")))
        assertEquals("AMA", proposePlatformCode("Amiga", setOf("AMI", "AM", "AMG")))
        assertEquals("A1", proposePlatformCode("Amiga", setOf("AMI", "AM", "AMG", "AMA")))
        // The library has PSP and PS4 has another mark.
        assertEquals("PS", proposePlatformCode("PSP clone", emptySet()))
        assertEquals("X2", proposePlatformCode("X", emptySet()))
        assertNull(proposePlatformCode(" - ", emptySet()))
    }
}
