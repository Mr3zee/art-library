@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.federation.SelfTestOutcome
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.library.itemIds
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.memory.DemoFriends
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.MemorySeed
import io.github.mr3zee.artlibrary.client.memory.addLongNames
import io.github.mr3zee.artlibrary.client.memory.addNamedReaders
import io.github.mr3zee.artlibrary.client.session.SessionStore
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.DelicateCoroutinesApi
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.await
import kotlinx.coroutines.promise
import kotlin.js.Promise
import kotlin.time.Duration.Companion.milliseconds

/**
 * A gateway for the functions that create view models. TypeScript can't call the gateway itself. View
 * models that show the same data must get the same object.
 */
@JsExport
@JsName("Gateway")
class JsGateway internal constructor(
    internal val api: GatewayApi,
    internal val session: SessionStore = SessionStore(api),
    internal val wing: Wing = Wing.BOOKS,
) {
    internal val library = session.library(wing)
}

/**
 * The gateway for the view models of another room: they have the library of this room. The session is the same one.
 *
 * @param wing `BOOKS`, `VIDEO`, or `GAMES`
 */
@JsExport
fun getRoomGateway(gateway: JsGateway, wing: String): JsGateway = JsGateway(gateway.api, gateway.session, Wing.valueOf(wing))

/**
 * This device showed the room of [wing] last, so its library loads at once, before the app knows the rooms of the reader. Call it before the first
 * view model.
 */
@JsExport
fun expectRoom(gateway: JsGateway, wing: String) {
    gateway.session.expect(Wing.valueOf(wing))
}

/**
 * Each answer of [gateway] with a text waits for [prepare] before a view model shows it. So the fonts for the letters of the reader are there first.
 *
 * @param prepare gets all texts of the answer in one string. It returns `null` when there is nothing to wait for. Its promise must not fail.
 */
@JsExport
fun prepareTexts(gateway: JsGateway, prepare: (String) -> Promise<Unit>?) {
    gateway.session.prepareText = { prepare(it)?.await() }
}

/** Returns the gateway on the origin of the page. Each call returns the same client. */
@JsExport
fun getHttpGateway(): JsGateway = httpGateway

private val httpGateway by lazy { JsGateway(GatewayClient(baseUrl = js("globalThis.location.origin") as String)) }

/**
 * Creates a gateway without a server. It has about 40 books, and the data is lost when the page closes.
 *
 * @param delayMillis the duration of each call in milliseconds, and of the lookup of each book in a list of ISBNs
 * @param signedIn `false` starts without a session. Sign in with [getDemoUserName] and [getDemoPassword].
 * @param generatedBooks more than 0 creates a large library with this number of difficult books on the shelves
 * @param registrationMode `OPEN`, `INVITE`, or `CLOSED`
 * @param isNew the library has no accounts yet. The other parameters for the account have no effect then.
 * @param domain the domain of the instance, or `null` when only friends on this instance are possible
 * @param demoFriends `NONE`, `EACH_STATE`, `EACH_SWITCH`, or `EACH_ROOM`. See `DemoFriends` and `addDemoFriends` in `shared/client`. They need a [domain].
 * @param friendCount the number of more friends, for a large address book. They need a [domain].
 * @param cratedBooks the number of books in the crate. A large number fills the crate.
 * @param openWings the wings that the instance has, for example `BOOKS` and `VIDEO`. The account opened them all.
 * @param readerCount the number of accounts of the instance, for a long ledger of the administrator
 * @param selfTestOutcome a value of `SelfTestOutcome` for each check of the self-test, or `null` for a usual instance
 */
@JsExport
fun createInMemoryGateway(
    delayMillis: Int = 0,
    signedIn: Boolean = true,
    generatedBooks: Int = 0,
    registrationMode: String = RegistrationMode.OPEN.name,
    isNew: Boolean = false,
    domain: String? = null,
    demoFriends: String = DemoFriends.NONE.name,
    friendCount: Int = 0,
    cratedBooks: Int = 0,
    openWings: Array<String> = arrayOf(Wing.BOOKS.name),
    readerCount: Int = 0,
    selfTestOutcome: String? = null,
): JsGateway = JsGateway(
    InMemoryGateway(
        seed = if (isNew) MemorySeed.EMPTY else MemorySeed.DEMO,
        signedIn = signedIn,
        registrationMode = RegistrationMode.valueOf(registrationMode),
        delay = delayMillis.milliseconds,
        batchDelay = delayMillis.milliseconds,
        generatedBooks = generatedBooks,
        domain = domain,
        demoFriends = DemoFriends.valueOf(demoFriends),
        friendCount = friendCount,
        cratedBooks = cratedBooks,
        openWings = openWings.map(Wing::valueOf).toSet(),
        readerCount = readerCount,
        selfTestOutcome = selfTestOutcome?.let(SelfTestOutcome::valueOf),
    ),
)

/** The next change of the library, or of what friends see, fails as if the server had a problem. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun failNextChange(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.failNextChange()
}

/**
 * The next sign-in or registration fails. Only a gateway of [createInMemoryGateway] can do it.
 *
 * @param status the HTTP status, or `null` for a server that doesn't answer
 * @param code a value of `ApiErrorCode`, or `null`
 */
@JsExport
fun failNextEntry(gateway: JsGateway, status: Int?, code: String?) {
    (gateway.api as? InMemoryGateway)?.failNextEntry(status, code?.let(ApiErrorCode::valueOf))
}

/** The session ends without a sign-out, and the next call finds it. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun endSession(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.endSession()
}

/**
 * The user puts a new thing on the wishlist of the room of [gateway] on another device. The app finds it with its next request. Only a gateway of
 * [createInMemoryGateway] can do it.
 *
 * @param name the ISBN of a book, or the title of a film
 */
@OptIn(DelicateCoroutinesApi::class)
@JsExport
fun addElsewhere(gateway: JsGateway, name: String): Promise<Unit> = GlobalScope.promise {
    val memory = checkNotNull(gateway.api as? InMemoryGateway) { "Only the demo has another device." }
    val recordId = if (gateway.wing == Wing.BOOKS) memory.books.lookup(name).id else memory.records.createManual(ManualRecordRequest(name, details = RecordDetails.Film())).id
    memory.library(gateway.wing).addItem(recordId, ItemTarget(ItemPlace.Cart, 0))
}

/** The reader opens the room of [wing] on another device. The app finds it when the reader looks at it again. Only a gateway of [createInMemoryGateway] can do it. */
@OptIn(DelicateCoroutinesApi::class)
@JsExport
fun openRoomElsewhere(gateway: JsGateway, wing: String): Promise<Unit> = GlobalScope.promise {
    checkNotNull(gateway.api as? InMemoryGateway) { "Only the demo has another device." }.wings.openWing(Wing.valueOf(wing))
}

/** The next lookup or search fails as if the book sources didn't answer. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun failNextLookup(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.failNextLookup()
}

/**
 * The user changes the library of the room of [gateway] on another device. The app finds it with its next request. Only a gateway of [createInMemoryGateway] can do it.
 *
 * @param event `PUT` and `TAKE_BACK` need the ID of a book. `EMPTY` lets all books fall, and `DELETE_SHELF` deletes the shelf of a book in
 *   the crate together with the books on it. `TURN` lays an item of a shelf down.
 */
@OptIn(DelicateCoroutinesApi::class)
@JsExport
fun changeLibraryElsewhere(gateway: JsGateway, event: String, itemId: String?): Promise<Unit> = GlobalScope.promise {
    val api = checkNotNull((gateway.api as? InMemoryGateway)?.library(gateway.wing)) { "Only the demo has another device." }
    val library = api.getLibrary()
    val crated = library.crate.map { it.item.id }
    when (event) {
        "PUT" -> api.putInCrate(checkNotNull(itemId), crated)
        "TAKE_BACK" -> api.moveItem(checkNotNull(itemId), checkNotNull(library.crate.first { it.item.id == itemId }.from))
        "EMPTY" -> api.emptyCrate(crated)
        "DELETE_SHELF" -> {
            val place = library.crate.first { it.item.id == itemId }.from?.place as ItemPlace.OnShelf
            val fallen = library.itemIds(place).orEmpty()
            for ((index, id) in fallen.withIndex()) api.putInCrate(id, crated + fallen.take(index))
            if (fallen.isNotEmpty()) api.emptyCrate(fallen)
            api.deleteShelf(place.shelfId)
        }
        "TURN" -> {
            val place = library.items.first { it.id == itemId }.place
            api.moveItem(checkNotNull(itemId), ItemTarget(place, library.itemIds(place).orEmpty().indexOf(itemId), ItemPose.NewStack))
        }
        else -> error("The event $event doesn't exist.")
    }
}

/**
 * Something happens on another instance. The app finds it with its next request. Only a gateway of [createInMemoryGateway] with a domain can do it.
 *
 * @param event `REQUEST` and `ACCEPT` need a user of the demo, and a request can also come from a user name of the own instance. `END` needs a friend or a
 *   request: the sender takes it back. `DECLINE` needs a user of the own instance. `OFFLINE`, `ONLINE`, `PAUSED`, and `NEW_LOCK` are about the
 *   complete instance.
 * @param address the complete address of the user, for example `kim@b.example`
 */
@JsExport
fun simulateFriend(gateway: JsGateway, event: String, address: String) {
    val instances = (gateway.api as? InMemoryGateway)?.otherInstances ?: return
    val domain = address.substringAfter('@')
    when (event) {
        "REQUEST" -> if ('@' in address) instances.sendRequest(address, InMemoryGateway.DEMO_USER_NAME) else gateway.api.requestFrom(address)
        "ACCEPT" -> instances.acceptRequest(address, InMemoryGateway.DEMO_USER_NAME)
        "DECLINE" -> gateway.api.declineRequest(address.substringBefore('@'))
        "END" -> instances.end(address, InMemoryGateway.DEMO_USER_NAME)
        "OFFLINE" -> instances.setOnline(domain, isOnline = false)
        "ONLINE" -> instances.setOnline(domain, isOnline = true)
        "PAUSED" -> instances.setPaused(domain, isPaused = true)
        "NEW_LOCK" -> instances.changeLock(domain)
        else -> error("The event $event doesn't exist.")
    }
}

/** The administrator turns the contact with other instances off. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun turnContactOff(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.turnContactOff()
}

/** Hides items of each room from friends. See `InMemoryGateway.hideSomeItems`. Only a gateway of [createInMemoryGateway] with a session can do it. */
@JsExport
fun hideSomeItems(gateway: JsGateway, count: Int) {
    (gateway.api as? InMemoryGateway)?.hideSomeItems(count)
}

/** A list of new books waits in the room of the books. See `InMemoryGateway.addDelivery`. Only a gateway of [createInMemoryGateway] with a session can do it. */
@JsExport
fun addDelivery(gateway: JsGateway, books: Int, linesWithoutBook: Int) {
    (gateway.api as? InMemoryGateway)?.addDelivery(books, linesWithoutBook)
}

/** The library of the room of [gateway] doesn't load, or it loads again. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun failRoom(gateway: JsGateway, isFailing: Boolean) {
    val failing = (gateway.api as? InMemoryGateway)?.failingRooms ?: return
    if (isFailing) failing += gateway.wing else failing -= gateway.wing
}

/** Lays some items of each shelf on each other, and turns the fronts of others to the reader. Only for the tests of the UI with [createInMemoryGateway]. */
@JsExport
fun turnSomeItems(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.turnSomeItems()
}

/** The calls for friends fail, or they work again. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun failFriends(gateway: JsGateway, isFailing: Boolean) {
    (gateway.api as? InMemoryGateway)?.isFriendsFailing = isFailing
}

/** The list of all readers for the administrator doesn't load, or it loads again. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun failReaders(gateway: JsGateway, isFailing: Boolean) {
    (gateway.api as? InMemoryGateway)?.isReadersFailing = isFailing
}

/** The contact service doesn't answer the administrator, or it answers again. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun failContact(gateway: JsGateway, isFailing: Boolean) {
    (gateway.api as? InMemoryGateway)?.isContactFailing = isFailing
}

/** Adds two readers with the longest names. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun addLongNames(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.addLongNames()
}

/** Adds readers whose names start with many letters. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun addNamedReaders(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.addNamedReaders()
}

/** Adds open invites for new readers. Only a gateway of [createInMemoryGateway] with a session can do it. */
@JsExport
fun addInvites(gateway: JsGateway, count: Int) {
    (gateway.api as? InMemoryGateway)?.addInvites(count)
}

/**
 * The reader opened only these wings, for example `BOOKS`, and can open the other ones of the instance. Only a gateway of [createInMemoryGateway] with a
 * session can do it.
 */
@JsExport
fun keepOpened(gateway: JsGateway, opened: Array<String>) {
    (gateway.api as? InMemoryGateway)?.keepOpened(opened.map(Wing::valueOf).toSet())
}

/** The secret part of a password link for a reader of the demo. Only a gateway of [createInMemoryGateway] can make one. */
@JsExport
fun makePasswordLink(gateway: JsGateway, userName: String): String = (gateway.api as? InMemoryGateway)?.makePasswordLink(userName).orEmpty()

/** Somebody uses each open invite, and this page doesn't know it yet. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun useInvitesElsewhere(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.useInvitesElsewhere()
}

/**
 * Another administrator changes an account, and this page doesn't know it yet. Only a gateway of [createInMemoryGateway] can do it.
 *
 * @param state `ACTIVE`, `OFF`, or `null` for a deletion
 */
@JsExport
fun changeAccountElsewhere(gateway: JsGateway, userName: String, state: String?) {
    (gateway.api as? InMemoryGateway)?.changeAccountElsewhere(userName, state?.let(AccountState::valueOf))
}

/** The own library of the room of [gateway] as each friend sees it now. `null` without a gateway of [createInMemoryGateway] and without a session. */
@JsExport
fun seeAsFriend(gateway: JsGateway): SeenLibrary? = (gateway.api as? InMemoryGateway)?.seeAsFriend(gateway.wing)?.let(::SeenLibrary)

/** The user opens or closes a room for friends on another device. The app finds it with its next request. Only a gateway of [createInMemoryGateway] can do it. */
@OptIn(DelicateCoroutinesApi::class)
@JsExport
fun shareWingElsewhere(gateway: JsGateway, wing: String, isShared: Boolean): Promise<Unit> = GlobalScope.promise {
    checkNotNull((gateway.api as? InMemoryGateway)?.sharing) { "Only the demo has another device." }.setWingShared(Wing.valueOf(wing), isShared)
}

/** What the server of the demo stores for the card "What friends see". For the tests. */
@OptIn(DelicateCoroutinesApi::class)
@JsExport
fun sharingOnServer(gateway: JsGateway): Promise<StoredCard> = GlobalScope.promise {
    StoredCard(checkNotNull((gateway.api as? InMemoryGateway)?.sharing) { "Only the demo tells it." }.getSharing())
}

/** @property openRooms the names of the wings that friends see after the confirmation */
@JsExport
class StoredCard internal constructor(settings: SharingSettings) {
    val isConfirmed: Boolean = settings.reviewed
    val hasProgress: Boolean = settings.switches.showProgress
    val openRooms: Array<String> = settings.wings.filter { it.isShared }.map { it.wing.name }.toTypedArray()
}

/** The addresses of the friends that the demo server has. */
@JsExport
fun friendsOnServer(gateway: JsGateway): Array<String> = (gateway.api as? InMemoryGateway)?.friendAddresses().orEmpty().toTypedArray()

/** The addresses of the sent requests that the demo server has. */
@JsExport
fun requestsOnServer(gateway: JsGateway): Array<String> = (gateway.api as? InMemoryGateway)?.requestAddresses().orEmpty().toTypedArray()

/** The number of the open invite links that the demo server has. */
@JsExport
fun openInvitesOnServer(gateway: JsGateway): Int = (gateway.api as? InMemoryGateway)?.openInviteCount() ?: 0

/** So many people ask for a friendship. Only a gateway of [createInMemoryGateway] with a domain can do it. */
@JsExport
fun requestFromMany(gateway: JsGateway, count: Int) {
    (gateway.api as? InMemoryGateway)?.requestFromMany(count)
}

/** What a user of the own instance knows about the demo account. See `InMemoryGateway.knownBySender`. */
@JsExport
fun knownBySender(gateway: JsGateway, userName: String): Array<String> =
    (gateway.api as? InMemoryGateway)?.knownBySender(userName).orEmpty().toTypedArray()

/** Which data of the own library a friend sees. For the tests. */
@JsExport
class SeenLibrary internal constructor(library: VisitedLibrary) {
    val titles: Array<String> = library.items.map { it.record.title }.toTypedArray()
    val hasRatings: Boolean = library.items.any { item -> item.reads.any { it.ratingQuarters != null } || item.opinion?.ratingQuarters != null }
    val hasDates: Boolean = library.items.any { item -> item.reads.any { it.date != null } }
    val hasReviews: Boolean = library.items.any { item -> item.reads.any { it.review != null } || item.opinion?.review != null }
    val hasWishlist: Boolean = library.cart != null
}

@JsExport
fun getDemoUserName(): String = InMemoryGateway.DEMO_USER_NAME

@JsExport
fun getDemoPassword(): String = InMemoryGateway.DEMO_PASSWORD
