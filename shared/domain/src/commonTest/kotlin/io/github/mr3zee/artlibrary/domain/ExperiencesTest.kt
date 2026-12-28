package io.github.mr3zee.artlibrary.domain

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ExperiencesTest {
    private val pc = GameCopy(GameEdition(GamePlatform.PC, GameCase.DIGITAL), GameStore.GOG)
    private val amiga = GameCopy(GameEdition(GamePlatform.OTHER, GameCase.BIG_BOX, OwnPlatform("Amiga", "AMI")))

    private fun isValid(result: Validation<Any>) = result.valueOrNull() != null

    private fun games(edition: GameCopy?, vararg copies: GameCopy) = Copies(edition, copies.map(Holding::Game))

    @Test
    fun eachKindHasItsOwnStatuses() {
        val shared = listOf(BuiltInStatus.NOT_STARTED, BuiltInStatus.IN_PROGRESS, BuiltInStatus.FINISHED, BuiltInStatus.POSTPONED, BuiltInStatus.DROPPED)
        assertEquals(shared, builtInStatusesOf(ItemKind.BOOK))
        assertEquals(shared, builtInStatusesOf(ItemKind.FILM))
        assertEquals(shared + BuiltInStatus.WAITING, builtInStatusesOf(ItemKind.SERIES))
        assertEquals(shared + BuiltInStatus.ENDLESS, builtInStatusesOf(ItemKind.GAME))
        // The wing of the films also has the series.
        assertEquals(listOf(shared, shared, shared + BuiltInStatus.ENDLESS), listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES).map { builtInStatusesOf(it) })
    }

    @Test
    fun theOwnTotalReplacesTheSumOfThePlays() {
        assertNull(totalMinutes(own = null, plays = listOf(null, null)))
        assertEquals(90, totalMinutes(own = null, plays = listOf(60, null, 30)))
        assertEquals(45, totalMinutes(own = 45, plays = listOf(60, 30)))
        assertEquals(0, totalMinutes(own = 0, plays = listOf(60)))
        // The sum has space for more than the limit of one number.
        assertEquals(6_000_000_000, totalMinutes(own = null, plays = List(1_000) { 6_000_000 }))
    }

    @Test
    fun checksTheNumbers() {
        assertEquals(listOf(false, true, true, false), listOf(-1, 0, 6_000_000, 6_000_001).map { isValid(validatePlayMinutes(it)) })
        assertEquals(listOf(false, true, true, false), listOf(-1, 0, 9_999, 10_000).map { isValid(validateSeasonNumber(it)) })
        assertEquals(listOf(false, true, true, false), listOf(-1, 0, 10_000, 10_001).map { isValid(validateEpisodesSeen(it)) })
    }

    @Test
    fun aCropStaysOnTheCover() {
        for (crop in listOf(CoverCrop(0, 0, 10_000), CoverCrop(10_000, 9_999, 1))) assertTrue(isValid(validateCoverCrop(crop)), "$crop")
        for (crop in listOf(CoverCrop(-1, 0, 1), CoverCrop(10_001, 0, 1), CoverCrop(0, -1, 1), CoverCrop(0, 0, 0), CoverCrop(0, 1, 10_000))) {
            assertTrue(!isValid(validateCoverCrop(crop)), "$crop")
        }
    }

    @Test
    fun thePartsOfACoverNeedTheKeyOfTheirPicture() {
        val part = CoverCrop(0, 0, 10_000)
        for (key in listOf("a", "0f".repeat(32), "cover-1", "x".repeat(100))) assertTrue(isValid(validateCoverCrops(CoverCrops(key, poster = part))), key)
        for (key in listOf("", " ", "../a", "ключ", "x".repeat(101))) assertTrue(!isValid(validateCoverCrops(CoverCrops(key, poster = part))), key)
    }

    @Test
    fun checksEachPartOfACover() {
        val (good, wrong) = CoverCrop(0, 0, 10_000) to CoverCrop(0, 1, 10_000)
        assertTrue(isValid(validateCoverCrops(CoverCrops("a", good, good, good))))
        for (crops in listOf(CoverCrops("a", standing = wrong), CoverCrops("a", good, lying = wrong), CoverCrops("a", good, good, wrong), CoverCrops("a"))) {
            assertTrue(!isValid(validateCoverCrops(crops)), "$crops")
        }
    }

    private fun assertPart(left: Double, top: Double, width: Double, height: Double, part: CoverPart) {
        val pairs = listOf(left to part.left, top to part.top, width to part.width, height to part.height)
        assertTrue(pairs.all { (expected, actual) -> abs(expected - actual) < 1e-9 }, "$part")
    }

    /** A poster of 2:3 and a label of 2:3: each part has the proportions of the complete picture. */
    @Test
    fun thePartHasTheProportionsOfItsPlace() {
        val poster = 2.0 / 3
        assertPart(0.0, 0.0, 1.0, 1.0, CoverCrop(0, 0, 10_000).partFor(poster, poster))
        assertPart(0.25, 0.1, 0.5, 0.5, CoverCrop(2_500, 1_000, 5_000).partFor(poster, poster))
        // A photo that is wider than the label.
        assertPart(0.2, 0.0, 0.5, 1.0, CoverCrop(2_000, 0, 10_000).partFor(4.0 / 3, poster))
    }

    @Test
    fun aPartThatIsTooWideGetsLowerAroundItsMiddle() = assertPart(0.0, 0.25, 1.0, 0.5, CoverCrop(0, 0, 10_000).partFor(1.0, 2.0))

    @Test
    fun aPartNeverLeavesThePicture() {
        for (left in listOf(0, 3_333, 10_000)) for ((top, height) in listOf(0 to 10_000, 0 to 1, 9_999 to 1, 3_333 to 6_667)) {
            for (coverRatio in listOf(0.3, 2.0 / 3, 1.0, 3.0)) for (shapeRatio in listOf(0.1, 2.0 / 3, 1.0, 9.0)) {
                val part = CoverCrop(left, top, height).partFor(coverRatio, shapeRatio)
                val isInside = part.left >= 0 && part.top >= 0 && part.left + part.width <= 1 + 1e-9 && part.top + part.height <= 1 + 1e-9
                assertTrue(isInside && part.width > 0 && part.height > 0, "$left $top $height $coverRatio $shapeRatio $part")
                assertTrue(abs(part.width * coverRatio / part.height - shapeRatio) < 1e-9, "$part")
            }
        }
    }

    @Test
    fun aChosenPartHasAtLeastAThirdOfThePicture() {
        fun poster(height: Int) = isValid(validateCoverCrops(CoverCrops("a", poster = CoverCrop(0, 0, height))))
        fun front(size: Int) = isValid(validateCoverCrops(CoverCrops("a", front = FrontCrop(0, 10_000, size))))
        assertEquals(listOf(false, true, true, false), listOf(3_332, 3_333, 10_000, 10_001).map(::poster))
        assertEquals(listOf(false, true, true, false), listOf(3_332, 3_333, 10_000, 10_001).map(::front))
        assertTrue(isValid(validateCoverCrops(CoverCrops("a", CoverCrop(0, 0, 1), CoverCrop(0, 0, 1)))))
        for ((x, y) in listOf(-1 to 0, 10_001 to 0, 0 to -1, 0 to 10_001)) assertTrue(!isValid(validateFrontCrop(FrontCrop(x, y, 5_000))), "$x $y")
    }

    @Test
    fun thePartOfAFrontFitsEachShape() {
        val poster = 2.0 / 3
        // A wide front has the complete width, and a narrow one the complete height.
        assertPart(0.0, 0.375, 1.0, 0.25, FrontCrop(5_000, 5_000, 10_000).partFor(poster, 8.0 / 3))
        assertPart(0.25, 0.0, 0.5, 1.0, FrontCrop(5_000, 5_000, 10_000).partFor(poster, 1.0 / 3))
        // At an edge, the part moves back into the picture.
        assertPart(0.5, 0.875, 0.5, 0.125, FrontCrop(10_000, 10_000, 5_000).partFor(poster, 8.0 / 3))
        for (x in listOf(0, 3_333, 10_000)) for (size in listOf(3_333, 10_000)) for (coverRatio in listOf(0.3, poster, 3.0)) for (shapeRatio in listOf(0.48, 1.0, 3.4)) {
            val part = FrontCrop(x, x, size).partFor(coverRatio, shapeRatio)
            assertTrue(part.left >= 0 && part.top >= 0 && part.left + part.width <= 1 + 1e-9 && part.top + part.height <= 1 + 1e-9, "$part")
            assertTrue(abs(part.width * coverRatio / part.height - shapeRatio) < 1e-9, "$part")
        }
    }

    /** P-252 and P-259. */
    @Test
    fun theFrontFollowsThePosterUntilTheUserMovesIt() {
        val (poster, front) = CoverCrop(2_000, 4_000, 5_000) to FrontCrop(1, 2, 3_333)
        assertNull(CoverCrops("a", standing = poster).frontOn(2.0 / 3))
        assertEquals(FrontCrop(4_500, 6_500, 10_000), CoverCrops("a", poster = poster).frontOn(2.0 / 3))
        assertEquals(front, CoverCrops("a", poster = poster, front = front).frontOn(2.0 / 3))
    }

    @Test
    fun cleansTheCopies() {
        val typed = GameCopy(GameEdition(GamePlatform.OTHER, GameCase.BIG_BOX, OwnPlatform(" Amiga ", "ami")))
        assertEquals(games(amiga, pc), validateCopies(games(typed, pc)).valueOrNull())
        assertEquals(Copies(), validateCopies(Copies()).valueOrNull())
    }

    @Test
    fun theSameCopyIsThereOnlyOnce() {
        val named = amiga.copy(edition = amiga.edition.copy(ownPlatform = OwnPlatform("Amiga 500", "AMI")))
        for (copies in listOf(games(pc, pc), games(null, pc, pc), games(amiga, named))) assertTrue(!isValid(validateCopies(copies)), "$copies")
        assertTrue(isValid(validateCopies(games(pc, pc.copy(store = GameStore.STEAM), pc.copy(store = null)))))
        assertTrue(!isValid(validateCopies(Copies(holdings = List(2) { Holding.Video(VideoMedium.DVD) }))))
    }

    @Test
    fun onlyAGameForThePcHasAStore() {
        val console = GameCopy(GameEdition(GamePlatform.PLAYSTATION_5, GameCase.BLU_RAY_CASE), GameStore.STEAM)
        assertTrue(!isValid(validateGameCopy(console)))
        assertTrue(isValid(validateGameCopy(console.copy(store = null))))
    }

    @Test
    fun theCopiesSuitTheKind() {
        val video = Copies(holdings = listOf(Holding.Video(VideoMedium.VHS)))
        fun kinds(copies: Copies) = ItemKind.entries.filter { copies.suit(it) }
        assertEquals(listOf(ItemKind.FILM, ItemKind.SERIES), kinds(video))
        assertEquals(listOf(ItemKind.GAME), kinds(games(pc)))
        assertEquals(listOf(ItemKind.GAME), kinds(games(null, pc)))
        assertEquals(ItemKind.entries, kinds(Copies()))
    }
}
