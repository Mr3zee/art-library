package io.github.mr3zee.artlibrary.domain

object LibraryLimits {
    const val SHELF_NAME_MAX_LENGTH = 60
    const val CUSTOM_STATUS_NAME_MAX_LENGTH = 30
    const val MAX_CUSTOM_STATUSES = 20
    const val REVIEW_MAX_LENGTH = 10_000
    const val PRIVATE_NOTES_MAX_LENGTH = 10_000

    /** The default of the server. An instance can have another value. The size of the crate in the room is much smaller. */
    const val MAX_CRATE_ITEMS = 64

    /** The space on the ring for the labels of removed shelves. */
    const val MAX_OLD_SHELVES = 10

    /** The space for cut ribbons at the foot of the ribbon card. */
    const val MAX_CUT_STATUSES = 20

    /** The crossed-out lines of one book. The default of the server. An instance can have another value. */
    const val MAX_CROSSED_OUT_LINES = 50
}

/** The name of the shelf that each new wing for books has. */
const val FIRST_SHELF_NAME = "My books"

/** The name of the shelf that each new wing has. */
fun firstShelfName(wing: Wing): String = when (wing) {
    Wing.BOOKS -> FIRST_SHELF_NAME
    Wing.VIDEO -> "My films"
    Wing.GAMES -> "My games"
}

/** Trims the name. */
fun validateShelfName(text: String): Validation<String> =
    validateLine("The shelf name", text, LibraryLimits.SHELF_NAME_MAX_LENGTH)

/** Trims the name. */
fun validateCustomStatusName(text: String): Validation<String> =
    validateLine("The status name", text, LibraryLimits.CUSTOM_STATUS_NAME_MAX_LENGTH)

/** Trims the review and keeps its line breaks. The result is empty for a blank review, which means "not set". */
fun validateReview(text: String?): Validation<String> =
    validateLongText("The review", text, LibraryLimits.REVIEW_MAX_LENGTH)

/** Trims the notes and keeps their line breaks. The result is empty for blank notes, which means "not set". */
fun validatePrivateNotes(text: String?): Validation<String> =
    validateLongText("The private note", text, LibraryLimits.PRIVATE_NOTES_MAX_LENGTH)

private fun validateLongText(name: String, text: String?, maxLength: Int): Validation<String> {
    val trimmed = optionalText(text).orEmpty()
    return when {
        trimmed.length > maxLength -> tooLong(name, maxLength)
        // Postgres doesn't store the character U+0000.
        trimmed.any { it.isISOControl() && it !in "\n\r\t" } ->
            Validation.Invalid(ValidationError.WRONG_CHARACTER, "$name has a control character.")

        else -> Validation.Valid(trimmed)
    }
}

/**
 * Returns the position for an entity that a call puts into a list of [size] entities. For a move, the list
 * doesn't have the moved entity. An [index] after the end of the list means the end of the list.
 */
fun validateIndex(index: Int, size: Int): Validation<Int> =
    if (index < 0) Validation.Invalid(ValidationError.OUT_OF_RANGE, "The position is negative.")
    else Validation.Valid(index.coerceAtMost(size))
