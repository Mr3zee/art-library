package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals

class AuthorNamesTest {
    private fun assertAuthors(text: String, vararg names: String) = assertEquals(names.toList(), parseAuthors(text), text)

    @Test
    fun aSemicolonOrALineBreakIsTheOnlySeparator() {
        assertAuthors("Le Guin, Ursula K.; Tolkien, J. R. R.", "Le Guin, Ursula K.", "Tolkien, J. R. R.")
        assertAuthors("Ann Lee, Bob Roe\r\nEve", "Ann Lee, Bob Roe", "Eve")
        assertAuthors("Ann Lee;", "Ann Lee")
        assertAuthors("; \n ;")
    }

    @Test
    fun aNameCanStartWithTheLastName() {
        val texts = listOf(
            "Le Guin, Ursula K.", "Tolkien, J. R. R.", "Tolkien, J.R.R.", "King, Stephen", "García Márquez, Gabriel",
            "van der Berg, Anna Maria", "St. John, Mary Ann", "King, Martin Luther, Jr.", "King, Jr., Martin Luther", "Smith Jones, Anna B",
        )
        for (text in texts) assertAuthors(text, text)
    }

    @Test
    fun aCommaSeparatesFullNames() {
        assertAuthors("Ursula K. Le Guin, J. R. R. Tolkien", "Ursula K. Le Guin", "J. R. R. Tolkien")
        assertAuthors("Terry Pratchett, Neil Gaiman", "Terry Pratchett", "Neil Gaiman")
        assertAuthors("Ursula K. Le Guin, Plato", "Ursula K. Le Guin", "Plato")
        assertAuthors("Mac Barnett, Jon Klassen", "Mac Barnett", "Jon Klassen")
        assertAuthors("Ben Fry, Casey Reas", "Ben Fry", "Casey Reas")
        assertAuthors("Al Ries, Jack Trout", "Al Ries", "Jack Trout")
        assertAuthors("Homer, Virgil, Ovid,", "Homer", "Virgil", "Ovid")
        assertAuthors("Martin Luther King, Jr., Neil Gaiman", "Martin Luther King, Jr.", "Neil Gaiman")
    }

    @Test
    fun readsOneName() {
        assertAuthors(" Roald Dahl ", "Roald Dahl")
        assertAuthors("Roald\u00A0Dahl", "Roald Dahl")
        assertAuthors("Martin Luther King, Jr.", "Martin Luther King, Jr.")
        assertAuthors(" , ")
        assertAuthors("")
    }
}
