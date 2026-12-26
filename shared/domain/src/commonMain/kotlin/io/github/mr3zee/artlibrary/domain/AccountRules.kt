package io.github.mr3zee.artlibrary.domain

object AccountLimits {
    const val USER_NAME_MIN_LENGTH = 3
    const val USER_NAME_MAX_LENGTH = 30
    const val DISPLAY_NAME_MAX_LENGTH = 60
    const val PASSWORD_MIN_LENGTH = 10
    const val PASSWORD_MAX_LENGTH = 200

    /** So many accounts can one source of requests make on one day (P-065). */
    const val REGISTRATIONS_EACH_DAY = 20
}

/** Accepts `a` to `z`, digits, `_`, and `-`. Doesn't trim the text or change uppercase letters. */
fun validateUserName(text: String): Validation<String> = when {
    text.length < AccountLimits.USER_NAME_MIN_LENGTH -> Validation.Invalid(
        ValidationError.TOO_SHORT,
        "The user name has fewer than ${AccountLimits.USER_NAME_MIN_LENGTH} characters.",
    )

    text.length > AccountLimits.USER_NAME_MAX_LENGTH -> tooLong("The user name", AccountLimits.USER_NAME_MAX_LENGTH)
    !text.all { it in 'a'..'z' || it in '0'..'9' || it == '_' || it == '-' } -> Validation.Invalid(
        ValidationError.WRONG_CHARACTER,
        "A user name has only lowercase letters from a to z, digits, underscores, and hyphens.",
    )

    else -> Validation.Valid(text)
}

/** Trims the name. */
fun validateDisplayName(text: String): Validation<String> =
    validateLine("The display name", text, AccountLimits.DISPLAY_NAME_MAX_LENGTH)

/** Checks a new password. Accepts all characters and doesn't trim the text. Don't use it at sign-in. */
fun validatePassword(text: String): Validation<String> = when {
    text.length < AccountLimits.PASSWORD_MIN_LENGTH -> Validation.Invalid(
        ValidationError.TOO_SHORT,
        "The password has fewer than ${AccountLimits.PASSWORD_MIN_LENGTH} characters.",
    )

    text.length > AccountLimits.PASSWORD_MAX_LENGTH -> tooLong("The password", AccountLimits.PASSWORD_MAX_LENGTH)
    else -> Validation.Valid(text)
}
