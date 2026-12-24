package io.github.mr3zee.artlibrary.domain

/** The result of a check of a value from the user. */
sealed interface Validation<out T> {
    /** @property value the normalized value. Use it in place of the input. */
    data class Valid<out T>(val value: T) : Validation<T>

    /** @property message the text for the user */
    data class Invalid(val error: ValidationError, val message: String) : Validation<Nothing>
}

enum class ValidationError {
    TOO_SHORT,
    TOO_LONG,
    WRONG_CHARACTER,
    WRONG_FORMAT,
    OUT_OF_RANGE,

    /** Another value of the same list has it, or the library itself. */
    DUPLICATE,
}

fun <T : Any> Validation<T>.valueOrNull(): T? = (this as? Validation.Valid)?.value

/** Trims an optional text. A blank text means "not set" and becomes `null`. */
fun optionalText(text: String?): String? = text?.trim()?.ifEmpty { null }

/**
 * Trims [text] and checks its length. The length counts UTF-16 code units, as [String.length] does.
 *
 * @param name the name of the value at the start of the message, for example `The title`
 */
internal fun validateLine(name: String, text: String, maxLength: Int): Validation<String> {
    val trimmed = text.trim()
    return when {
        trimmed.isEmpty() -> Validation.Invalid(ValidationError.TOO_SHORT, "$name is empty.")
        trimmed.length > maxLength -> tooLong(name, maxLength)
        trimmed.any { it.isISOControl() } ->
            Validation.Invalid(ValidationError.WRONG_CHARACTER, "$name has a line break or a control character.")

        else -> Validation.Valid(trimmed)
    }
}

internal fun tooLong(name: String, maxLength: Int) =
    Validation.Invalid(ValidationError.TOO_LONG, "$name has more than $maxLength characters.")

internal fun validateNumber(name: String, value: Int, range: IntRange): Validation<Int> =
    if (value in range) Validation.Valid(value)
    else Validation.Invalid(ValidationError.OUT_OF_RANGE, "$name must be from ${range.first} to ${range.last}.")
