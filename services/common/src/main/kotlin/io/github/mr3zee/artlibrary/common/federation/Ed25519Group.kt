package io.github.mr3zee.artlibrary.common.federation

import java.math.BigInteger

/**
 * The check of a public key with the formulas of RFC 8032, section 5.1. The JDK has no API for it.
 * It works only with public data, so its time doesn't matter.
 */
internal object Ed25519Group {
    const val KEY_BYTES = 32

    private val ONE = BigInteger.ONE
    private val TWO = BigInteger.TWO
    private val P = TWO.pow(255) - BigInteger.valueOf(19)
    private val ORDER = TWO.pow(252) + BigInteger("27742317777372353535851937790883648493")
    private val D = (BigInteger.valueOf(-121665) * BigInteger.valueOf(121666).modInverse(P)).mod(P)
    private val SQRT_OF_MINUS_ONE = TWO.modPow((P - ONE) / BigInteger.valueOf(4), P)

    /** The extended coordinates: x = X/Z, y = Y/Z, xy = T/Z. */
    private class Point(
        val x: BigInteger,
        val y: BigInteger,
        val z: BigInteger,
        val t: BigInteger,
        val needsSecondRoot: Boolean = false,
    ) {
        val isNeutral: Boolean get() = x.signum() == 0 && y == z

        operator fun plus(other: Point): Point {
            val a = ((y - x) * (other.y - other.x)).mod(P)
            val b = ((y + x) * (other.y + other.x)).mod(P)
            val c = (t * TWO * D * other.t).mod(P)
            val d = (z * TWO * other.z).mod(P)
            val e = b - a
            val f = d - c
            val g = d + c
            val h = b + a
            return Point((e * f).mod(P), (g * h).mod(P), (f * g).mod(P), (e * h).mod(P))
        }
    }

    private val NEUTRAL = Point(BigInteger.ZERO, ONE, ONE, BigInteger.ZERO)

    /** Checks for the canonical form of a point that has exactly the order of the main group. */
    fun isPublicKey(encoded: ByteArray): Boolean {
        val point = decode(encoded) ?: return false
        return !point.isNeutral && multiply(point, ORDER).isNeutral
    }

    /**
     * Tells if the first candidate for the square root of a valid key is wrong. This is true for half of the keys. The JDK
     * then needs more time to read the key.
     */
    fun needsSecondRoot(encoded: ByteArray): Boolean = checkNotNull(decode(encoded)).needsSecondRoot

    private fun decode(encoded: ByteArray): Point? {
        if (encoded.size != KEY_BYTES) return null
        val number = BigInteger(1, encoded.reversedArray())
        val y = number.clearBit(255)
        if (y >= P) return null
        val y2 = (y * y).mod(P)
        val x2 = ((y2 - ONE) * (D * y2 + ONE).modInverse(P)).mod(P)
        val root = squareRoot(x2) ?: return null
        val xIsOdd = number.testBit(255)
        if (root.signum() == 0 && xIsOdd) return null
        val x = if (root.testBit(0) == xIsOdd) root else P - root
        return Point(x, y, ONE, (x * y).mod(P), needsSecondRoot = root != firstRoot(x2))
    }

    private fun firstRoot(square: BigInteger): BigInteger = square.modPow((P + BigInteger.valueOf(3)) / BigInteger.valueOf(8), P)

    private fun squareRoot(square: BigInteger): BigInteger? {
        val candidate = firstRoot(square)
        return listOf(candidate, (candidate * SQRT_OF_MINUS_ONE).mod(P)).find { (it * it).mod(P) == square }
    }

    private fun multiply(point: Point, factor: BigInteger): Point {
        var result = NEUTRAL
        for (bit in factor.bitLength() - 1 downTo 0) {
            result += result
            if (factor.testBit(bit)) result += point
        }
        return result
    }
}
