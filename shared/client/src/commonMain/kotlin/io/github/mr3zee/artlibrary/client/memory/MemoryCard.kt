package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.domain.ItemFact
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.suit
import io.github.mr3zee.artlibrary.domain.validateCopies
import io.github.mr3zee.artlibrary.domain.validateCoverCrop
import io.github.mr3zee.artlibrary.domain.validateGameCopy
import io.github.mr3zee.artlibrary.domain.validateSeasonNumber

// The rules of the card for each kind of item, as `library` has them. In each function, a season of `null` is the card of the complete work.

internal fun LibraryItem.opinionOf(season: Int?): Opinion? = if (season == null) opinion else progressOf(season).opinion

internal fun LibraryItem.privateNotesOf(season: Int?): String? = if (season == null) privateNotes else progressOf(season).privateNotes

internal fun LibraryItem.progressOf(season: Int): SeasonProgress = seasons.find { it.season == season } ?: SeasonProgress(season)

internal fun LibraryItem.withOpinion(season: Int?, value: Opinion?): LibraryItem =
    if (season == null) copy(opinion = value) else with(progressOf(season).copy(opinion = value))

internal fun LibraryItem.withPrivateNotes(season: Int?, value: String?): LibraryItem =
    if (season == null) copy(privateNotes = value) else with(progressOf(season).copy(privateNotes = value))

/** A season without a value isn't in the list. */
internal fun LibraryItem.with(progress: SeasonProgress): LibraryItem {
    val others = seasons.filter { it.season != progress.season }
    return copy(seasons = if (progress == SeasonProgress(progress.season)) others else (others + progress).sortedBy { it.season })
}

internal fun checkSeason(season: Int?) {
    season?.let { validateSeasonNumber(it).orBadRequest() }
}

internal fun LibraryItem.checkHasSeason(season: Int?) = checkHas(ItemFact.SEASON, season)

internal fun LibraryItem.checkHas(request: ReadRequest) {
    checkHas(ItemFact.VENUE, request.venue)
    checkHas(ItemFact.EXTENT, request.extent)
    checkHas(ItemFact.MINUTES, request.minutes)
}

internal fun LibraryItem.checkHas(fact: ItemFact, value: Any?) {
    if (value != null && !fact.isOf(kind)) conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "A ${kind.word} doesn't have this value: ${fact.name}.")
}

internal fun LibraryItem.checkHas(status: StatusRef) {
    if (status is StatusRef.BuiltIn && status.status !in builtInStatusesOf(kind)) {
        conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "A ${kind.word} doesn't have this status.")
    }
}

/** Everything that the user did with an item keeps it off the wishlist. Copies, private notes, and crossed-out lines can go along. */
internal fun LibraryItem.checkCanBeWish() {
    val reason = when {
        reads.isNotEmpty() || opinion != null || seasons.any { it.opinion != null } ->
            if (kind == ItemKind.BOOK) "a read, a rating, or a review" else "a line, a rating, or a review on its card"
        seasons.any { it.episodes > 0 } -> "episodes that you saw"
        ownTotalMinutes != null -> "a play time"
        else -> return
    }
    conflict(ApiErrorCode.ITEM_HAS_READS, "This ${kind.word} has $reason, so it can't move to the cart.")
}

/** For the values without a crossed-out line: a value that another device wrote stops the call. */
internal fun <T> checkSeen(stored: T, new: T, shown: T) {
    if (stored != new && stored != shown) conflict(ApiErrorCode.ITEM_CHANGED, "This changed on another device. Look at it before you try again.")
}

internal fun Copies.checked(): Copies = validateCopies(toDomain()).orBadRequest().toApi()

internal fun GameCopy.checked(): GameCopy = validateGameCopy(toDomain()).orBadRequest().toApi()

internal fun LibraryItem.checkHas(copies: Copies) {
    if (!copies.toDomain().suit(kind)) conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "A ${kind.word} doesn't have such a copy.")
}

internal fun CoverCrop.checked(): CoverCrop = validateCoverCrop(toDomain()).orBadRequest().toApi()

private val ItemKind.word: String get() = name.lowercase()
