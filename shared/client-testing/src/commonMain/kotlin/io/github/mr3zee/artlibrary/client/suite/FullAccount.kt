package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.FrontCrop
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LineResult
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing

/** The private notes in [fillAccount]. Each one has the word `secret`. */
private const val SECRET = "secret"

/**
 * Gives the account of the session each kind of fact that a reader can enter, in all rooms. A new fact needs a place here: then the tests of the export
 * look for it.
 *
 * @param withNotes false: the same account without a private note
 */
suspend fun GatewayApi.fillAccount(png: ByteArray, withNotes: Boolean = true) {
    for (wing in Wing.entries) wings.openWing(wing)
    fillBooks(png, withNotes)
    fillVideo(png, withNotes)
    fillGames(withNotes)
    sharing.setSwitches(SharingSwitches(showRatings = true, showDates = false, showReviews = true, showWishlist = false, showProgress = true))
    sharing.setWingShared(Wing.VIDEO, false)
    wings.reorderWings(listOf(Wing.GAMES, Wing.BOOKS, Wing.VIDEO))
    // The records that have no item.
    books.createManual(ManualBookRequest("Loose book"))
    records.createManual(ManualRecordRequest("Loose film", details = RecordDetails.Film(listOf("Loose Director"))))
}

private suspend fun LibraryApi.add(recordId: String, target: ItemTarget): String = addItem(recordId, target).itemId

private suspend fun LibraryApi.shelf(): String = getLibrary().shelves.first().id

private val Library.crateIds: List<String> get() = crate.map { it.item.id }

private suspend fun GatewayApi.fillBooks(png: ByteArray, withNotes: Boolean) {
    val api = library(Wing.BOOKS)
    val shelf = ItemPlace.OnShelf(api.shelf())
    api.renameShelf(shelf.shelfId, "Novels")
    val cover = books.uploadCover(png, "image/png").key
    val typed = books.createManual(
        ManualBookRequest(
            title = "Typed, by \"hand\"", subtitle = "A subtitle", authors = listOf("First Author", "Second Author"), publisher = "A Publisher",
            publishDate = "1999-12", pageCount = 321, language = "fin", heightMm = 211, widthMm = 131, thicknessMm = 29, coverKey = cover,
            isbn13 = "9780140328721",
        ),
    )
    suspend fun plain(title: String, place: ItemPlace, index: Int = Int.MAX_VALUE, pose: ItemPose? = null) =
        api.add(books.createManual(ManualBookRequest(title)).id, ItemTarget(place, index, pose))

    val book = api.add(typed.id, ItemTarget(shelf, 0, ItemPose.FaceOut))
    val below = plain("Below", shelf, 1, ItemPose.NewStack)
    plain("Above", shelf, 2, ItemPose.StackOf(below))
    plain("Wanted", ItemPlace.Cart)
    val tidy = ItemPlace.OnShelf(api.createShelf("Tidy", 1).shelfId)
    val tidied = listOf("Second", "First").map { plain(it, tidy) }
    api.reorderShelf(tidy.shelfId, tidied.reversed())

    val status = api.createCustomStatus(CustomStatusRequest("Lent to a friend", "#abcdef")).statusId
    api.setStatus(book, StatusRef.Custom(status))
    val cut = api.createCustomStatus(CustomStatusRequest("Cut status", "#fedcba")).statusId
    api.setStatus(below, StatusRef.Custom(cut))
    api.deleteCustomStatus(cut, BuiltInStatus.POSTPONED)

    api.setFormat(book, BookFormat.EBOOK)
    api.addRead(book, ReadRequest("2021-03-04", 33, "=SUM(1), a \"good\"\nbook"))
    val crossed = api.addRead(book, ReadRequest("2018-01", 21, "An old review")).readId
    api.crossOutRead(crossed)
    api.setOpinion(below, OpinionRequest(22, "An old opinion"))
    api.setOpinion(below, OpinionRequest(null, null, shown = api.getLibrary().items.single { it.id == below }.opinion))
    api.setOpinion(below, OpinionRequest(9, "Not for me"))
    api.setCoverCrops(book, SetCoverCropsRequest(CoverCrops(cover, CoverCrop(1001, 1002, 7003), CoverCrop(1004, 1005, 2006))))
    sharing.setHidden(book, true)
    if (withNotes) {
        api.setPrivateNotes(book, PrivateNotesRequest("$SECRET of the book"))
        api.setPrivateNotes(below, PrivateNotesRequest("$SECRET that is crossed out"))
        api.setPrivateNotes(below, PrivateNotesRequest(null, shown = "$SECRET that is crossed out"))
    }

    val old = api.createShelf("Old novels", 2).shelfId
    val onOld = plain("From the old shelf", ItemPlace.OnShelf(old))
    api.deleteShelf(old, moveItemsToShelfId = shelf.shelfId)
    api.setStatus(onOld, StatusRef.BuiltIn(BuiltInStatus.IN_PROGRESS))
    val crated = plain("In the crate", shelf)
    val wish = plain("A wish in the crate", ItemPlace.Cart)
    if (withNotes) api.setPrivateNotes(crated, PrivateNotesRequest("$SECRET in the crate"))
    for (item in listOf(crated, wish)) api.putInCrate(item, api.getLibrary().crateIds)

    val waiting = books.createManual(ManualBookRequest("Waiting")).id
    val delivery = api.createDelivery("full-account", listOf("9780306406157", "9780140328000")).deliveryId
    val (found, missing) = api.getLibrary().deliveries.single().lines
    api.settleDelivery(
        delivery,
        listOf(
            SettledLine(found.id, result = LineResult(found.text, DeliveryLineState.FOUND, waiting)),
            SettledLine(missing.id, result = LineResult(missing.text, DeliveryLineState.NOT_FOUND)),
        ),
    )
}

private suspend fun GatewayApi.fillVideo(png: ByteArray, withNotes: Boolean) {
    val api = library(Wing.VIDEO)
    val shelf = ItemPlace.OnShelf(api.shelf())
    // Another picture than the one of the book.
    val cover = books.uploadCover(png, "image/png").key
    val filmRecord = records.createManual(
        ManualRecordRequest("A Film", "Un film", "fr", 1971, cover, RecordDetails.Film(listOf("A Director"), 142)),
    )
    val film = api.add(filmRecord.id, ItemTarget(shelf, 0))
    api.addRead(film, ReadRequest("2022-02-02", 36, "Loud", venue = Venue.CINEMA))
    api.setStatus(film, StatusRef.BuiltIn(BuiltInStatus.FINISHED))
    val copies = Copies(holdings = listOf(Holding.Video(VideoMedium.BLU_RAY), Holding.Video(VideoMedium.VHS)))
    api.setCopies(film, SetCopiesRequest(copies, shown = Copies()))
    api.setCoverCrops(film, SetCoverCropsRequest(CoverCrops(cover, poster = CoverCrop(1007, 1008, 5009))))

    val seasons = listOf(Season(1, "The beginning", 12, 2002), Season(2, episodes = 14, year = 2003))
    val seriesRecord = records.createManual(ManualRecordRequest("A Series", year = 2001, details = RecordDetails.Series(listOf("A Creator"), seasons)))
    val series = api.add(seriesRecord.id, ItemTarget(shelf, 1))
    api.setStatus(series, StatusRef.BuiltIn(BuiltInStatus.WAITING))
    api.setCoverCrops(series, SetCoverCropsRequest(CoverCrops(cover, front = FrontCrop(1010, 1011, 5012))))
    api.addRead(series, ReadRequest("2023-03", 37, "A strong start", venue = Venue.HOME), season = 1)
    api.crossOutRead(api.addRead(series, ReadRequest("2020", 23, "An old showing", venue = Venue.ELSEWHERE), season = 2).readId)
    api.setEpisodesSeen(series, 1, SetEpisodesRequest(8, shown = 0))
    api.setOpinion(series, OpinionRequest(13, "Slow"), season = 1)
    if (withNotes) {
        api.setPrivateNotes(series, PrivateNotesRequest("$SECRET of season 1"), season = 1)
        api.setPrivateNotes(series, PrivateNotesRequest("$SECRET of season 2"), season = 2)
    }
}

private suspend fun GatewayApi.fillGames(withNotes: Boolean) {
    val api = library(Wing.GAMES)
    val own = GameEdition(GamePlatform.OTHER, GameCase.BIG_BOX, OwnPlatform("My machine", "MYM"))
    val store = GameCopy(GameEdition(GamePlatform.PC, GameCase.DIGITAL), GameStore.GOG)
    val record = records.createManual(
        ManualRecordRequest(
            "A Game", year = 1995,
            details = RecordDetails.Game(
                listOf("A Developer"), listOf("A Game Publisher"), listOf(own, store.edition), listOf(GamePart("The Addition", GamePartKind.DLC)),
            ),
        ),
    )
    val game = api.addItem(record.id, ItemTarget(ItemPlace.OnShelf(api.shelf()), 0), GameCopy(own)).itemId
    api.setCopies(game, SetCopiesRequest(Copies(GameCopy(own), listOf(Holding.Game(store))), shown = Copies(GameCopy(own))))
    api.addRead(game, ReadRequest("2024-01-05", 38, "Again!", extent = PlayExtent.EVERYTHING, minutes = 1234))
    api.crossOutRead(api.addRead(game, ReadRequest(extent = PlayExtent.STORY, minutes = 567)).readId)
    api.setTotalMinutes(game, SetTotalMinutesRequest(4321))
    api.setStatus(game, StatusRef.BuiltIn(BuiltInStatus.ENDLESS))
    if (withNotes) api.setPrivateNotes(game, PrivateNotesRequest("$SECRET of the game"))

    // The same copies, but the other one is on the shelf.
    val sequel = records.createManual(ManualRecordRequest("A Second Game", details = RecordDetails.Game()))
    val second = api.addItem(sequel.id, ItemTarget(ItemPlace.OnShelf(api.shelf()), 1), store).itemId
    api.setCopies(second, SetCopiesRequest(Copies(store, listOf(Holding.Game(GameCopy(own)))), shown = Copies(store)))
}
