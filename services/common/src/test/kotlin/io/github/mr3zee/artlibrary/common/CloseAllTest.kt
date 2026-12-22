package io.github.mr3zee.artlibrary.common

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class CloseAllTest {
    @Test
    fun closesAllInReverseOrderWhenOneFails() {
        val closed = mutableListOf<Int>()
        fun resource(id: Int, fails: Boolean) = AutoCloseable {
            closed += id
            if (fails) error("$id")
        }

        val failure = assertFailsWith<IllegalStateException> {
            closeAll(listOf(resource(1, fails = true), resource(2, fails = false), resource(3, fails = true)))
        }

        assertEquals(listOf(3, 2, 1), closed)
        assertEquals("3", failure.message)
        assertEquals(listOf("1"), failure.suppressed.map { it.message })
    }
}
