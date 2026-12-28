package io.github.mr3zee.artlibrary.domain

object LetterLimits {
    const val ID_MAX_LENGTH = 100

    /** So many opened letters can an account have. */
    const val MAX_OPENED = 1000

    /** So many IDs can one call have, in both lists together. They fit into a body of the routes of the account. */
    const val MAX_IDS_IN_CALL = 100
}

private val LETTER_ID = Regex("[A-Za-z0-9:.-]+")

/** Checks all IDs of one call. The result never says which ID is wrong. */
fun validateLetterIds(ids: List<String>): Validation<List<String>> = when {
    ids.size > LetterLimits.MAX_IDS_IN_CALL ->
        Validation.Invalid(ValidationError.OUT_OF_RANGE, ValueName.LETTER_COUNT, 0, LetterLimits.MAX_IDS_IN_CALL)

    ids.any { it.length > LetterLimits.ID_MAX_LENGTH } -> tooLong(ValueName.LETTER_ID, LetterLimits.ID_MAX_LENGTH)
    !ids.all(LETTER_ID::matches) -> Validation.Invalid(ValidationError.WRONG_FORMAT, ValueName.LETTER_ID)
    else -> Validation.Valid(ids)
}
