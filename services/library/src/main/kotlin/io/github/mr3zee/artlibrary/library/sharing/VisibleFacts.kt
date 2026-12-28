package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.ExperienceTable
import io.github.mr3zee.artlibrary.library.HoldingTable
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.SeasonProgressTable
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.compoundOr
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.isNotNull

/**
 * The facts of a visible item that friends see. This is the only rule for facts, and [itemsForFriends] is the only rule for items.
 *
 * | Fact | Friends see it |
 * |---|---|
 * | Kind, status, format | Always |
 * | How the item stands or lies among the visible items, see [VisiblePoses] | Always |
 * | The two parts of the cover (P-141) | Always |
 * | The tray of an item on the wishlist (P-243). A tray without a visible item isn't in the answer. | With the wishlist |
 * | The edition of a game on the shelf, and each copy: platform, case, store, own name and code, medium | Always (P-162) |
 * | The number of the lines (reads, watches, plays), their order, and the season of each line | Always |
 * | The date and the place of a line | With the dates |
 * | The rating of a line and of an opinion | With the ratings |
 * | The review of a line and of an opinion | With the reviews |
 * | "Story" or "everything" of a play, its minutes, and the own total of a game | With the progress (P-162) |
 * | The episodes seen of a season | With the progress |
 * | "Not finished" of a season: its rating | With the progress and the ratings |
 * | "Not finished" of a season: its review | With the progress and the reviews |
 * | Private notes, crossed-out lines, old shelves, cut statuses, the order by hand | Never. This package doesn't use their tables. |
 * | The mark "hidden", the crate, the ID of a stack, a stored position, the time of AddItem | Never. They are in no answer. |
 *
 * The switch for the wishlist is about complete items, so it is in [VisibleItems].
 *
 * Each query and each hash takes its columns from here. A column without a rule stops the visit, so a new fact stays closed until it gets a line here.
 */
internal class VisibleFacts(private val switches: SharingSwitches, wing: Wing) {
    /** The constraints of the tables reject these facts for a book. Without this, the largest wing pays for them (section 3 of `docs/media-model.md`). */
    private val absent: List<Column<*>> =
        if (wing == Wing.BOOKS) ItemTable.notForBooks + ExperienceTable.notForBooks + FACTS_OF_SEASON + FACTS_OF_COPY else emptyList()

    val ofItem: List<Column<*>> = visible(FACTS_OF_ITEM)
    val ofLine: List<Column<*>> = visible(FACTS_OF_LINE)

    /** Empty: friends see no season. A season without a visible value is absent. */
    val ofSeason: List<Column<*>> = visible(FACTS_OF_SEASON)

    /** Empty: no item of the wing has copies. */
    val ofCopy: List<Column<*>> = visible(FACTS_OF_COPY)

    fun shows(fact: Column<*>): Boolean = when (fact) {
        ItemTable.kind, ItemTable.builtInStatus, ItemTable.customStatusId, ItemTable.format -> true
        // `federation` needs the key of the picture for its comparison, and doesn't send it to the friend.
        ItemTable.cropsCoverKey, ItemTable.standingCrop, ItemTable.lyingCrop, ItemTable.posterCrop, ItemTable.frontCrop -> true
        ItemTable.tray -> switches.showWishlist
        in ItemTable.edition.all, in FACTS_OF_COPY -> true
        ExperienceTable.season -> true

        ExperienceTable.date, ExperienceTable.venue -> switches.showDates
        ExperienceTable.ratingQuarters, ItemTable.opinionRatingQuarters -> switches.showRatings
        ExperienceTable.review, ItemTable.opinionReview -> switches.showReviews
        ExperienceTable.extent, ExperienceTable.minutes, ItemTable.totalMinutes -> switches.showProgress

        SeasonProgressTable.season, SeasonProgressTable.episodes -> switches.showProgress
        SeasonProgressTable.opinionRatingQuarters -> switches.showProgress && switches.showRatings
        SeasonProgressTable.opinionReview -> switches.showProgress && switches.showReviews

        else -> error("${fact.table.tableName}.${fact.name} has no rule for friends.")
    }

    /** Of a season, when friends see the progress. Its number alone is no value. */
    fun hasVisibleSeasonValue(): Op<Boolean> {
        val opinion = listOf(SeasonProgressTable.opinionRatingQuarters, SeasonProgressTable.opinionReview).filter(::shows)
        return (listOf<Op<Boolean>>(SeasonProgressTable.episodes greater 0) + opinion.map { it.isNotNull() }).compoundOr()
    }

    private fun visible(facts: List<Column<*>>): List<Column<*>> = facts.filter { shows(it) && it !in absent }

    companion object {
        val FACTS_OF_ITEM: List<Column<*>> = listOf<Column<*>>(
            ItemTable.kind, ItemTable.builtInStatus, ItemTable.customStatusId, ItemTable.format, ItemTable.cropsCoverKey,
            ItemTable.standingCrop, ItemTable.lyingCrop, ItemTable.posterCrop, ItemTable.frontCrop,
            ItemTable.opinionRatingQuarters, ItemTable.opinionReview, ItemTable.totalMinutes, ItemTable.tray,
        ) + ItemTable.edition.all

        /** A line is a read, a watch, or a play. */
        val FACTS_OF_LINE: List<Column<*>> = listOf(
            ExperienceTable.season, ExperienceTable.date, ExperienceTable.venue, ExperienceTable.ratingQuarters, ExperienceTable.review,
            ExperienceTable.extent, ExperienceTable.minutes,
        )
        val FACTS_OF_SEASON: List<Column<*>> = listOf(
            SeasonProgressTable.season, SeasonProgressTable.episodes, SeasonProgressTable.opinionRatingQuarters, SeasonProgressTable.opinionReview,
        )
        val FACTS_OF_COPY: List<Column<*>> = listOf<Column<*>>(HoldingTable.medium) + HoldingTable.game.all
    }
}
