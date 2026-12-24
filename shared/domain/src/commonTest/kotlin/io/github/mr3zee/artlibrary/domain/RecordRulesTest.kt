package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class RecordRulesTest {
    private val film = ManualRecord("Film", details = RecordDetails.Film())

    private fun valid(record: ManualRecord) = assertIs<Validation.Valid<ManualRecord>>(validateManualRecord(record)).value

    private fun assertProblem(error: ValidationError, record: ManualRecord) =
        assertEquals(error, assertIs<Validation.Invalid>(validateManualRecord(record), "$record").error)

    private fun series(vararg seasons: Season) = ManualRecord("S", details = RecordDetails.Series(seasons = seasons.toList()))

    private fun game(vararg editions: GameEdition) = ManualRecord("G", details = RecordDetails.Game(editions = editions.toList()))

    private fun own(name: String, code: String, case: GameCase = GameCase.OTHER) = GameEdition(GamePlatform.OTHER, case, OwnPlatform(name, code))

    @Test
    fun normalizesTexts() {
        assertEquals(
            ManualRecord("Film", details = RecordDetails.Film(listOf("Ann"))),
            valid(ManualRecord(" Film ", " ", "", details = RecordDetails.Film(listOf(" Ann ", " ")))),
        )
        assertEquals(
            listOf(OwnPlatform("Amiga", "AMI")),
            (valid(game(own(" Amiga ", " ami "))).details as RecordDetails.Game).editions.map { it.ownPlatform },
        )
        val seasons = (valid(series(Season(2), Season(0, " "), Season(1, " One "))).details as RecordDetails.Series).seasons
        assertEquals(listOf(Season(0), Season(1, "One"), Season(2)), seasons)
    }

    @Test
    fun checksCommonValues() {
        assertProblem(ValidationError.TOO_SHORT, film.copy(title = " "))
        assertProblem(ValidationError.WRONG_CHARACTER, film.copy(title = "a\nb"))
        assertProblem(ValidationError.TOO_LONG, film.copy(title = "a".repeat(501)))
        assertProblem(ValidationError.TOO_LONG, film.copy(originalTitle = "a".repeat(501)))
        assertProblem(ValidationError.WRONG_FORMAT, film.copy(originalLanguage = "English"))
        for (year in listOf(1869, 2101)) assertProblem(ValidationError.OUT_OF_RANGE, film.copy(year = year))
        for (year in listOf(1870, 2100)) valid(film.copy(year = year))
        for (minutes in listOf(0, 60_001)) {
            assertProblem(ValidationError.OUT_OF_RANGE, film.copy(details = RecordDetails.Film(runtimeMinutes = minutes)))
        }
        assertProblem(ValidationError.TOO_LONG, film.copy(details = RecordDetails.Film(List(51) { "a" })))
        assertProblem(ValidationError.TOO_LONG, film.copy(details = RecordDetails.Film(listOf("a".repeat(201)))))
        valid(film.copy(details = RecordDetails.Film(List(50) { "a".repeat(200) })))
    }

    @Test
    fun checksSeasons() {
        valid(series(*Array(150) { Season(it, "a".repeat(100), 10_000, 2000) }))
        assertProblem(ValidationError.TOO_LONG, series(*Array(151) { Season(it) }))
        assertProblem(ValidationError.DUPLICATE, series(Season(1), Season(2), Season(1)))
        for (season in listOf(Season(-1), Season(10_000), Season(1, episodes = -1), Season(1, episodes = 10_001), Season(1, year = 1))) {
            assertProblem(ValidationError.OUT_OF_RANGE, series(season))
        }
        assertProblem(ValidationError.TOO_LONG, series(Season(1, "a".repeat(101))))
    }

    @Test
    fun checksEditionsOfGame() {
        val disc = GameEdition(GamePlatform.PLAYSTATION_4, GameCase.BLU_RAY_CASE)
        valid(game(disc, disc.copy(case = GameCase.DIGITAL), disc.copy(platform = GamePlatform.PC), GameEdition(GamePlatform.OTHER, GameCase.OTHER)))
        assertProblem(ValidationError.DUPLICATE, game(disc, disc))
        assertProblem(ValidationError.TOO_LONG, game(*Array(51) { disc }))
        assertProblem(ValidationError.TOO_LONG, ManualRecord("G", details = RecordDetails.Game(parts = List(101) { GamePart("$it", GamePartKind.DLC) })))
        assertProblem(ValidationError.TOO_SHORT, ManualRecord("G", details = RecordDetails.Game(parts = listOf(GamePart(" ", GamePartKind.DLC)))))
    }

    @Test
    fun checksCodeOfOwnPlatform() {
        valid(game(own("Amiga", "AM"), own("amiga", "AM", GameCase.BIG_BOX), own("Vectrex", "VEC")))
        assertProblem(ValidationError.TOO_SHORT, game(own("Amiga", "A")))
        assertProblem(ValidationError.TOO_LONG, game(own("Amiga", "AMIG")))
        assertProblem(ValidationError.WRONG_CHARACTER, game(own("Amiga", "A-M")))
        assertProblem(ValidationError.TOO_SHORT, game(own(" ", "AMI")))
        // The code of a platform, and the code of a store.
        assertProblem(ValidationError.DUPLICATE, game(own("Clone", "gb")))
        assertProblem(ValidationError.DUPLICATE, game(own("Clone", "GOG")))
        assertProblem(ValidationError.DUPLICATE, game(own("Amiga", "AMI"), own("Amstrad", "AMI")))
        assertProblem(ValidationError.WRONG_FORMAT, game(GameEdition(GamePlatform.PC, GameCase.BIG_BOX, OwnPlatform("Amiga", "AMI"))))
    }

    @Test
    fun codeOfEditionComesFromPlatformOrUser() {
        assertEquals("PS5", GameEdition(GamePlatform.PLAYSTATION_5, GameCase.DIGITAL).code)
        assertEquals("AMI", own("Amiga", "AMI").code)
        assertEquals(null, GameEdition(GamePlatform.OTHER, GameCase.OTHER).code)
    }
}
