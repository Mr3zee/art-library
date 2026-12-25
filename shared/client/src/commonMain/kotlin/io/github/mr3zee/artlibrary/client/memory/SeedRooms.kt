package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Clock

private val filmsOfFriend = DemoWing(
    listOf(WingShelf("Rainy evenings", ids("film", 3..10)), WingShelf("One more episode", ids("series", 2..4))),
    cart = ids("film", 21..22),
)

private val gamesOfFriend = DemoWing(listOf(WingShelf("On the sofa", ids("game", 5..14))), cart = ids("game", 31..32))

/**
 * Adds friends of the demo account for the rooms of a visit. The visitor sees a room of films or games only when `InMemoryGateway.openWings` has the wing.
 *
 * | Address | Rooms |
 * |---|---|
 * | `vera@rooms.example` | Films, books, and games, in this order |
 * | `theo` on this instance | Books, films, and games, without the progress |
 * | `nina` on this instance | Books and games. The film room is closed, and nothing shows that it exists. |
 * | `otto` on this instance | Films, and no other room |
 * | `rike` on this instance | None: Rike never confirmed the card "What friends see" (P-170). |
 *
 * One film and one game of each friend are hidden.
 */
internal fun InMemoryGateway.addFriendsWithRooms() {
    val demo = state.accounts.getValue(InMemoryGateway.DEMO_USER_NAME).account
    val vera = "vera@rooms.example"
    otherInstances.addUser(vera, "Vera", *roomsOfVera().toTypedArray())
    memoryFriends.forgetSentTimes(demo.id)
    memoryFriends.sendRequest(demo.id, vera, invite = null)
    otherInstances.acceptRequest(vera, demo.userName)

    addFriendWithRooms("theo", "Theo", listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES), SharingSwitches.DEFAULT.copy(showProgress = false))
    addFriendWithRooms("nina", "Nina", listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)).wing(Wing.VIDEO).isShared = false
    addFriendWithRooms("otto", "Otto", listOf(Wing.VIDEO))
    addFriendWithRooms("rike", "Rike", listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES), switches = null)
    memoryFriends.forgetSentTimes(demo.id)
}

/** @param switches `null`: the friend never confirmed the card */
private fun InMemoryGateway.addFriendWithRooms(
    userName: String,
    displayName: String,
    wings: List<Wing>,
    switches: SharingSwitches? = SharingSwitches.DEFAULT,
): MemoryAccount {
    val account = state.createAccount(userName, InMemoryGateway.DEMO_PASSWORD, displayName)
    for (wing in wings) state.addRoomOfFriend(account, wing)
    if (switches != null) memoryFriends.switches[account.account.id] = switches
    befriendOnThisInstance(account)
    return account
}

private fun roomsOfVera(): List<VisitedLibrary> {
    val state = MemoryState(RegistrationMode.CLOSED, Clock.System)
    state.addDemoRecords()
    val vera = state.createAccount("vera", InMemoryGateway.DEMO_PASSWORD, "Vera")
    for (wing in listOf(Wing.VIDEO, Wing.BOOKS, Wing.GAMES)) state.addRoomOfFriend(vera, wing)
    return vera.wings.map { it.library.visible("Vera", SharingSwitches.DEFAULT, state::visitedRecord) }
}

private fun MemoryState.addRoomOfFriend(account: MemoryAccount, wing: Wing) {
    if (wing == Wing.BOOKS) return addSmallLibrary(account)
    val room = openWing(account, wing)
    addDemoWing(room, if (wing == Wing.VIDEO) filmsOfFriend else gamesOfFriend)
    room.apply(MemoryChange(items = room.library.items.mapIndexed { index, item -> item.withFacts(index).copy(hidden = index == 1) }))
}

/** Gives an item the facts that only its kind has. */
private fun LibraryItem.withFacts(number: Int): LibraryItem = when (kind) {
    ItemKind.BOOK -> this
    ItemKind.FILM -> copy(
        reads = reads.map { it.copy(venue = Venue.entries[number % Venue.entries.size]) },
        holdings = listOf(Holding.Video(VideoMedium.entries[number % VideoMedium.entries.size])),
    )
    ItemKind.SERIES -> copy(
        reads = reads.map { it.copy(season = 1, venue = Venue.HOME) },
        seasons = if (place == ItemPlace.Cart) emptyList() else listOf(SeasonProgress(season = 2, episodes = 3, Opinion(ratingQuarters = 30, review = "Good so far."))),
        holdings = listOf(Holding.Video(VideoMedium.DVD)),
    )
    ItemKind.GAME -> {
        val platform = listOf(GamePlatform.PLAYSTATION_4, GamePlatform.PLAYSTATION_2, GamePlatform.PSP)[number % 3]
        val copy = GameCopy(GameEdition(platform, platform.usualCase))
        copy(
            reads = reads.map { it.copy(extent = PlayExtent.STORY, minutes = 600 + number * 45) },
            edition = copy,
            holdings = listOf(Holding.Game(copy)),
            ownTotalMinutes = (3_000).takeIf { number % 4 == 0 && place != ItemPlace.Cart },
        )
    }
}
