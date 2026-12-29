package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.CoverHeader
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.DeleteAccountDataRequest
import io.github.mr3zee.artlibrary.catalog.v1.DeleteAccountDataResponse
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.ExternalKey
import io.github.mr3zee.artlibrary.catalog.v1.Film
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.Account
import io.github.mr3zee.artlibrary.library.v1.AccountAdministrationService
import io.github.mr3zee.artlibrary.library.v1.AccountDeletion
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.AccountState
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CustomStatus
import io.github.mr3zee.artlibrary.library.v1.FindAccountRequest
import io.github.mr3zee.artlibrary.library.v1.FindAccountResponse
import io.github.mr3zee.artlibrary.library.v1.FindUsedRecordsRequest
import io.github.mr3zee.artlibrary.library.v1.FindUsedRecordsResponse
import io.github.mr3zee.artlibrary.library.v1.FinishAccountDeletionRequest
import io.github.mr3zee.artlibrary.library.v1.FinishAccountDeletionResponse
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterResponse
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.ListAccountDeletionsRequest
import io.github.mr3zee.artlibrary.library.v1.ListAccountDeletionsResponse
import io.github.mr3zee.artlibrary.library.v1.ListInactiveAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListInactiveAccountsResponse
import io.github.mr3zee.artlibrary.library.v1.SharedItem
import io.github.mr3zee.artlibrary.library.v1.SharedOpinion
import io.github.mr3zee.artlibrary.library.v1.SharedOutline
import io.github.mr3zee.artlibrary.library.v1.SharedPose
import io.github.mr3zee.artlibrary.library.v1.SharedRead
import io.github.mr3zee.artlibrary.library.v1.SharedShelf
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.lang.reflect.Proxy
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import javax.imageio.IIOImage
import javax.imageio.ImageIO
import javax.imageio.ImageWriteParam
import io.github.mr3zee.artlibrary.sync.v1.DeleteAccountDataRequest as DeleteImportsRequest
import io.github.mr3zee.artlibrary.sync.v1.DeleteAccountDataResponse as DeleteImportsResponse
import io.github.mr3zee.artlibrary.sync.v1.ImportService
import io.github.mr3zee.artlibrary.sync.v1.invoke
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
    val ratingQuarters: Int? = null,
    val reviews: List<String> = emptyList(),
    val opinion: Pair<Int, String>? = null,
    val pose: SharedPose = SharedPose.STANDING,
    /** Tells the wing whose record service has the cover. */
    val kind: ItemKind = ItemKind.BOOK,
    /** More facts of the item. */
    val facts: SharedItem.Builder.() -> Unit = {},
)

/** The library of one account. Each change increases the counter, as `library` does. */
class FakeOwner(val id: String, val userName: String) {
    /** An administrator turned the account off. */
    @Volatile
    var isOff = false

    /** The reads of friends while the account was off. */
    var refusedReads = 0
    var displayName = userName.uppercase()
        private set
    var books = listOf<FakeBook>()
        private set
    var showsRatings = true
        private set
    var showsCart = true
        private set
    var extraShelves = 0

    /** The wings that friends see, as in the settings of the owner. */
    var sharedWings: List<Wing> = listOf(Wing.BOOKS)
        private set
    var statuses = listOf(Uuid.random().toString(), Uuid.random().toString())
    var shelfId = Uuid.random().toString()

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

    @Synchronized
    fun share(vararg wings: Wing) = change { sharedWings = wings.toList() }

    private fun change(action: () -> Unit) {
        action()
        counter++
    }

    fun hide(book: FakeBook, isHidden: Boolean = true) =
        setBooks { all -> all.map { if (it.id == book.id) it.copy(isHidden = isHidden) else it } }

    @Synchronized
    fun visible(): List<FakeBook> = books.filter { !it.isHidden && (showsCart || !it.isOnCart) }.sortedBy { it.isOnCart }

    @Synchronized
    fun outline(): GetSharedOutlineResponse {
        val visible = visible()
        val used = visible.mapNotNull { it.statusId }.toSet()
        val usedStatuses = statuses.filter { it in used }
        val outline = SharedOutline {
            ownerDisplayName = displayName
            sharedWings = this@FakeOwner.sharedWings
            shelves = listOf(SharedShelf {
                id = shelfId
                name = "Shelf"
                itemCount = visible.count { !it.isOnCart }
            }) + List(extraShelves) { SharedShelf { id = "extra-$it"; name = "Extra" } }
            if (showsCart) cartItemCount = visible.count { it.isOnCart }
            customStatuses = usedStatuses.map { CustomStatus { id = it; name = "Status"; color = "#112233" } }
            recordIds = ByteString(bytesOfIds(visible.map { Uuid.parse(it.editionId) }))
            customStatusNumbers = ByteString(ByteArray(visible.size) { (usedStatuses.indexOf(visible[it].statusId) + 1).toByte() })
            itemHashes = ByteString(visible.fold(ByteArrayOutputStream()) { all, book -> all.apply { write(hash(book.copy(pose = SharedPose.STANDING).toShared().toString()), 0, 16) } }.toByteArray())
            poses = ByteString(ByteArray(visible.size) { visible[it].pose.number.toByte() })
        }
        return GetSharedOutlineResponse {
            this.outline = outline
            // The text has all fields, so its hash changes exactly when the outline changes.
            version = ByteString(hash(outline.toString()), 0, 16)
            sharingCounter = counter
        }
    }

    private fun bytesOfIds(ids: List<Uuid>) = ByteArray(ids.size * 16).also { bytes -> ids.forEachIndexed { index, id -> id.toByteArray().copyInto(bytes, index * 16) } }

    private fun hash(text: String) = MessageDigest.getInstance("SHA-256").digest(text.encodeToByteArray())

    /** The limits of `library` for one part. An item that doesn't fit alone gives its other reads in the next parts. */
    @Synchronized
    fun items(after: String?, readsOfItem: Int?, maxItems: Int): GetSharedItemsResponse {
        val visible = visible()
        var next = 0
        if (after != null) {
            val index = visible.indexOfFirst { it.id == after }
            if (index < 0) return GetSharedItemsResponse { unknownItem = true; sharingCounter = counter }
            next = index + 1
        }
        var bytes = 0
        var readCount = 0
        fun take(reads: List<SharedRead>) = reads.takeWhile { read ->
            val size = (if (read.presence.hasReview) read.review.encodeToByteArray().size else 0) + 32
            (readCount < 2_500 && (bytes + size <= 384 * 1024 || readCount == 0)).also { fits -> if (fits) { bytes += size; readCount++ } }
        }

        val continued = if (readsOfItem == null) emptyList() else take(visible[next - 1].toShared().reads.drop(readsOfItem))
        var hasMore = readsOfItem != null && readsOfItem + continued.size < visible[next - 1].reviews.size
        val items = mutableListOf<SharedItem>()
        while (!hasMore && next < visible.size && items.size < maxItems) {
            val item = visible[next].toShared()
            val reads = take(item.reads)
            if (reads.size < item.reads.size && (items.isNotEmpty() || continued.isNotEmpty())) break
            hasMore = reads.size < item.reads.size
            items += visible[next].toShared(reads)
            next++
        }
        return GetSharedItemsResponse {
            continuedReads = continued
            this.items = items
            hasMoreReads = hasMore
            sharingCounter = counter
        }
    }

    private fun FakeBook.toShared(someReads: List<SharedRead>? = null) = SharedItem {
        val book = this@toShared
        id = book.id
        recordId = book.editionId
        pose = book.pose
        if (!book.isOnCart) status = ItemStatus {
            kind = book.statusId?.let { ItemStatus.Kind.CustomStatusId(it) } ?: ItemStatus.Kind.BuiltIn(BuiltInStatus.NOT_STARTED)
        }
        reads = someReads ?: book.reviews.map { text ->
            SharedRead {
                date = "2026"
                review = text
                if (showsRatings) book.ratingQuarters?.let { ratingQuarters = it }
            }
        }
        book.opinion?.let { (rating, text) ->
            opinion = SharedOpinion {
                if (showsRatings) ratingQuarters = rating
                review = text
            }
        }
        book.facts(this)
    }
}

/** The accounts and the sharing of `library`. */
class FakeLibrary {
    private val lookupCount = AtomicInteger()

    /**
     * Runs in each lookup of an account: after the check of a message, and before its transaction. The user name is `null` for a lookup by
     * the ID.
     */
    @Volatile
    var duringLookup: suspend (userName: String?) -> Unit = {}

    /** The number of calls that looked for an account. */
    val lookups: Int get() = lookupCount.get()

    private val owners = ConcurrentHashMap<String, FakeOwner>()

    /** The number of calls of GetSharedOutline. */
    val outlineReads = AtomicInteger()

    /** With 1, each page has one item. */
    @Volatile
    var maxItemsOfPart = 500

    /** Runs before each answer of GetSharingCounter, which `federation` calls before it gives away a page. */
    @Volatile
    var beforeCounter: suspend (call: Int) -> Unit = {}

    @Volatile
    var beforeItem: suspend (call: Int) -> Unit = {}

    /** Runs around each GetSharedOutline and GetSharedItems. */
    @Volatile
    var aroundRead: suspend (read: () -> Any) -> Any = { it() }

    /** An administrator exists, also when a test adds no person. */
    @Volatile
    var hasAccounts = true

    @Volatile
    var wingsOfInstance: List<Wing> = listOf(Wing.BOOKS)

    private val counterCalls = AtomicInteger()
    private val itemCalls = AtomicInteger()

    fun add(userName: String) = FakeOwner(Uuid.random().toString(), userName).also { owners[userName] = it }

    /** `library` deletes the account at once. The other services follow. */
    fun delete(owner: FakeOwner) {
        owners.remove(owner.userName)
        deletions += AccountDeletion { accountId = owner.id; userName = owner.userName }
    }

    /** The deletions that aren't complete. */
    val deletions: MutableList<AccountDeletion> = CopyOnWriteArrayList()

    @Volatile
    var failsToFinish = false

    /** The answer to FindUsedRecords has only these records. */
    val usedRecords: MutableSet<String> = ConcurrentHashMap.newKeySet()

    fun owner(userName: String): FakeOwner = owners.getValue(userName)

    fun userName(accountId: String): String = ownerOf(accountId).userName

    /** For the calls of SharingService. */
    private fun visibleOwner(accountId: String) =
        ownerOf(accountId).also {
            if (it.isOff) {
                it.refusedReads++
                throw GrpcStatusCode.FAILED_PRECONDITION.asException("This account is off.")
            }
        }

    private fun ownerOf(accountId: String) = owners.values.find { it.id == accountId } ?: notFound("This account doesn't exist.")

    /** The next message is number 1. */
    fun restartCounts() {
        counterCalls.set(0)
        itemCalls.set(0)
        outlineReads.set(0)
    }

    val accountService = object : AccountService by unused() {
        override suspend fun getInstanceInfo(message: GetInstanceInfoRequest): GetInstanceInfoResponse {
            val answer = this@FakeLibrary.hasAccounts
            return GetInstanceInfoResponse {
                hasAccounts = answer
                wings = this@FakeLibrary.wingsOfInstance
            }
        }

        override suspend fun findAccount(message: FindAccountRequest): FindAccountResponse {
            lookupCount.incrementAndGet()
            duringLookup((message.key as? FindAccountRequest.Key.UserName)?.value)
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
                    state = if (owner.isOff) AccountState.OFF else AccountState.ACTIVE
                }
            }
        }
    }

    val administrationService = object : AccountAdministrationService by unused() {
        override suspend fun listInactiveAccounts(message: ListInactiveAccountsRequest): ListInactiveAccountsResponse {
            val off = owners.values.filter { it.isOff }.map { it.id }
            return ListInactiveAccountsResponse { accountIds = off }
        }

        override suspend fun listAccountDeletions(message: ListAccountDeletionsRequest): ListAccountDeletionsResponse {
            val open = this@FakeLibrary.deletions.toList()
            return ListAccountDeletionsResponse { deletions = open }
        }

        override suspend fun findUsedRecords(message: FindUsedRecordsRequest): FindUsedRecordsResponse =
            FindUsedRecordsResponse { usedRecordIds = message.recordIds.filter { it in usedRecords } }

        override suspend fun finishAccountDeletion(message: FinishAccountDeletionRequest): FinishAccountDeletionResponse {
            if (failsToFinish) throw GrpcStatusCode.UNAVAILABLE.asException("No library")
            deletions.removeIf { it.accountId == message.accountId }
            return FinishAccountDeletionResponse {}
        }
    }

    /** The wings of all calls for the outline, the items, and the counter. This fake has the books for each wing, so only `federation` protects them. */
    val askedWings: MutableList<Pair<String, Wing>> = CopyOnWriteArrayList()

    /** The kinds in all calls for the outline and the items. */
    val askedKinds: MutableList<List<ItemKind>> = CopyOnWriteArrayList()

    val sharingService = object : SharingService by unused() {
        override suspend fun getSharedOutline(message: GetSharedOutlineRequest): GetSharedOutlineResponse {
            outlineReads.incrementAndGet()
            askedWings += "outline" to message.wing
            askedKinds += message.knownKinds
            val owner = visibleOwner(message.accountId)
            return aroundRead {
                if (owner.extraShelves >= 2_000 || owner.books.size > 200_000) throw GrpcStatusCode.RESOURCE_EXHAUSTED.asException("Too large")
                owner.outline()
            } as GetSharedOutlineResponse
        }

        override suspend fun getSharedItems(message: GetSharedItemsRequest): GetSharedItemsResponse {
            askedWings += "items" to message.wing
            askedKinds += message.knownKinds
            val owner = visibleOwner(message.accountId)
            return aroundRead {
                owner.items(
                    message.afterItemId.takeIf { message.presence.hasAfterItemId },
                    message.readsOfItem.takeIf { message.presence.hasReadsOfItem },
                    maxItemsOfPart,
                )
            } as GetSharedItemsResponse
        }

        override suspend fun getSharedItem(message: GetSharedItemRequest): GetSharedItemResponse {
            beforeItem(itemCalls.incrementAndGet())
            owners.values.find { it.id == message.accountId }?.let { visibleOwner(it.id) }
            val book = owners.values.find { it.id == message.accountId }?.visible()?.find { it.id == message.itemId }
                ?: notFound("This book doesn't exist.")
            return GetSharedItemResponse { recordId = book.editionId; kind = book.kind }
        }

        override suspend fun getSharingCounter(message: GetSharingCounterRequest): GetSharingCounterResponse {
            beforeCounter(counterCalls.incrementAndGet())
            askedWings += "counter" to message.wing
            return GetSharingCounterResponse { sharingCounter = visibleOwner(message.accountId).counter }
        }
    }

    private fun notFound(text: String): Nothing = throw GrpcStatusCode.NOT_FOUND.asException(text)
}

/** Has an edition for each ID that isn't in [missing]. */
/** The service of the imports. `federation` only tells it about deleted accounts. */
class FakeImports : ImportService by unused() {
    val deletedAccounts: MutableList<String> = CopyOnWriteArrayList()

    @Volatile
    var failsToDelete = false

    override suspend fun deleteAccountData(message: DeleteImportsRequest): DeleteImportsResponse {
        if (failsToDelete) throw GrpcStatusCode.UNAVAILABLE.asException("No imports")
        deletedAccounts += message.accountId
        return DeleteImportsResponse {}
    }
}

class FakeCatalog : CatalogService by unused() {
    val missing: MutableSet<String> = ConcurrentHashMap.newKeySet()
    val withoutCover: MutableSet<String> = ConcurrentHashMap.newKeySet()

    /** The image of each cover. `null`: three chunks that are no image. */
    @Volatile
    var image: TestImage? = null

    /** Another source than [EditionSource.MANUAL] gives each edition a key that a friend gets. */
    @Volatile
    var source: EditionSource = EditionSource.MANUAL

    /** Extra bytes in the title of each edition. */
    @Volatile
    var padding = ""

    /** The manual editions of each account. */
    val manualEditions = ConcurrentHashMap<String, List<String>>()

    /** The calls of DeleteAccountData: the account and the kept editions. */
    val deletedAccounts: MutableList<Pair<String, List<String>>> = CopyOnWriteArrayList()

    @Volatile
    var failsToDelete = false

    override suspend fun listManualRecords(message: ListManualRecordsRequest) =
        ListManualRecordsResponse { recordIds = manualEditions[message.accountId].orEmpty() }

    override suspend fun deleteAccountData(message: DeleteAccountDataRequest): DeleteAccountDataResponse {
        if (failsToDelete) throw GrpcStatusCode.UNAVAILABLE.asException("No catalog")
        deletedAccounts += message.accountId to message.keptRecordIds
        return DeleteAccountDataResponse {}
    }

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
        source = this@FakeCatalog.source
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

/** Has a record for each ID that isn't in [missing]: the one of [records], or else a film. Each record has the values that a friend must never get. */
class FakeRecords : RecordService by unused() {
    val missing: MutableSet<String> = ConcurrentHashMap.newKeySet()
    val records = ConcurrentHashMap<String, Record>()

    /** The number of IDs in each call. */
    val calls: MutableList<Int> = CopyOnWriteArrayList()

    override suspend fun getRecords(message: GetRecordsRequest): GetRecordsResponse {
        calls += message.ids.size
        val (unknown, known) = message.ids.distinct().partition { it in missing }
        return GetRecordsResponse {
            records = known.map { this@FakeRecords.records[it] ?: record(it, Record.Details.Film(Film { directors = listOf("Director"); runtimeMinutes = 116 })) }
            missingIds = unknown
        }
    }

    companion object {
        const val PRIVATE = "Canary"

        fun record(recordId: String, details: Record.Details?, title: String = "Title") = Record {
            id = recordId
            this.title = title
            originalTitle = PRIVATE
            originalLanguage = PRIVATE
            year = 1984
            manual = true
            externalKeys = listOf(ExternalKey { source = PRIVATE; key = PRIVATE })
            this.details = details
            cover = Cover {
                key = PRIVATE
                width = 100
                height = 200
                dominantColors = listOf("#112233")
            }
        }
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
