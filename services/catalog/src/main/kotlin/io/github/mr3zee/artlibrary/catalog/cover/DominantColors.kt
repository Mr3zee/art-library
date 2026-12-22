package io.github.mr3zee.artlibrary.catalog.cover

import java.awt.image.BufferedImage

private const val MAX_COLORS = 5
private const val SAMPLES_PER_SIDE = 200

/** Two colors with a smaller distance look like shades of one color. */
private const val MIN_DISTANCE = 60

/** A color on a smaller part of the image isn't dominant. */
private const val MIN_SHARE = 0.03

/** The sum of the colors of many pixels. */
private class ColorGroup(var count: Int = 0, var red: Long = 0, var green: Long = 0, var blue: Long = 0) {
    fun add(other: ColorGroup) {
        count += other.count
        red += other.red
        green += other.green
        blue += other.blue
    }

    fun mean(): IntArray = intArrayOf((red / count).toInt(), (green / count).toInt(), (blue / count).toInt())
}

/**
 * Returns 1 to 5 colors as `#rrggbb`, most dominant first. The same pixels always give the same colors.
 *
 * The function puts the pixels in groups of almost equal colors. Then it goes from the largest group to the
 * smallest one, and adds each group to the nearest color that it already has, or makes a new color.
 */
internal fun dominantColors(image: BufferedImage): List<String> {
    val groups = sortedMapOf<Int, ColorGroup>()
    var total = 0
    for (y in 0 until image.height step maxOf(1, image.height / SAMPLES_PER_SIDE)) {
        for (x in 0 until image.width step maxOf(1, image.width / SAMPLES_PER_SIDE)) {
            val rgb = image.getRGB(x, y)
            val (red, green, blue) = listOf(rgb shr 16 and 0xff, rgb shr 8 and 0xff, rgb and 0xff)
            val group = (red shr 4 shl 8) or (green shr 4 shl 4) or (blue shr 4)
            groups.getOrPut(group, ::ColorGroup)
                .add(ColorGroup(1, red.toLong(), green.toLong(), blue.toLong()))
            total++
        }
    }

    // Each color keeps the mean of its first group for the comparison, so it doesn't move.
    val colors = mutableListOf<Pair<IntArray, ColorGroup>>()
    // The sort is stable, so equal groups stay in the order of their keys.
    for (group in groups.values.sortedByDescending { it.count }) {
        val mean = group.mean()
        val nearest = colors.minByOrNull { (center, _) -> squaredDistance(center, mean) }
        if (nearest != null && squaredDistance(nearest.first, mean) < MIN_DISTANCE * MIN_DISTANCE) {
            nearest.second.add(group)
        } else {
            colors += mean to group
        }
    }
    val sorted = colors.map { it.second }.sortedByDescending { it.count }
    return sorted.filterIndexed { index, color -> index == 0 || color.count >= total * MIN_SHARE }
        .take(MAX_COLORS)
        .map { color -> color.mean().joinToString("", prefix = "#") { it.toString(16).padStart(2, '0') } }
}

private fun squaredDistance(a: IntArray, b: IntArray): Int = a.indices.sumOf { (a[it] - b[it]) * (a[it] - b[it]) }
