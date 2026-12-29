package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.FrontCrop
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.library.cropsOf
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.PictureProblem
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.books.Picture
import io.github.mr3zee.artlibrary.client.checkPicture
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.save
import io.github.mr3zee.artlibrary.client.library.withItem
import io.github.mr3zee.artlibrary.client.records.RecordsApi
import io.github.mr3zee.artlibrary.client.records.toRequest
import io.github.mr3zee.artlibrary.client.toPictureProblem
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.CoverPart
import io.github.mr3zee.artlibrary.domain.LID_LABEL_RATIO
import io.github.mr3zee.artlibrary.domain.frontOn
import io.github.mr3zee.artlibrary.domain.partFor
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

/** The place that shows the part (P-259): the lid of a can, or the front of the standing case of a series. */
enum class TableSide { POSTER, FRONT }

/** @property table `null` while no table is there */
data class LightTableState(val table: LightTable? = null)

/**
 * The table with the picture of a film or of a series.
 *
 * @property picture `null`: the item has no picture yet, so the glass is empty
 * @property hasSides the user can change to the other [TableSide]
 * @property canReplace the user can add another picture. Only the record of another creator can't get one.
 * @property isUploading a picture is on its way to the server
 * @property pictureProblem why the last picture isn't on the glass
 * @property canSendAgain the same picture can work later, see [LightTableViewModel.sendAgain]
 * @property problem why the table couldn't keep the part
 */
data class LightTable(
    val itemId: String,
    val title: String,
    val side: TableSide,
    val hasSides: Boolean,
    val picture: TablePicture?,
    val canReplace: Boolean,
    val isUploading: Boolean,
    val pictureProblem: Message?,
    val canSendAgain: Boolean,
    val isSaving: Boolean,
    val problem: Problem?,
)

/**
 * The picture on the glass, with the window of the open side.
 *
 * @property url the large picture, or `null` for the file of the user that isn't on the server yet
 * @property poster the part on the lid now, also while the other side is open. `null` is the part that the room chooses.
 * @property front the same for the front of a standing case
 * @property least the least [PictureWindow.size]
 * @property isChosen the user chose this part. Otherwise the window has the part that the library shows by itself.
 */
data class TablePicture(
    val url: String?,
    val width: Int,
    val height: Int,
    val window: PictureWindow,
    val part: CoverPart,
    val poster: CoverPart?,
    val front: CoverPart?,
    val least: Double,
    val isChosen: Boolean,
)

/**
 * The light table (P-151, P-258): the user chooses which part of the picture a film or a series shows, and gives it another picture.
 *
 * Nothing changes in the room before [keep]. [leave] forgets all changes, also a new picture. The server deletes a picture that nobody uses.
 *
 * @param store the room with the films and the series
 */
class LightTableViewModel(
    private val store: LibraryStore,
    private val books: BooksApi,
    private val records: RecordsApi,
    private val drafts: Drafts,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<LightTableState>(LightTableState(), dispatcher) {
    /** A picture and its two parts. @property cover `null` for a file that isn't on the server yet */
    private data class Glass(val cover: RecordCover?, val width: Int, val height: Int, val poster: CoverCrop? = null, val front: FrontCrop? = null) {
        val ratio: Double get() = width.toDouble() / height
    }

    /** A file of the user. @property glass the file on the table, or `null` when the browser doesn't know its size */
    private class NewPicture(val file: Picture, var glass: Glass?)

    /** @property frontRatio the width of the picture on the front divided by its height, or `null` when the front has no part of its own */
    private class Work(val itemId: String, val frontRatio: Double?, var glass: Glass?) {
        var side = TableSide.POSTER

        /** The last picture that the server has. It comes back when the new one fails. */
        var arrived = glass

        /** The user added the picture on the glass. The record gets it with [keep]. */
        var hasNewPicture = false
        var picture: NewPicture? = null
        var upload: Job? = null
        var pictureProblem: PictureProblem? = null
        var isSaving = false
        var problem: Problem? = null
        val isUploading: Boolean get() = upload?.isActive == true

        fun shape(glass: Glass) = WindowShape(glass.ratio, if (side == TableSide.POSTER) LID_LABEL_RATIO else checkNotNull(frontRatio))
    }

    private var work: Work? = null

    override fun onFirstSubscribe() {
        // The table goes away when the user signs out, and when another device puts the item into the crate or gives it away.
        scope.launch { store.state.collect { show() } }
        scope.launch { drafts.changes.collect { show() } }
    }

    /**
     * Brings the table. It does nothing for an item that isn't in the room.
     *
     * @param frontRatio the width of the picture on the front of a series divided by its height. `null` for a film, and for a case whose front shows
     * the complete poster.
     */
    fun open(itemId: String, frontRatio: Double? = null) {
        if (work?.isSaving == true) return
        val item = itemOf(itemId) ?: return
        work = Work(itemId, frontRatio, glassOf(item, recordOf(item)))
        show()
    }

    private fun glassOf(item: LibraryItem, record: MediaRecord?): Glass? = record?.cover?.let { cover ->
        val crops = item.cropsOf(cover)
        Glass(cover, cover.width, cover.height, crops?.poster, crops?.front)
    }

    /** The table goes back without a change. */
    fun leave() {
        val work = work ?: return
        if (work.isSaving) return
        work.upload?.cancel()
        close(work)
    }

    fun turnTo(side: TableSide) {
        val work = editable() ?: return
        if (side == TableSide.FRONT && work.frontRatio == null) return
        work.side = side
        show()
    }

    /** Puts the window over another part. Outside of the picture, it stops at the edge. */
    fun place(window: PictureWindow) {
        val work = editable() ?: return
        val glass = work.glass ?: return
        val shape = work.shape(glass)
        work.glass = when (work.side) {
            TableSide.POSTER -> glass.copy(poster = shape.toPosterCrop(shape.fit(window, shape.leastPoster)).toApi())
            TableSide.FRONT -> glass.copy(front = shape.toFrontCrop(shape.fit(window, shape.leastFront)).toApi())
        }
        show()
    }

    /** "As it was": the open side shows the part that the library chooses. */
    fun reset() {
        val work = editable() ?: return
        val glass = work.glass ?: return
        work.glass = if (work.side == TableSide.POSTER) glass.copy(poster = null) else glass.copy(front = null)
        show()
    }

    // The picture.

    /**
     * Puts another picture on the glass and sends it. When the server refuses it, the old picture comes back.
     *
     * @param contentType for example `image/jpeg`
     * @param width the size in pixels, or `null` when only the server can read it. Then the old picture stays until the new one is there.
     */
    fun addPicture(content: ByteArray, contentType: String, width: Int? = null, height: Int? = null) {
        val work = editable() ?: return
        if (!canReplace(work)) return
        work.upload?.cancel()
        work.picture = null
        if (work.glass?.cover == null) work.glass = work.arrived
        val problem = checkPicture(content, contentType)
        if (problem != null) {
            work.pictureProblem = problem
            return show()
        }
        val glass = if (width == null || height == null || width <= 0 || height <= 0) null else Glass(cover = null, width, height)
        work.picture = NewPicture(Picture(content, contentType), glass)
        sendAgain()
    }

    /** Sends the last picture again. */
    fun sendAgain() {
        val work = editable() ?: return
        val picture = work.picture ?: return
        if (work.isUploading) return
        if (work.glass?.cover != null) work.arrived = work.glass
        work.pictureProblem = null
        picture.glass?.let { work.glass = it }
        val upload = drafts.scope.launch {
            val problem = try {
                val cover = books.uploadCover(picture.file.content, picture.file.contentType)
                currentCoroutineContext().ensureActive()
                val moved = work.glass?.takeIf { it.cover == null }
                work.glass = moved?.copy(cover = cover, width = cover.width, height = cover.height) ?: Glass(cover, cover.width, cover.height)
                work.hasNewPicture = true
                null
            } catch (e: GatewayException) {
                currentCoroutineContext().ensureActive()
                e.toPictureProblem(picture.file.content)
            }
            if (problem == null) {
                work.picture = null
                return@launch
            }
            // The user can have moved the window over the new picture. It has the same place when the next try starts.
            work.glass?.takeIf { it.cover == null }?.let { picture.glass = it }
            if (!problem.canRetry) work.picture = null
            if (work.glass?.cover == null) work.glass = work.arrived
            work.pictureProblem = problem
        }
        work.upload = upload
        upload.invokeOnCompletion { drafts.touch() }
        show()
    }

    // The save.

    /** Saves the picture and its parts, and the table goes back. It waits for a picture that is on its way. After a failure, the table stays. */
    fun keep() {
        val work = editable() ?: return
        work.isSaving = true
        work.problem = null
        show()
        drafts.scope.launch {
            val isWaiting = work.isUploading
            work.upload?.join()
            // The user sees the reason first and decides. The next call keeps the old picture.
            val isRefused = isWaiting && work.pictureProblem != null
            if (!isRefused) work.problem = save(work)
            work.isSaving = false
            if (isRefused || work.problem != null) drafts.touch() else close(work)
        }
    }

    private suspend fun save(work: Work): Problem? {
        val glass = work.glass ?: return null
        val cover = glass.cover ?: return null
        val item = itemOf(work.itemId) ?: return null
        val record = recordOf(item) ?: return null
        if (work.hasNewPicture && record.cover?.key != cover.key) changePicture(record, cover)?.let { return it }
        val old = item.coverCrops
        val onSpine = item.cropsOf(cover)
        val new = CoverCrops(cover.key, onSpine?.standing, onSpine?.lying, glass.poster, glass.front)
            .takeIf { it != CoverCrops(cover.key) }
        if (new == old) return null
        return store.save(
            preview = { library -> library.withItem(work.itemId) { it.copy(coverCrops = new) } },
            send = { setCoverCrops(work.itemId, SetCoverCropsRequest(new)) },
            isSaved = { it.item(work.itemId)?.coverCrops == new },
        )
    }

    /** A second try after a lost answer is safe, because the request has all values of the record. */
    private suspend fun changePicture(record: MediaRecord, cover: RecordCover): Problem? = try {
        val changed = records.updateManual(record.id, record.toRequest().copy(coverKey = cover.key))
        currentCoroutineContext().ensureActive()
        store.replaceRecord(changed)
        null
    } catch (e: GatewayException) {
        currentCoroutineContext().ensureActive()
        e.toProblem()
    }

    private fun close(work: Work) {
        if (this.work === work) this.work = null
        show()
    }

    /** Returns `null` also while the table saves. */
    private fun editable(): Work? = work?.takeIf { !it.isSaving }

    private fun itemOf(itemId: String): LibraryItem? = store.state.value.library?.item(itemId)?.takeIf { it.place != ItemPlace.Crate }

    private fun recordOf(item: LibraryItem): MediaRecord? = store.state.value.library?.recordOf(item)

    private fun canReplace(work: Work): Boolean = itemOf(work.itemId)?.let(::recordOf)?.manual == true

    private fun show() {
        val work = work
        val item = work?.let { itemOf(it.itemId) }
        val record = item?.let(::recordOf)
        if (work == null || item == null || record == null) {
            this.work = null
            mutableState.value = LightTableState()
            return
        }
        // Another device gave the item another picture.
        val isOld = !work.hasNewPicture && work.picture == null && work.glass?.cover?.key != record.cover?.key
        if (isOld) work.glass = glassOf(item, record)
        mutableState.value = LightTableState(
            LightTable(
                itemId = work.itemId,
                title = record.title,
                side = work.side,
                hasSides = work.frontRatio != null,
                picture = work.glass?.let { pictureOf(work, it) },
                canReplace = record.manual,
                isUploading = work.isUploading,
                pictureProblem = work.pictureProblem?.message,
                canSendAgain = work.pictureProblem?.canRetry == true && work.picture != null,
                isSaving = work.isSaving,
                problem = work.problem,
            ),
        )
    }

    private fun pictureOf(work: Work, glass: Glass): TablePicture {
        val shape = work.shape(glass)
        val isPoster = work.side == TableSide.POSTER
        val poster = glass.poster?.toDomain()?.partFor(glass.ratio, LID_LABEL_RATIO)
        // The front follows the poster until the user moves it (P-259).
        val front = work.frontRatio?.let { frontRatio ->
            CoverCrops(coverKey = "", poster = glass.poster, front = glass.front).toDomain().frontOn(glass.ratio)?.partFor(glass.ratio, frontRatio)
        }
        val window = if (isPoster) poster?.let(shape::windowOf) ?: shape.middle else front?.let(shape::windowOf) ?: shape.upperPart
        return TablePicture(
            url = glass.cover?.coverUrl,
            width = glass.width,
            height = glass.height,
            window = window,
            part = shape.partOf(window),
            poster = poster,
            front = front,
            least = if (isPoster) shape.leastPoster else shape.leastFront,
            isChosen = if (isPoster) glass.poster != null else glass.front != null,
        )
    }
}
