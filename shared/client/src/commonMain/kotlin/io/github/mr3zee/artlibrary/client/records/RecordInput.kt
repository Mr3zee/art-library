package io.github.mr3zee.artlibrary.client.records

import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.api.records.toApi
import io.github.mr3zee.artlibrary.api.records.toDomain
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.domain.BUILT_IN_CODES
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.RecordLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.parseAuthors
import io.github.mr3zee.artlibrary.domain.proposePlatformCode
import io.github.mr3zee.artlibrary.domain.searchText
import io.github.mr3zee.artlibrary.domain.validateManualRecord
import io.github.mr3zee.artlibrary.domain.valueOrNull

/** [PEOPLE] are the directors of a film, the creators of a series, and the developers of a game. [RUNTIME] is in minutes. */
enum class RecordField { TITLE, ORIGINAL_TITLE, LANGUAGE, YEAR, PEOPLE, RUNTIME, PUBLISHERS }

fun recordFieldsOf(kind: ItemKind): List<RecordField> = RecordField.entries.filter {
    when (it) {
        RecordField.RUNTIME -> kind == ItemKind.FILM
        RecordField.PUBLISHERS -> kind == ItemKind.GAME
        else -> true
    }
}

enum class SeasonField { NUMBER, NAME, EPISODES, YEAR }

enum class EditionField { NAME, CODE }

/** @property id names the row while the user writes. It is no ID of the server. */
internal data class SeasonInput(val id: Int, val texts: Map<SeasonField, String>)

/** @property isCodeWritten the user wrote the code, so the app doesn't propose one any more */
internal data class EditionInput(
    val id: Int,
    val platform: GamePlatform,
    val case: GameCase,
    val name: String = "",
    val code: String = "",
    val isCodeWritten: Boolean = false,
) {
    fun toEdition() = GameEdition(platform, case, if (platform == GamePlatform.OTHER) OwnPlatform(name.trim(), code.trim().uppercase()) else null)
}

internal data class AdditionInput(val id: Int, val name: String, val kind: GamePartKind)

/**
 * The card of a film, a series, or a game as the user writes it.
 *
 * @property recordId the record that the card corrects, or `null` for a new one
 * @property isReadOnly nobody can change the record here
 * @property checked the fields and the IDs of the rows that can show a problem
 * @property showsAll the user tried to save, so each value can show a problem
 * @property nextId the ID of the next row
 */
internal data class RecordInput(
    val kind: ItemKind,
    val recordId: String? = null,
    val isReadOnly: Boolean = false,
    val texts: Map<RecordField, String> = emptyMap(),
    val seasons: List<SeasonInput> = emptyList(),
    val editions: List<EditionInput> = emptyList(),
    val additions: List<AdditionInput> = emptyList(),
    val checked: Set<Any> = emptySet(),
    val showsAll: Boolean = false,
    val nextId: Int = 1,
) {
    /** The user wrote nothing yet. */
    val isBlank: Boolean get() = texts.values.all { it.isBlank() } && seasons.isEmpty() && editions.isEmpty() && additions.isEmpty()

    fun names(field: RecordField): List<String> = parseAuthors(texts[field].orEmpty())

    /** Adds a season after the last one. The first season has the number 1. */
    fun withSeason(number: Int = nextNumber(), episodes: String = ""): RecordInput = copy(
        seasons = seasons + SeasonInput(nextId, mapOf(SeasonField.NUMBER to number.toString(), SeasonField.EPISODES to episodes)),
        nextId = nextId + 1,
    )

    private fun nextNumber(): Int = (numbers().maxOrNull() ?: 0) + 1

    fun numbers(): List<Int> = seasons.mapNotNull { it.texts[SeasonField.NUMBER]?.trim()?.toIntOrNull() }

    /** Returns `null` when a value has a problem. */
    fun toRequest(coverKey: String?): ManualRecordRequest? {
        if (fieldProblems().isNotEmpty() || seasonProblems().isNotEmpty() || editionProblems().isNotEmpty() || additionProblems().isNotEmpty()) return null
        fun number(field: RecordField) = optionalText(texts[field])?.toInt()
        val request = ManualRecordRequest(
            title = texts[RecordField.TITLE].orEmpty(),
            originalTitle = texts[RecordField.ORIGINAL_TITLE],
            originalLanguage = texts[RecordField.LANGUAGE]?.lowercase(),
            year = number(RecordField.YEAR),
            details = when (kind) {
                ItemKind.FILM -> RecordDetails.Film(names(RecordField.PEOPLE), number(RecordField.RUNTIME))
                ItemKind.SERIES -> RecordDetails.Series(names(RecordField.PEOPLE), seasons.map { it.toSeason() })
                ItemKind.GAME -> RecordDetails.Game(
                    names(RecordField.PEOPLE), names(RecordField.PUBLISHERS), editions.map { it.toEdition() }, additions.map { GamePart(it.name, it.kind) },
                )

                ItemKind.BOOK -> error("CardCatalogViewModel writes the card of a book.")
            },
        )
        val valid = validateManualRecord(request.toDomain()).valueOrNull() ?: return null
        return ManualRecordRequest(valid.title, valid.originalTitle, valid.originalLanguage, valid.year, coverKey, valid.details.toApi())
    }

    fun fieldProblems(): Map<RecordField, Message> = problems(recordFieldsOf(kind), ::problemOf)

    /** Checks one field with the rules for the complete record. */
    private fun problemOf(field: RecordField): Message? {
        val text = texts[field].orEmpty()
        val number = if (field == RecordField.YEAR || field == RecordField.RUNTIME) optionalText(text)?.let { it.toIntOrNull() ?: return ClientMessages.catalogNotANumber() } else null
        val film = RecordDetails.Film()
        val title = "T"
        val record = when (field) {
            RecordField.TITLE -> ManualRecordRequest(text, details = film)
            RecordField.ORIGINAL_TITLE -> ManualRecordRequest(title, originalTitle = text, details = film)
            RecordField.LANGUAGE -> ManualRecordRequest(title, originalLanguage = text.lowercase(), details = film)
            RecordField.YEAR -> ManualRecordRequest(title, year = number, details = film)
            RecordField.RUNTIME -> ManualRecordRequest(title, details = film.copy(runtimeMinutes = number))
            RecordField.PEOPLE, RecordField.PUBLISHERS -> ManualRecordRequest(title, details = film.copy(directors = parseAuthors(text)))
        }
        val error = record.error() ?: return null
        return when (field) {
            RecordField.TITLE, RecordField.ORIGINAL_TITLE -> lineProblem(error, RecordLimits.TITLE_MAX_LENGTH, ClientMessages.catalogTitleEmpty())
            RecordField.LANGUAGE -> ClientMessages.catalogLanguage()
            RecordField.YEAR -> yearProblem()
            RecordField.RUNTIME -> ClientMessages.catalogRuntimeRange(RecordLimits.RUNTIME_MINUTES.last)
            RecordField.PEOPLE, RecordField.PUBLISHERS ->
                if (parseAuthors(text).size > RecordLimits.MAX_NAMES) ClientMessages.catalogTooManyNames(RecordLimits.MAX_NAMES)
                else lineProblem(error, RecordLimits.NAME_MAX_LENGTH, ClientMessages.itemTextWrongCharacter())
        }
    }

    /** A new film keeps the seasons that the user wrote before they changed the kind, and they have no problems. */
    fun seasonProblems(): Map<Int, Map<SeasonField, Message>> {
        if (kind != ItemKind.SERIES) return emptyMap()
        val seen = mutableSetOf<Int>()
        return seasons.associate { season ->
            val number = season.number(SeasonField.NUMBER)
            val isTwice = number != null && !seen.add(number)
            season.id to problems(SeasonField.entries) { if (it == SeasonField.NUMBER && isTwice) ClientMessages.catalogSeasonTwice() else season.problemOf(it) }
        }.filterValues { it.isNotEmpty() }
    }

    /** A problem with the platform and its case is at [EditionField.NAME] too. */
    fun editionProblems(): Map<Int, Map<EditionField, Message>> {
        val seen = mutableSetOf<Any>()
        return editions.associate { edition ->
            val isTwice = !seen.add(listOf(edition.platform, edition.case, edition.toEdition().ownPlatform?.code))
            val others = editions.filter { it.id != edition.id && it.platform == GamePlatform.OTHER && searchText(it.name) != searchText(edition.name) }
            val code = edition.toEdition().ownPlatform?.code
            edition.id to problems(EditionField.entries) { field ->
                when {
                    field == EditionField.NAME && isTwice -> ClientMessages.catalogEditionTwice()
                    code == null -> null
                    field == EditionField.NAME -> nameProblem(edition.name)
                    code.length !in RecordLimits.OWN_CODE_LENGTH || code.any { !it.isLetterOrDigit() } -> ClientMessages.catalogPlatformCode()
                    code in BUILT_IN_CODES || others.any { it.toEdition().ownPlatform?.code == code } -> ClientMessages.catalogPlatformCodeUsed()
                    else -> null
                }
            }
        }.filterValues { it.isNotEmpty() }
    }

    private fun nameProblem(name: String): Message? =
        lineError(name, RecordLimits.PLATFORM_NAME_MAX_LENGTH)?.let { lineProblem(it, RecordLimits.PLATFORM_NAME_MAX_LENGTH, ClientMessages.catalogPlatformName()) }

    fun additionProblems(): Map<Int, Message> = additions.mapNotNull { addition ->
        lineError(addition.name, RecordLimits.TITLE_MAX_LENGTH)
            ?.let { addition.id to lineProblem(it, RecordLimits.TITLE_MAX_LENGTH, ClientMessages.catalogAdditionName()) }
    }.toMap()

    /**
     * Writes the name of an own platform. The code follows: of the same platform in another game, or a proposal.
     *
     * @param known the platforms that the user named in their games
     */
    fun withPlatformName(id: Int, name: String, known: List<OwnPlatform>): RecordInput {
        val others = editions.filter { it.id != id && it.platform == GamePlatform.OTHER }.map { OwnPlatform(it.name, it.code.trim().uppercase()) } + known
        val (same, taken) = others.partition { searchText(it.name) == searchText(name) }
        val code = same.firstOrNull()?.code ?: proposePlatformCode(name, taken.map { it.code }.toSet()).orEmpty()
        return withEdition(id) { if (it.isCodeWritten) it.copy(name = name) else it.copy(name = name, code = code) }
    }

    fun withEdition(id: Int, change: (EditionInput) -> EditionInput) = copy(editions = editions.map { if (it.id == id) change(it) else it })

    companion object {
        fun of(record: MediaRecord, kind: ItemKind): RecordInput {
            val details = record.details
            var id = 1
            return RecordInput(
                kind = kind,
                recordId = record.id,
                isReadOnly = !record.manual,
                texts = mapOf(
                    RecordField.TITLE to record.title,
                    RecordField.ORIGINAL_TITLE to record.originalTitle.orEmpty(),
                    RecordField.LANGUAGE to record.originalLanguage.orEmpty(),
                    RecordField.YEAR to record.year?.toString().orEmpty(),
                    RecordField.PEOPLE to writeNames(record.people),
                    RecordField.RUNTIME to (details as? RecordDetails.Film)?.runtimeMinutes?.toString().orEmpty(),
                    RecordField.PUBLISHERS to writeNames((details as? RecordDetails.Game)?.publishers.orEmpty()),
                ).filterKeys { it in recordFieldsOf(kind) },
                seasons = (details as? RecordDetails.Series)?.seasons.orEmpty().map { season ->
                    SeasonInput(
                        id++,
                        mapOf(
                            SeasonField.NUMBER to season.number.toString(),
                            SeasonField.NAME to season.name.orEmpty(),
                            SeasonField.EPISODES to season.episodes?.toString().orEmpty(),
                            SeasonField.YEAR to season.year?.toString().orEmpty(),
                        ),
                    )
                },
                editions = (details as? RecordDetails.Game)?.editions.orEmpty().map {
                    EditionInput(id++, it.platform, it.case, it.ownPlatform?.name.orEmpty(), it.ownPlatform?.code.orEmpty(), isCodeWritten = true)
                },
                additions = (details as? RecordDetails.Game)?.parts.orEmpty().map { AdditionInput(id++, it.name, it.kind) },
                nextId = id,
            )
        }
    }
}

internal val MediaRecord.people: List<String>
    get() = when (val details = details) {
        is RecordDetails.Film -> details.directors
        is RecordDetails.Series -> details.creators
        is RecordDetails.Game -> details.developers
    }

/** `parseAuthors` reads the same names from the text. A comma can belong to a name, and a semicolon can't. */
internal fun writeNames(names: List<String>): String = if (names.size == 1 && ',' in names.single()) "${names.single()};" else names.joinToString("; ")

private fun SeasonInput.number(field: SeasonField): Int? = texts[field]?.trim()?.toIntOrNull()

private fun SeasonInput.toSeason() =
    Season(checkNotNull(number(SeasonField.NUMBER)), texts[SeasonField.NAME], number(SeasonField.EPISODES), number(SeasonField.YEAR))

private fun SeasonInput.problemOf(field: SeasonField): Message? {
    val text = texts[field].orEmpty()
    if (field == SeasonField.NAME) return if (text.isBlank()) null else lineError(text, RecordLimits.SEASON_NAME_MAX_LENGTH)
        ?.let { lineProblem(it, RecordLimits.SEASON_NAME_MAX_LENGTH, ClientMessages.itemTextWrongCharacter()) }
    if (text.isBlank() && field != SeasonField.NUMBER) return null
    val number = number(field) ?: return ClientMessages.catalogNotANumber()
    return when (field) {
        SeasonField.NUMBER -> if (number in RecordLimits.SEASON_NUMBER) null else ClientMessages.catalogSeasonNumber(RecordLimits.SEASON_NUMBER.last.toString())
        SeasonField.EPISODES -> if (number in RecordLimits.EPISODES) null else ClientMessages.catalogEpisodesRange(RecordLimits.EPISODES.last)
        SeasonField.YEAR -> if (number in RecordLimits.YEAR) null else yearProblem()
        SeasonField.NAME -> null
    }
}

private fun <Field> problems(fields: List<Field>, problemOf: (Field) -> Message?): Map<Field, Message> =
    fields.mapNotNull { field -> problemOf(field)?.let { field to it } }.toMap()

/** A year isn't a quantity, so it gets no marks between its digits. */
private fun yearProblem() = ClientMessages.catalogYearRange(RecordLimits.YEAR.first.toString(), RecordLimits.YEAR.last.toString())

private fun lineProblem(error: ValidationError, max: Int, empty: Message): Message = when (error) {
    ValidationError.TOO_SHORT -> empty
    ValidationError.TOO_LONG -> ClientMessages.itemTextTooLong(max)
    else -> ClientMessages.itemTextWrongCharacter()
}

private fun ManualRecordRequest.error(): ValidationError? = (validateManualRecord(toDomain()) as? Validation.Invalid)?.error

private fun lineError(text: String, max: Int): ValidationError? = when {
    text.isBlank() -> ValidationError.TOO_SHORT
    text.trim().length > max -> ValidationError.TOO_LONG
    text.trim().any { it.isISOControl() } -> ValidationError.WRONG_CHARACTER
    else -> null
}
