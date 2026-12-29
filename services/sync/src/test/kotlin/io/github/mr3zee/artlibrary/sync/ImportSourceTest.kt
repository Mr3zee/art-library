package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.sync.file.FileLimits
import io.github.mr3zee.artlibrary.sync.file.GoodreadsFile
import io.github.mr3zee.artlibrary.sync.file.readGoodreadsFile
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.uuid.Uuid

class ImportSourceTest {
    private val rows = assertIs<GoodreadsFile.Books>(readGoodreadsFile(testFile("goodreads.csv"), FileLimits())).rows
    private val old = rows[0].toFacts()
    private val new = rows[0].copy(rating = "5").toFacts()

    private fun entry(state: EntryState) = ImportEntry(Uuid.random(), "101", old, state = state)

    /** The table "States of an entry". */
    @Test
    fun anEntryGoesOnlyToTheNextStates() {
        val next = mapOf(
            EntryState.MATCHING to setOf(EntryState.IN_CRATE),
            EntryState.IN_CRATE to setOf(EntryState.PLACED, EntryState.LEFT_OUT),
            EntryState.PLACED to setOf(EntryState.REMOVED_HERE),
            EntryState.LEFT_OUT to setOf(EntryState.IN_CRATE),
            EntryState.REMOVED_HERE to setOf(EntryState.IN_CRATE),
        )
        for (from in EntryState.entries) for (to in EntryState.entries) {
            if (to in next.getValue(from)) assertEquals(to, entry(from).movedTo(to).state)
            else assertFailsWith<IllegalStateException>("$from to $to") { entry(from).movedTo(to) }
        }
    }

    @Test
    fun aBookThatIsNotInTheRoomGetsTheNewValuesAndKeepsItsState() {
        for (state in EntryState.entries - EntryState.PLACED) {
            val entry = entry(state)
            assertEquals(entry.copy(facts = new), entry.updated(new), "$state")
        }
    }

    @Test
    fun aBookInTheRoomKeepsItsValuesUntilTheUserAnswers() {
        val changed = entry(EntryState.PLACED).updated(new)
        assertEquals(old to new, changed.facts to changed.newFacts)
        assertNull(changed.updated(old).newFacts)
    }

    @Test
    fun aSingleReadKeepsItsIdWhenItsDateChanges() {
        val later = rows[0].copy(dateRead = "2021/01/02").toFacts()
        val changed = entry(EntryState.IN_CRATE).updated(later)
        assertEquals("2020/10/25" to "2021-01-02", changed.facts.reads.single().let { it.id to it.date.toString() })
        // The same values again are no change.
        assertEquals(changed, changed.updated(later))
    }
}
