package io.github.mr3zee.artlibrary.client.memory

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class PictureSizeTest {
    private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

    private val png = bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x07, 0xD0, 0, 0, 0, 60)

    /** A segment with settings comes before the one with the size, which has the height first. */
    private val jpeg = bytes(0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 2, 0xFF, 0xC2, 0, 11, 8, 0x01, 0x2C, 0x07, 0xD0, 1, 1, 0x11, 0)

    @Test
    fun readsTheSizeFromTheHeader() {
        assertEquals(PictureSize(2_000, 60), pictureSizeOf(png))
        assertEquals(PictureSize(2_000, 300), pictureSizeOf(jpeg))
    }

    @Test
    fun aHeaderThatIsNotCompleteHasNoSize() {
        for (file in listOf(png, jpeg)) for (length in 0 until file.size - 4) assertNull(pictureSizeOf(file.copyOf(length)), "$length")
        assertNull(pictureSizeOf(bytes(0x52, 0x49, 0x46, 0x46)))
        // Each segment has a length of at least 2. A length of 0 must not stop the program.
        assertNull(pictureSizeOf(bytes(0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0)))
    }
}
