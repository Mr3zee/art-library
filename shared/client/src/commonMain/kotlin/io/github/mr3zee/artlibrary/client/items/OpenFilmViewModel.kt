package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.copies
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.withCopies
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.toWords
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers

/** One of the places that a line can have. */
data class VenueOption(val venue: Venue, val name: Message)

internal val venueOptions = Venue.entries.map { VenueOption(it, nameOf(it)) }

/** @property media the stamps of the copies that the user owns, in the order of [VideoMedium] */
data class FilmParts(val media: List<VideoMedium>, val venues: List<VenueOption> = venueOptions)

/** An open film can: its card, its band with the status, and the stamps of its copies. */
class OpenFilmViewModel(
    store: LibraryStore,
    drafts: Drafts,
    dateOrder: DateOrder,
    sharing: SharingApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    writeDate: (PartialDate) -> String = PartialDate::toWords,
) : OpenItemViewModel<FilmParts>(ItemKind.FILM, store, drafts, dateOrder, sharing, dispatcher, writeDate) {
    override fun partsOf(library: Library, item: LibraryItem) = FilmParts(item.media)

    /** @param venue where the user saw this showing. `null` removes the place. */
    fun chooseVenue(venue: Venue?) = setVenue(venue)

    /** Stamps a copy on the card, or takes the stamp away. */
    fun setMedium(medium: VideoMedium, isOwned: Boolean) = changeMedium(medium, isOwned)
}

internal val LibraryItem.media: List<VideoMedium> get() = holdings.filterIsInstance<Holding.Video>().map { it.medium }.sorted()

/** For a film and a series. Nothing happens when the card is so already. */
internal fun OpenItemViewModel<*>.changeMedium(medium: VideoMedium, isOwned: Boolean) {
    val item = itemOfAction() ?: return refuse()
    val holding = Holding.Video(medium)
    if (holding in item.holdings == isOwned) return
    changeCopies(item, item.copies.copy(holdings = if (isOwned) item.holdings + holding else item.holdings - holding))
}

/** A copy can change also on the cart. When another device changed the copies since [item], the server refuses the change. */
internal fun OpenItemViewModel<*>.changeCopies(item: LibraryItem, copies: Copies) {
    show(problem = null)
    change({ it.withCopies(item.id, copies) }, { setCopies(item.id, SetCopiesRequest(copies, shown = item.copies)) }) { it.item(item.id)?.copies == copies }
}
