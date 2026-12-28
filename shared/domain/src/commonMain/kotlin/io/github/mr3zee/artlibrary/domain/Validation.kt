package io.github.mr3zee.artlibrary.domain

/** The result of a check of a value from the user. */
sealed interface Validation<out T> {
    /** @property value the normalized value. Use it in place of the input. */
    data class Valid<out T>(val value: T) : Validation<T>

    /**
     * It has no text for the user: an app writes one in its own language, from these properties. [toString] is for a log.
     *
     * @property min the limit that the value broke, for an [error] with a limit
     * @property max see [min]
     */
    data class Invalid(
        val error: ValidationError,
        val value: ValueName,
        val min: Int? = null,
        val max: Int? = null,
    ) : Validation<Nothing> {
        override fun toString(): String =
            listOfNotNull("$value: $error", min?.let { "at least $it" }, max?.let { "at most $it" }).joinToString()
    }
}

enum class ValidationError {
    TOO_SHORT,
    TOO_LONG,
    WRONG_CHARACTER,
    WRONG_FORMAT,
    OUT_OF_RANGE,

    /** Another value of the same list has it, or the library itself. */
    DUPLICATE,

    /** The value is complete, but it works only on the instance that made it. */
    OTHER_INSTANCE,
}

fun <T : Any> Validation<T>.valueOrNull(): T? = (this as? Validation.Valid)?.value

/** Trims an optional text. A blank text means "not set" and becomes `null`. */
fun optionalText(text: String?): String? = text?.trim()?.ifEmpty { null }

/** Trims [text] and checks its length. The length counts UTF-16 code units, as [String.length] does. */
internal fun validateLine(value: ValueName, text: String, maxLength: Int): Validation<String> {
    val trimmed = text.trim()
    return when {
        trimmed.isEmpty() -> Validation.Invalid(ValidationError.TOO_SHORT, value, min = 1)
        trimmed.length > maxLength -> tooLong(value, maxLength)
        trimmed.any { it.isISOControl() } -> Validation.Invalid(ValidationError.WRONG_CHARACTER, value)
        else -> Validation.Valid(trimmed)
    }
}

internal fun tooLong(value: ValueName, maxLength: Int) = Validation.Invalid(ValidationError.TOO_LONG, value, max = maxLength)

internal fun validateNumber(value: ValueName, number: Int, range: IntRange): Validation<Int> =
    if (number in range) Validation.Valid(number)
    else Validation.Invalid(ValidationError.OUT_OF_RANGE, value, range.first, range.last)
