package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.CoverHeader
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.Account
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CustomStatus
import io.github.mr3zee.artlibrary.library.v1.FindAccountRequest
import io.github.mr3zee.artlibrary.library.v1.FindAccountResponse
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterResponse
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.SharedCart
import io.github.mr3zee.artlibrary.library.v1.SharedItem
import io.github.mr3zee.artlibrary.library.v1.SharedLibrary
import io.github.mr3zee.artlibrary.library.v1.SharedRead
import io.github.mr3zee.artlibrary.library.v1.SharedShelf
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.invoke
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.lang.reflect.Proxy
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import javax.imageio.IIOImage
import javax.imageio.ImageIO
import javax.imageio.ImageWriteParam
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.toList
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** Implements a service interface with functions that fail. A fake delegates to it and overrides what the test needs. */
inline fun <reified T : Any> unused(): T = T::class.java.let { type ->
    type.cast(Proxy.newProxyInstance(type.classLoader, arrayOf(type)) { _, method, _ ->
        error("The test doesn't expect a call of ${type.simpleName}.${method.name}")
    })
}

/** One book of [FakeOwner]. */
data class FakeBook(
    val id: String = Uuid.random().toString(),
    val editionId: String = Uuid.random().toString(),
    val isOnCart: Boolean = false,
    val isHidden: Boolean = false,
    val statusId: String? = null,
    val rating: Int? = null,
    val reviews: List<String> = emptyList(),
)

/** The library of one account. Each change increases the counter, as `library` does. */
class FakeOwner(val id: String, val userName: String) {
    var displayName = userName.uppercase()
        private set
    var books = listOf<FakeBook>()
        private set
    var showsRatings = true
        private set
    var showsCart = true
        private set
    var extraShelves = 0
    val statuses = listOf(Uuid.random().toString(), Uuid.random().toString())
    private val shelfId = Uuid.random().toString()

    var counter = 0L
        private set

    @Synchronized
    fun rename(name: String) = change { displayName = name }

    @Synchronized
    fun setBooks(change: (List<FakeBook>) -> List<FakeBook>) = change { books = change(books) }

    @Synchronized
    fun setSwitches(ratings: Boolean = true, cart: Boolean = true) = change {
        showsRatings = ratings
        showsCart = cart
    }

    private fun change(action: () -> Unit) {
        action()
        counter++
    }

    fun hide(book: FakeBook, isHidden: Boolean = true) =
        setBooks { all -> all.map { if (it.id == book.id) it.copy(isHidden = isHidden) else it } }

    @Synchronized
    fun visible(): List<FakeBook> = books.filter { !it.isHidden && (showsCart || !it.isOnCart) }.sortedBy { it.isOnCart }

    @Synchronized
    fun shared(): GetSharedLibraryResponse {
        val visible = visible()
        val used = visible.mapNotNull { it.statusId }
        val library = SharedLibrary {
            ownerDisplayName = displayName
            shelves = listOf(SharedShelf {
                id = shelfId
                name = "Shelf"
                itemIds = visible.filter { !it.isOnCart }.map { it.id }
            }) + List(extraShelves) { SharedShelf { id = "extra-$it"; name = "Extra" } }
            if (showsCart) cart = SharedCart { itemIds = visible.filter { it.isOnCart }.map { it.id } }
            customStatuses = statuses.filter { it in used }.map { CustomStatus { id = it; name = "Status"; color = "#112233" } }
            items = visible.map { it.toShared() }
        }
        // The text has all fields, so its hash changes exactly when the library changes.
        val hash = MessageDigest.getInstance("SHA-256").digest(library.toString().encodeToByteArray())
        return GetSharedLibraryResponse {
            this.library = library
            version = ByteString(hash, 0, 16)
            sharingCounter = counter
        }
    }

    private fun FakeBook.toShared() = SharedItem {
        val book = this@toShared
        id = book.id
        editionId = book.editionId
        if (!book.isOnCart) status = ItemStatus {
            kind = book.statusId?.let { ItemStatus.Kind.CustomStatusId(it) } ?: ItemStatus.Kind.BuiltIn(BuiltInStatus.UNREAD)
        }
        reads = book.reviews.map { text ->
            SharedRead {
                date = "2026"
                review = text
                if (showsRatings) book.rating?.let { rating = it }
            }
        }
    }
}

/** The accounts and the sharing of `library`. */
class FakeLibrary {
    private val lookupCount = AtomicInteger()

    /** Runs in each lookup of an account: after the check of a message, and before its transaction. */
    @Volatile
    var duringLookup: suspend () -> Unit = {}

    /** The number of calls that looked for an account. */
    val lookups: Int get() = lookupCount.get()

    private val owners = ConcurrentHashMap<String, FakeOwner>()

    /** The number of calls of GetSharedLibrary. */
    val libraryReads = AtomicInteger()

    /** Runs before each answer of GetSharingCounter, which `federation` calls before each message. */
    @Volatile
    var beforeCounter: suspend (call: Int) -> Unit = {}

    @Volatile
    var beforeItem: suspend (call: Int) -> Unit = {}

    @Volatile
    var aroundRead: suspend (read: () -> GetSharedLibraryResponse) -> GetSharedLibraryResponse = { it() }

    /** An administrator exists, also when a test adds no person. */
    @Volatile
    var hasAccounts = true

    private val counterCalls = AtomicInteger()
    private val itemCalls = AtomicInteger()

    fun add(userName: String) = FakeOwner(Uuid.random().toString(), userName).also { owners[userName] = it }

    fun owner(userName: String): FakeOwner = owners.getValue(userName)

    fun userName(accountId: String): String = ownerOf(accountId).userName

    private fun ownerOf(accountId: String) = owners.values.find { it.id == accountId } ?: notFound("This account doesn't exist.")

    /** The next message is number 1. */
    fun restartCounts() {
        counterCalls.set(0)
        itemCalls.set(0)
        libraryReads.set(0)
    }

    val accountService = object : AccountService by unused() {
        override suspend fun getInstanceInfo(message: GetInstanceInfoRequest): GetInstanceInfoResponse {
            val answer = this@FakeLibrary.hasAccounts
            return GetInstanceInfoResponse { hasAccounts = answer }
        }

        override suspend fun findAccount(message: FindAccountRequest): FindAccountResponse {
            lookupCount.incrementAndGet()
            duringLookup()
            val owner = when (val key = message.key) {
                is FindAccountRequest.Key.AccountId -> owners.values.find { it.id == key.value }
                is FindAccountRequest.Key.UserName -> owners[key.value]
                null -> throw GrpcStatusCode.INVALID_ARGUMENT.asException("No key")
            } ?: notFound("This account doesn't exist.")
            return FindAccountResponse {
                account = Account {
                    id = owner.id
                    userName = owner.userName
                    displayName = owner.displayName
                    role = AccountRole.MEMBER
                }
            }
        }
    }

    val sharingService = object : SharingService by unused() {
        override suspend fun getSharedLibrary(message: GetSharedLibraryRequest): GetSharedLibraryResponse {
            libraryReads.incrementAndGet()
            val owner = ownerOf(message.accountId)
            return aroundRead {
                if (owner.extraShelves >= 500) throw GrpcStatusCode.RESOURCE_EXHAUSTED.asException("Too many shelves")
                owner.shared()
            }
        }

        override suspend fun getSharedItem(message: GetSharedItemRequest): GetSharedItemResponse {
            beforeItem(itemCalls.incrementAndGet())
            val book = owners.values.find { it.id == message.accountId }?.visible()?.find { it.id == message.itemId }
                ?: notFound("This book doesn't exist.")
            return GetSharedItemResponse { editionId = book.editionId }
        }

        override suspend fun getSharingCounter(message: GetSharingCounterRequest): GetSharingCounterResponse {
            beforeCounter(counterCalls.incrementAndGet())
            return GetSharingCounterResponse { sharingCounter = ownerOf(message.accountId).counter }
        }
    }

    private fun notFound(text: String): Nothing = throw GrpcStatusCode.NOT_FOUND.asException(text)
}

/** Has an edition for each ID that isn't in [missing]. */
class FakeCatalog : CatalogService by unused() {
    val missing: MutableSet<String> = ConcurrentHashMap.newKeySet()
    val withoutCover: MutableSet<String> = ConcurrentHashMap.newKeySet()

    /** The image of each cover. `null`: three chunks that are no image. */
    @Volatile
    var image: TestImage? = null

    /** Extra bytes in the title of each edition. */
    @Volatile
    var padding = ""

    override suspend fun getEditions(message: GetEditionsRequest): GetEditionsResponse {
        require(message.ids.size <= 500)
        val (unknown, known) = message.ids.distinct().partition { it in missing }
        return GetEditionsResponse {
            editions = known.map(::edition)
            missingIds = unknown
        }
    }

    private fun edition(editionId: String) = Edition {
        id = editionId
        workId = "work"
        title = "Title $padding"
        authors = listOf("Author")
        pageCount = 100
        source = EditionSource.MANUAL
        sourceKey = editionId
        if (editionId !in withoutCover) cover = Cover {
            key = "key-$editionId"
            width = 100
            height = 200
            dominantColors = listOf("#112233")
        }
    }

    override fun readCover(message: ReadCoverRequest): Flow<ReadCoverResponse> = flow {
        val isSmall = message.size == CoverSize.SMALL
        image?.let { return@flow send(it) }
        emit(ReadCoverResponse {
            part = ReadCoverResponse.Part.Header(CoverHeader {
                contentType = "image/jpeg"
                totalBytes = CHUNKS.toLong()
                width = if (isSmall) 10 else 100
                height = if (isSmall) 20 else 200
            })
        })
        repeat(CHUNKS) { index -> emit(ReadCoverResponse { part = ReadCoverResponse.Part.Chunk(ByteString(index.toByte())) }) }
    }

    private suspend fun FlowCollector<ReadCoverResponse>.send(image: TestImage) {
        emit(ReadCoverResponse {
            part = ReadCoverResponse.Part.Header(CoverHeader {
                contentType = "image/jpeg"
                totalBytes = image.bytes.size.toLong()
                width = image.width
                height = image.height
            })
        })
        for (chunk in image.bytes.toList().chunked(64 * 1024)) {
            emit(ReadCoverResponse { part = ReadCoverResponse.Part.Chunk(ByteString(chunk.toByteArray())) })
        }
    }

    companion object {
        const val CHUNKS = 3
    }
}

class TestImage(val bytes: ByteArray, val width: Int, val height: Int)

/** A real picture with noise. */
fun testImage(width: Int = 100, height: Int = 200, type: Int = BufferedImage.TYPE_INT_RGB, isProgressive: Boolean = false): TestImage {
    val image = BufferedImage(width, height, type)
    for (x in 0 until width) for (y in 0 until height) image.setRGB(x, y, x * 7919 xor y * 104_729)
    val output = ByteArrayOutputStream()
    val writer = ImageIO.getImageWritersByFormatName("jpeg").next()
    val parameters = writer.defaultWriteParam.apply { if (isProgressive) progressiveMode = ImageWriteParam.MODE_DEFAULT }
    ImageIO.createImageOutputStream(output).use {
        writer.output = it
        writer.write(null, IIOImage(image, null, null), parameters)
    }
    writer.dispose()
    return TestImage(output.toByteArray(), width, height)
}
