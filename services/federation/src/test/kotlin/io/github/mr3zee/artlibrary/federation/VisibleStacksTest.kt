package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.federation.grpc.VisibleStacks
import io.github.mr3zee.artlibrary.federation.v1.SharedPose
import kotlin.test.Test
import kotlin.test.assertEquals

/** `S` stands, `F` is face-out, `L` lies on the board, and `o` lies on the item before it. An item in brackets is absent for the friend. */
class VisibleStacksTest {
    private val poses = mapOf('S' to SharedPose.STANDING, 'F' to SharedPose.FACE_OUT, 'L' to SharedPose.LYING, 'o' to SharedPose.ON_ITEM_BEFORE)

    private fun shown(items: String, isOnShownItem: Boolean = false): String {
        val stacks = VisibleStacks(isOnShownItem)
        return Regex("\\((.)\\)|(.)").findAll(items).mapNotNull { match ->
            val (absent, present) = match.destructured
            if (absent.isEmpty()) stacks.show(poses.getValue(present.single()))
            else null.also { stacks.leaveOut(poses.getValue(absent.single())) }
        }.joinToString("") { pose -> poses.entries.first { it.value == pose }.key.toString() }
    }

    @Test
    fun theNextItemTakesThePlaceAtTheBottom() {
        for (items in listOf("SLooF", "LL", "FLoLoS", "")) assertEquals(items, shown(items))
        assertEquals("Lo", shown("(L)oo"))
        assertEquals("L", shown("(L)(o)o"))
        assertEquals("Lo", shown("L(o)o"))
        assertEquals("LoLo", shown("Lo(L)oo"))
        assertEquals("LS", shown("L(L)S"))
        assertEquals("LL", shown("L(S)L"))
    }

    /** Another instance can send each value. */
    @Test
    fun anItemNeverLiesOnNothing() {
        assertEquals("LSLFL", shown("oSoFo"))
        assertEquals("L", shown("o"))
        assertEquals("o", shown("o", isOnShownItem = true))
    }
}
