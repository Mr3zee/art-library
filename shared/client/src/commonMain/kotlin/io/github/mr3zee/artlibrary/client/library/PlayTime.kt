package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.ValueName
import io.github.mr3zee.artlibrary.domain.validatePlayMinutes

private const val MINUTES_PER_HOUR = 60

private val HOURS = Regex("""(\d{1,7})(?:[.,](\d{1,2})|:([0-5]\d))?""")

/** Reads the hours that the user writes: `12`, `12.5`, `12,5`, or `12:30`. The value is in minutes. */
internal fun parsePlayTime(text: String): Validation<Int> {
    val (hours, part, minutes) = HOURS.matchEntire(text.trim())?.destructured
        ?: return Validation.Invalid(ValidationError.WRONG_FORMAT, ValueName.PLAY_TIME)
    // The part has one or two digits, so it is a number of hundredths.
    val rest = if (minutes.isNotEmpty()) minutes.toInt() else (part.padEnd(2, '0').toInt() * MINUTES_PER_HOUR + 50) / 100
    return validatePlayMinutes(hours.toInt() * MINUTES_PER_HOUR + rest)
}

/** The text for a field. [parsePlayTime] reads the same minutes from it. */
internal fun writePlayTime(minutes: Int): String {
    val rest = minutes % MINUTES_PER_HOUR
    val hours = minutes / MINUTES_PER_HOUR
    return if (rest == 0) "$hours" else "$hours:${rest.toString().padStart(2, '0')}"
}

/** The time as the card shows it. */
internal fun playTimeText(minutes: Long): Message {
    val hours = (minutes / MINUTES_PER_HOUR).toInt()
    val rest = (minutes % MINUTES_PER_HOUR).toInt()
    return when {
        rest == 0 -> ClientMessages.gameHours(hours)
        hours == 0 -> ClientMessages.gameMinutes(rest)
        else -> ClientMessages.gameHoursAndMinutes(hours, rest)
    }
}
