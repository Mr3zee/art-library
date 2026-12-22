package io.github.mr3zee.artlibrary.domain

object BookLimits {
    const val SEARCH_QUERY_MAX_LENGTH = 200
    const val SEARCH_MAX_RESULTS = 50
    const val SEARCH_DEFAULT_RESULTS = 20
    const val SOURCE_KEY_MAX_LENGTH = 200

    /** 2 MiB. */
    const val COVER_MAX_BYTES = 2 * 1024 * 1024
    val COVER_CONTENT_TYPES = setOf("image/jpeg", "image/png", "image/webp")
}

object ManualEditionLimits {
    const val TITLE_MAX_LENGTH = 500
    const val AUTHOR_MAX_LENGTH = 200
    const val MAX_AUTHORS = 50
    const val PUBLISHER_MAX_LENGTH = 200
    val PAGE_COUNT = 1..20_000
    val SIZE_MM = 1..2_000
}

/** The metadata of a book that a user types. */
data class ManualEdition(
    val title: String,
    val subtitle: String? = null,
    val authors: List<String> = emptyList(),
    val publisher: String? = null,
    /** The text form of [PartialDate]. */
    val publishDate: String? = null,
    val pageCount: Int? = null,
    /** ISO 639 code in lowercase: 2 letters, or 3 letters when the language has no code with 2 letters. */
    val language: String? = null,
    val heightMm: Int? = null,
    val widthMm: Int? = null,
    val thicknessMm: Int? = null,
)

/** Trims the query. */
fun validateSearchQuery(text: String): Validation<String> =
    validateLine("The search text", text, BookLimits.SEARCH_QUERY_MAX_LENGTH)

fun validateSearchLimit(limit: Int): Validation<Int> =
    validateNumber("The number of results", limit, 1..BookLimits.SEARCH_MAX_RESULTS)

/**
 * Checks each value and trims each text. A blank optional text becomes `null`, and blank authors are
 * dropped. The result has the first problem.
 */
fun validateManualEdition(edition: ManualEdition): Validation<ManualEdition> {
    val subtitle = edition.subtitle?.trim()?.ifEmpty { null }
    val authors = edition.authors.map { it.trim() }.filter { it.isNotEmpty() }
    val publisher = edition.publisher?.trim()?.ifEmpty { null }
    val title = validateLine("The title", edition.title, ManualEditionLimits.TITLE_MAX_LENGTH)

    val checks = sequence {
        yield(title)
        subtitle?.let { yield(validateLine("The subtitle", it, ManualEditionLimits.TITLE_MAX_LENGTH)) }
        if (authors.size > ManualEditionLimits.MAX_AUTHORS) {
            val message = "The book has more than ${ManualEditionLimits.MAX_AUTHORS} authors."
            yield(Validation.Invalid(ValidationError.TOO_LONG, message))
        }
        for (author in authors) {
            yield(validateLine("The name of an author", author, ManualEditionLimits.AUTHOR_MAX_LENGTH))
        }
        publisher?.let { yield(validateLine("The publisher", it, ManualEditionLimits.PUBLISHER_MAX_LENGTH)) }
        edition.publishDate?.let { yield(PartialDate.parse(it)) }
        edition.pageCount?.let { yield(validateNumber("The number of pages", it, ManualEditionLimits.PAGE_COUNT)) }
        edition.language?.let { yield(validateLanguage(it)) }
        edition.heightMm?.let { yield(validateNumber("The height in millimeters", it, ManualEditionLimits.SIZE_MM)) }
        edition.widthMm?.let { yield(validateNumber("The width in millimeters", it, ManualEditionLimits.SIZE_MM)) }
        edition.thicknessMm?.let {
            yield(validateNumber("The thickness in millimeters", it, ManualEditionLimits.SIZE_MM))
        }
    }
    checks.filterIsInstance<Validation.Invalid>().firstOrNull()?.let { return it }
    return Validation.Valid(
        edition.copy(title = edition.title.trim(), subtitle = subtitle, authors = authors, publisher = publisher),
    )
}

private fun validateLanguage(code: String): Validation<String> =
    if (code.length in 2..3 && code.all { it in 'a'..'z' }) Validation.Valid(code)
    else Validation.Invalid(ValidationError.WRONG_FORMAT, "A language is an ISO 639 code, for example en.")
