package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.domain.ItemFact
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.suit
import io.github.mr3zee.artlibrary.domain.validateCopies
import io.github.mr3zee.artlibrary.domain.validateCoverCrops
import io.github.mr3zee.artlibrary.domain.validateGameCopy
import io.github.mr3zee.artlibrary.domain.validateSeasonNumber

// The rules of the card for each kind of item, as `library` has them. In each function, a season of `null` is the card of the complete work.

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
    if (value != null && !fact.isOf(kind)) conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "A ${kind.word} doesn't have this value: ${fact.name}.", ApiErrorReason.WRONG_KIND, ApiErrorValues(itemKind = kind))
}

internal fun LibraryItem.checkHas(status: StatusRef) {
    if (status is StatusRef.BuiltIn && status.status !in builtInStatusesOf(kind)) {
        conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "A ${kind.word} doesn't have this status.", ApiErrorReason.WRONG_KIND, ApiErrorValues(itemKind = kind))
    }
}

/** Everything that the user did with an item keeps it off the wishlist. Copies, private notes, and crossed-out lines can go along. */
internal fun LibraryItem.checkCanBeWish() {
    val reason = when {
        reads.isNotEmpty() || opinion != null || seasons.any { it.opinion != null } -> ApiErrorReason.ITEM_HAS_LINES
        seasons.any { it.episodes > 0 } -> ApiErrorReason.ITEM_HAS_EPISODES
        ownTotalMinutes != null -> ApiErrorReason.ITEM_HAS_PLAY_TIME
        else -> return
    }
    conflict(ApiErrorCode.ITEM_HAS_READS, "This ${kind.word} can't move to the cart: $reason.", reason, ApiErrorValues(itemKind = kind))
}

/** For the values without a crossed-out line: a value that another device wrote stops the call. */
internal fun <T> checkSeen(stored: T, new: T, shown: T) {
    if (stored != new && stored != shown) conflict(ApiErrorCode.ITEM_CHANGED, "This changed on another device. Look at it before you try again.")
}

internal fun Copies.checked(): Copies = validateCopies(toDomain()).orBadRequest().toApi()

internal fun GameCopy.checked(): GameCopy = validateGameCopy(toDomain()).orBadRequest().toApi()

internal fun LibraryItem.checkHas(copies: Copies) {
    if (!copies.toDomain().suit(kind)) conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "A ${kind.word} doesn't have such a copy.", ApiErrorReason.WRONG_KIND, ApiErrorValues(itemKind = kind))
}

internal fun CoverCrops.checked(): CoverCrops = validateCoverCrops(toDomain()).orBadRequest().toApi()

private val ItemKind.word: String get() = name.lowercase()
