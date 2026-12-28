package io.github.mr3zee.artlibrary.domain

object BookLimits {
    const val SEARCH_QUERY_MAX_LENGTH = 200
    const val SEARCH_MAX_RESULTS = 50
    const val SEARCH_DEFAULT_RESULTS = 20

    /** The number of ISBNs in one batch. */
    const val BATCH_MAX_ISBNS = 500

    /** 2 MiB. */
    const val COVER_MAX_BYTES = 2 * 1024 * 1024

    /** [COVER_MAX_BYTES] for a text. */
    const val COVER_MAX_MEGABYTES = COVER_MAX_BYTES / (1024 * 1024)

    /** The long side can be so many times longer than the short one. */
    const val COVER_MAX_SIDE_RATIO = 20

    /** The new covers of an account in 24 hours. The administrator can set another number. */
    const val MAX_NEW_COVERS_PER_DAY = 500

    /** Width times height. Check it with the size in the header of the image, before you decode the image. */
    const val COVER_MAX_PIXELS = 40_000_000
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
    /** An ISBN-10 or an ISBN-13. The check changes it to an ISBN-13 without separators. */
    val isbn13: String? = null,
)

/** Trims the query. */
fun validateSearchQuery(text: String): Validation<String> =
    validateLine(ValueName.SEARCH_TEXT, text, BookLimits.SEARCH_QUERY_MAX_LENGTH)

fun validateSearchLimit(limit: Int): Validation<Int> =
    validateNumber(ValueName.RESULT_COUNT, limit, 1..BookLimits.SEARCH_MAX_RESULTS)

/** Checks the number of ISBNs for a batch, with duplicates. */
fun validateBatchSize(size: Int): Validation<Int> =
    validateNumber(ValueName.ISBN_COUNT, size, 1..BookLimits.BATCH_MAX_ISBNS)

/** Checks the key that a client chooses for a batch: 1 to 64 letters, digits, underscores, and hyphens. */
fun validateBatchKey(key: String): Validation<String> =
    validateKey(ValueName.BATCH_KEY, key, BATCH_KEY)

/** Checks the key of an edition in Open Library, for example `OL7353617M`. */
fun validateOpenLibraryKey(key: String): Validation<String> =
    validateKey(ValueName.SOURCE_KEY, key, OPEN_LIBRARY_KEY)

/** Checks the ID of a volume in Google Books: 1 to 40 letters, digits, underscores, and hyphens. */
fun validateGoogleBooksKey(key: String): Validation<String> =
    validateKey(ValueName.SOURCE_KEY, key, GOOGLE_BOOKS_KEY)

private val BATCH_KEY = Regex("[A-Za-z0-9_-]{1,64}")
private val OPEN_LIBRARY_KEY = Regex("OL[1-9][0-9]{0,11}M")
private val GOOGLE_BOOKS_KEY = Regex("[A-Za-z0-9_-]{1,40}")

private fun validateKey(value: ValueName, key: String, format: Regex): Validation<String> =
    if (format.matches(key)) Validation.Valid(key) else Validation.Invalid(ValidationError.WRONG_FORMAT, value)

/**
 * Checks each value and trims each text. A blank optional text becomes `null`. The result doesn't have
 * blank authors. When several values are wrong, the result has the first problem.
 */
fun validateManualEdition(edition: ManualEdition): Validation<ManualEdition> {
    val subtitle = optionalText(edition.subtitle)
    val authors = edition.authors.map { it.trim() }.filter { it.isNotEmpty() }
    val publisher = optionalText(edition.publisher)
    val publishDate = optionalText(edition.publishDate)
    val language = optionalText(edition.language)
    val isbn = optionalText(edition.isbn13)?.let(Isbn13::parse)
    val title = validateLine(ValueName.TITLE, edition.title, ManualEditionLimits.TITLE_MAX_LENGTH)

    val checks = sequence {
        yield(title)
        subtitle?.let { yield(validateLine(ValueName.SUBTITLE, it, ManualEditionLimits.TITLE_MAX_LENGTH)) }
        if (authors.size > ManualEditionLimits.MAX_AUTHORS) {
            yield(Validation.Invalid(ValidationError.TOO_LONG, ValueName.AUTHORS, max = ManualEditionLimits.MAX_AUTHORS))
        }
        for (author in authors) {
            yield(validateLine(ValueName.AUTHOR, author, ManualEditionLimits.AUTHOR_MAX_LENGTH))
        }
        publisher?.let { yield(validateLine(ValueName.PUBLISHER, it, ManualEditionLimits.PUBLISHER_MAX_LENGTH)) }
        publishDate?.let { yield(PartialDate.parse(it)) }
        edition.pageCount?.let { yield(validateNumber(ValueName.PAGE_COUNT, it, ManualEditionLimits.PAGE_COUNT)) }
        language?.let { yield(validateLanguage(it)) }
        edition.heightMm?.let { yield(validateNumber(ValueName.HEIGHT, it, ManualEditionLimits.SIZE_MM)) }
        edition.widthMm?.let { yield(validateNumber(ValueName.WIDTH, it, ManualEditionLimits.SIZE_MM)) }
        edition.thicknessMm?.let {
            yield(validateNumber(ValueName.THICKNESS, it, ManualEditionLimits.SIZE_MM))
        }
        if (isbn is IsbnParseResult.Invalid) {
            yield(Validation.Invalid(ValidationError.WRONG_FORMAT, ValueName.ISBN))
        }
    }
    checks.filterIsInstance<Validation.Invalid>().firstOrNull()?.let { return it }
    return Validation.Valid(
        edition.copy(
            title = edition.title.trim(),
            subtitle = subtitle,
            authors = authors,
            publisher = publisher,
            publishDate = publishDate,
            language = language,
            isbn13 = (isbn as? IsbnParseResult.Valid)?.isbn?.value,
        ),
    )
}

internal fun validateLanguage(code: String): Validation<String> =
    if (code.length in 2..3 && code.all { it in 'a'..'z' }) Validation.Valid(code)
    else Validation.Invalid(ValidationError.WRONG_FORMAT, ValueName.LANGUAGE)
