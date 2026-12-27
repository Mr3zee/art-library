package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.RoomSource
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlatformGroup
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * What the room shows on the outside of an item. A book has `BookFace`.
 *
 * The room of a friend has the same faces with only the facts that the friend shows.
 */
sealed interface ItemFace {
    val facts: FaceFacts
}

/**
 * @property title `null` when the catalog doesn't have the record. The room shows a plain item.
 * @property originalTitle only when it isn't the [title]
 * @property status `null` for an item on the cart
 * @property rating the mark on the item: of the complete work, and never of a season
 */
data class FaceFacts(
    val itemId: String,
    val title: String?,
    val originalTitle: String?,
    val year: Int?,
    val cover: RecordCover?,
    val status: ItemCloth?,
    val rating: Rating?,
    val isHidden: Boolean,
)

/**
 * The status on the band of a can and on the cloth of a game.
 *
 * @property builtIn the design has a color for it. `null` for a status of the user, which has [ownName] and [color].
 */
data class ItemCloth(val builtIn: BuiltInStatus?, val name: Message?, val ownName: String?, val color: RgbColor?)

data class FilmFace(override val facts: FaceFacts, val runtimeMinutes: Int?) : ItemFace

/**
 * @property seasonCount without the specials. 0 when nobody wrote a season.
 * @property seenCount the seasons with the state [SeasonState.FINISHED], without the specials
 * @property cases at least one. A series with more than [SeriesCase.MAX_CANS] cans has several cases.
 */
data class SeriesFace(override val facts: FaceFacts, val seasonCount: Int, val seenCount: Int, val cases: List<SeriesCase>) : ItemFace

/**
 * A case of a series (P-155).
 *
 * @property cans from the first season on, with the specials at the end. Without a known season, one can without a number.
 * @property firstSeason the seasons on the strap, for a series with several cases. `null` for a case with only the specials.
 */
data class SeriesCase(val cans: List<SeasonCan>, val firstSeason: Int?, val lastSeason: Int?) {
    val widthMm: Double get() = widthOf(cans.size)

    companion object {
        const val MAX_CANS = 20

        fun widthOf(cans: Int): Double = maxOf(LEAST_MM, EMPTY_MM + CAN_MM * cans)

        /** A case for one can is wider than its can, so its title has up to three lines. It stays narrower than a case for two cans. */
        private const val LEAST_MM = 44.0
        private const val EMPTY_MM = 12.0
        private const val CAN_MM = 19.4
    }
}

/** @property number `null` for the one can of a series without seasons, and 0 for the specials */
data class SeasonCan(val number: Int?, val year: Int?, val state: SeasonState)

/**
 * @property code the mark on the spine: of the store for a PC game from a store, or else of the platform. `null`: nobody chose an edition, or their
 * own platform has no name.
 * @property case the shape of the box of the main copy, or `null` without a main copy
 * @property copyCount all copies, with the main one
 */
data class GameFace(
    override val facts: FaceFacts,
    val code: String?,
    val platform: PlatformGroup?,
    val case: GameCase?,
    val copyCount: Int,
) : ItemFace

/** The mark of a copy on the spine and on its stamp. */
internal val GameCopy.code: String? get() = store?.code ?: edition.platform.code ?: edition.ownPlatform?.code

/** @property faces by the ID of the item. The items in the crate have a face too. A book has none. */
data class ItemFacesState(val faces: Map<String, ItemFace> = emptyMap())

/** The faces of the films, the series, and the games in one room, also in the room of a friend. A face stays the same object until it changes. */
class ItemFacesViewModel(
    private val source: RoomSource,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<ItemFacesState>(ItemFacesState(), dispatcher) {
    private var known: Known? = null

    private class Known(val library: Library, val items: Map<String, LibraryItem>, val records: Map<String, MediaRecord>)

    override fun onFirstSubscribe() {
        scope.launch { source.state.collect { show(it.library) } }
    }

    private fun show(library: Library?) {
        val old = known
        if (library === old?.library) return
        if (library == null) {
            known = null
            mutableState.value = ItemFacesState()
            return
        }
        val records = library.records.associateBy { it.id }
        val items = (library.items + library.crate.map { it.item }).filter { it.kind != ItemKind.BOOK }.associateBy { it.id }
        val isSameContext = old != null && old.library.customStatuses == library.customStatuses
        val faces = items.mapValues { (id, item) ->
            val face = state.value.faces[id].takeIf { isSameContext && old.items[id] === item && old.records[item.recordId] == records[item.recordId] }
            face ?: library.itemFace(item, records[item.recordId])
        }
        known = Known(library, items, records)
        if (faces != state.value.faces) mutableState.value = ItemFacesState(faces)
    }
}

internal fun Library.itemFace(item: LibraryItem, record: MediaRecord?): ItemFace = faceOf(item, record, clothOf(item))

internal fun faceOf(item: LibraryItem, record: MediaRecord?, cloth: ItemCloth?): ItemFace {
    val facts = FaceFacts(
        itemId = item.id,
        title = record?.title,
        originalTitle = record?.originalTitle?.takeIf { it != record.title },
        year = record?.year,
        cover = record?.cover,
        status = cloth,
        rating = item.workRating,
        isHidden = item.hidden,
    )
    return when (item.kind) {
        ItemKind.FILM -> FilmFace(facts, (record?.details as? RecordDetails.Film)?.runtimeMinutes)
        ItemKind.SERIES -> item.seriesFace(facts, record)
        ItemKind.GAME -> GameFace(
            facts,
            code = item.edition?.code,
            platform = item.edition?.edition?.platform?.group,
            case = item.edition?.edition?.case,
            copyCount = item.gameCopies.size + if (item.edition == null) 0 else 1,
        )

        ItemKind.BOOK -> error("BookFace is the face of a book.")
    }
}

private fun Library.clothOf(item: LibraryItem): ItemCloth? {
    if (item.place == ItemPlace.Cart) return null
    return when (val status = item.status) {
        null -> null
        is StatusRef.BuiltIn -> ItemCloth(status.status, nameOf(item.kind, status.status), ownName = null, color = null)
        is StatusRef.Custom -> customStatuses.find { it.id == status.statusId }
            ?.let { ItemCloth(builtIn = null, name = null, it.name, RgbColor.parse(it.color).valueOrNull()) }
    }
}

private fun LibraryItem.seriesFace(facts: FaceFacts, record: MediaRecord?): SeriesFace {
    val cases = casesWith(record)
    val seasons = cases.flatMap { it.cans }.filter { it.number != null && it.number != SPECIALS }
    return SeriesFace(
        facts = facts,
        seasonCount = seasons.size,
        seenCount = seasons.count { it.state == SeasonState.FINISHED },
        cases = cases,
    )
}

/** The cases of a series, at least one. */
internal fun LibraryItem.casesWith(record: MediaRecord?): List<SeriesCase> =
    seasonsWith(record).map { SeasonCan(it.number, it.year, stateOf(it)) }
        .ifEmpty { listOf(SeasonCan(number = null, year = null, SeasonState.NOT_STARTED)) }
        .chunked(SeriesCase.MAX_CANS) { part ->
            val numbers = part.mapNotNull { it.number }.filter { it != SPECIALS }
            SeriesCase(part.toList(), numbers.firstOrNull(), numbers.lastOrNull())
        }
