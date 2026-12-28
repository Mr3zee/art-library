package io.github.mr3zee.artlibrary.domain

/** The limits for a film, a series, or a game that a user types. */
object RecordLimits {
    const val TITLE_MAX_LENGTH = ManualEditionLimits.TITLE_MAX_LENGTH

    /** For a person and a company. */
    const val NAME_MAX_LENGTH = ManualEditionLimits.AUTHOR_MAX_LENGTH
    const val MAX_NAMES = ManualEditionLimits.MAX_AUTHORS

    /** The first films are from the 1870s. A film that isn't out yet has a year too. */
    val YEAR = 1870..2100

    /** The longest film has 857 hours. */
    val RUNTIME_MINUTES = 1..60_000

    const val MAX_SEASONS = 150

    /** 0 is the specials. Some series count their seasons by the year. */
    val SEASON_NUMBER = 0..9_999
    const val SEASON_NAME_MAX_LENGTH = 100
    val EPISODES = 0..10_000

    const val MAX_GAME_EDITIONS = 50
    const val MAX_GAME_PARTS = 100
    const val PLATFORM_NAME_MAX_LENGTH = 60
    val OWN_CODE_LENGTH = 2..3

    /** Books by hand count too. This is the default of the server, and an instance can have another value. */
    const val MAX_NEW_RECORDS_PER_DAY = 500
}

/** A film, a series, or a game that a user types. */
data class ManualRecord(
    val title: String,
    val originalTitle: String? = null,
    /** ISO 639 code in lowercase, as in [ManualEdition.language]. */
    val originalLanguage: String? = null,
    /** The year of the first release. For a series, the year of its first episode. */
    val year: Int? = null,
    val details: RecordDetails,
)

/** The facts that only one kind of record has. */
sealed interface RecordDetails {
    val kind: ItemKind

    data class Film(val directors: List<String> = emptyList(), val runtimeMinutes: Int? = null) : RecordDetails {
        override val kind get() = ItemKind.FILM
    }

    /** @property seasons in the order of their numbers. A season can be missing: the user writes only what they know. */
    data class Series(val creators: List<String> = emptyList(), val seasons: List<Season> = emptyList()) : RecordDetails {
        override val kind get() = ItemKind.SERIES
    }

    data class Game(
        val developers: List<String> = emptyList(),
        val publishers: List<String> = emptyList(),
        val editions: List<GameEdition> = emptyList(),
        val parts: List<GamePart> = emptyList(),
    ) : RecordDetails {
        override val kind get() = ItemKind.GAME
    }
}

/**
 * @property number 0 is the specials
 * @property episodes `null` when nobody knows it. 0 is a season without an episode yet.
 */
data class Season(val number: Int, val name: String? = null, val episodes: Int? = null, val year: Int? = null)

/**
 * One form in which a game came out.
 *
 * @property ownPlatform only for [GamePlatform.OTHER]. `null`: the user didn't name the platform, and the spine has no code.
 */
data class GameEdition(val platform: GamePlatform, val case: GameCase, val ownPlatform: OwnPlatform? = null) {
    /** The mark on the spine, except for a PC game from a store. */
    val code: String? get() = platform.code ?: ownPlatform?.code
}

/** An addition to a game. It isn't an item of its own. */
data class GamePart(val name: String, val kind: GamePartKind)

/** The names are part of the HTTP API and of the contract of `catalog`. */
enum class GamePartKind { DLC, EXPANSION }

/** Checks a year in a search. */
fun validateRecordYear(year: Int): Validation<Int> = validateNumber(ValueName.YEAR, year, RecordLimits.YEAR)

/**
 * Checks each value and trims each text. A blank optional text becomes `null`, a blank name disappears, a code gets capital letters, and the
 * seasons get the order of their numbers. When several values are wrong, the result has the first problem.
 */
fun validateManualRecord(record: ManualRecord): Validation<ManualRecord> = checked {
    record.copy(
        title = line(ValueName.TITLE, record.title, RecordLimits.TITLE_MAX_LENGTH),
        originalTitle = optionalLine(ValueName.ORIGINAL_TITLE, record.originalTitle, RecordLimits.TITLE_MAX_LENGTH),
        originalLanguage = optionalText(record.originalLanguage)?.let { validateLanguage(it).orStop() },
        year = record.year?.let { number(ValueName.YEAR, it, RecordLimits.YEAR) },
        details = when (val details = record.details) {
            is RecordDetails.Film -> film(details)
            is RecordDetails.Series -> series(details)
            is RecordDetails.Game -> game(details)
        },
    )
}

private fun RecordCheck.film(film: RecordDetails.Film) = RecordDetails.Film(
    directors = names(ValueName.DIRECTORS, film.directors),
    runtimeMinutes = film.runtimeMinutes?.let { number(ValueName.RUNTIME, it, RecordLimits.RUNTIME_MINUTES) },
)

private fun RecordCheck.series(series: RecordDetails.Series): RecordDetails.Series {
    count(ValueName.SEASONS, series.seasons, RecordLimits.MAX_SEASONS)
    val seasons = series.seasons.map { season ->
        Season(
            number = number(ValueName.SEASON_NUMBER, season.number, RecordLimits.SEASON_NUMBER),
            name = optionalLine(ValueName.SEASON_NAME, season.name, RecordLimits.SEASON_NAME_MAX_LENGTH),
            episodes = season.episodes?.let { number(ValueName.EPISODES, it, RecordLimits.EPISODES) },
            year = season.year?.let { number(ValueName.YEAR, it, RecordLimits.YEAR) },
        )
    }
    noDuplicate(ValueName.SEASONS, seasons) { it.number }
    return RecordDetails.Series(names(ValueName.CREATORS, series.creators), seasons.sortedBy { it.number })
}

private fun RecordCheck.game(game: RecordDetails.Game): RecordDetails.Game {
    count(ValueName.EDITIONS, game.editions, RecordLimits.MAX_GAME_EDITIONS)
    count(ValueName.PARTS, game.parts, RecordLimits.MAX_GAME_PARTS)
    val editions = game.editions.map { it.copy(ownPlatform = ownPlatform(it)) }
    noDuplicate(ValueName.EDITIONS, editions) { Triple(it.platform, it.case, it.ownPlatform?.code) }
    // One code is one platform, also inside of one game.
    noDuplicate(ValueName.PLATFORM_CODE, editions.mapNotNull { it.ownPlatform }.distinctBy { it.code to searchText(it.name) }) { it.code }
    return RecordDetails.Game(
        developers = names(ValueName.DEVELOPERS, game.developers),
        publishers = names(ValueName.PUBLISHERS, game.publishers),
        editions = editions,
        parts = game.parts.map { it.copy(name = line(ValueName.PART_NAME, it.name, RecordLimits.TITLE_MAX_LENGTH)) },
    )
}

internal fun RecordCheck.ownPlatform(edition: GameEdition): OwnPlatform? {
    val platform = edition.ownPlatform ?: return null
    if (edition.platform != GamePlatform.OTHER) stop(ValidationError.WRONG_FORMAT, ValueName.PLATFORM_NAME)
    val code = platform.code.trim().uppercase()
    return when {
        code.length < RecordLimits.OWN_CODE_LENGTH.first -> stop(ValidationError.TOO_SHORT, ValueName.PLATFORM_CODE, min = RecordLimits.OWN_CODE_LENGTH.first)
        code.length > RecordLimits.OWN_CODE_LENGTH.last -> stop(ValidationError.TOO_LONG, ValueName.PLATFORM_CODE, max = RecordLimits.OWN_CODE_LENGTH.last)
        code.any { !it.isLetterOrDigit() } -> stop(ValidationError.WRONG_CHARACTER, ValueName.PLATFORM_CODE)
        code in BUILT_IN_CODES -> stop(ValidationError.DUPLICATE, ValueName.PLATFORM_CODE)
        else -> OwnPlatform(line(ValueName.PLATFORM_NAME, platform.name, RecordLimits.PLATFORM_NAME_MAX_LENGTH), code)
    }
}

/** The first problem ends the check. */
internal class RecordCheck {
    class Stop(val problem: Validation.Invalid) : Exception()

    fun stop(error: ValidationError, value: ValueName, min: Int? = null, max: Int? = null): Nothing =
        throw Stop(Validation.Invalid(error, value, min, max))

    fun <T : Any> Validation<T>.orStop(): T = when (this) {
        is Validation.Valid -> value
        is Validation.Invalid -> throw Stop(this)
    }

    fun line(value: ValueName, text: String, maxLength: Int): String = validateLine(value, text, maxLength).orStop()

    fun optionalLine(value: ValueName, text: String?, maxLength: Int): String? = optionalText(text)?.let { line(value, it, maxLength) }

    fun number(value: ValueName, number: Int, range: IntRange): Int = validateNumber(value, number, range).orStop()

    fun count(value: ValueName, values: List<*>, max: Int) {
        if (values.size > max) stop(ValidationError.TOO_LONG, value, max = max)
    }

    fun names(role: ValueName, names: List<String>): List<String> {
        val written = names.filter { it.isNotBlank() }
        count(role, written, RecordLimits.MAX_NAMES)
        return written.map { line(role, it, RecordLimits.NAME_MAX_LENGTH) }
    }

    fun <T> noDuplicate(value: ValueName, values: List<T>, key: (T) -> Any) {
        if (values.distinctBy(key).size < values.size) stop(ValidationError.DUPLICATE, value)
    }
}

internal fun <T> checked(check: RecordCheck.() -> T): Validation<T> = try {
    Validation.Valid(RecordCheck().check())
} catch (e: RecordCheck.Stop) {
    e.problem
}
