package io.github.mr3zee.artlibrary.domain

import kotlin.jvm.JvmInline

/** An integer from 1 to 10. */
@JvmInline
value class Rating private constructor(val value: Int) : Comparable<Rating> {
    override fun compareTo(other: Rating): Int = value.compareTo(other.value)

    override fun toString(): String = value.toString()

    companion object {
        const val MIN = 1
        const val MAX = 10

        fun of(value: Int): Validation<Rating> = when (val result = validateNumber("The rating", value, MIN..MAX)) {
            is Validation.Valid -> Validation.Valid(Rating(value))
            is Validation.Invalid -> result
        }
    }
}
