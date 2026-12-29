package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.export.Archive
import io.github.mr3zee.artlibrary.api.export.ArchiveFile
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.api.export.HISTORY_FILE
import io.github.mr3zee.artlibrary.api.export.IMPORTS_END
import io.github.mr3zee.artlibrary.api.export.IMPORTS_FILE
import io.github.mr3zee.artlibrary.api.export.archiveName
import io.github.mr3zee.artlibrary.api.export.historyStart
import io.github.mr3zee.artlibrary.client.export.ExportApi
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.io.encoding.Base64
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

/** Makes the same file as the server, but without compression. */
internal class MemoryExportApi(
    private val state: MemoryState,
    private val call: MemoryCalls,
    private val sharing: SharingApi,
    private val library: (Wing) -> LibraryApi,
) : ExportApi {
    /** The last export of each account. */
    private val starts = mutableMapOf<String, Instant>()

    override suspend fun export(request: ExportRequest, receive: (ByteArray) -> Unit): String {
        val owner = call { state.session().account.also { checkPause(it.id) } }
        val now = state.clock.now()
        val covers = state.uploads[owner.id].orEmpty().sorted().map { state.covers.getValue(it) }
        val archive = Archive(request, uploads = covers.associate { it.key to "covers/${it.key}.${typeOf(it.coverUrl)}" }, SOFTWARE, now)
        val zip = StoredZip()
        fun write(files: List<ArchiveFile>) = files.forEach { receive(zip.entry(it.name, it.text().encodeToByteArray())) }

        val settings = sharing.getSharing()
        write(listOf(archive.account(owner, settings)))
        val rooms = settings.wings.map { library(it.wing).loadLibrary(known = null)!!.library }
        for (room in rooms) write(archive.room(room, keys = emptyMap()))
        for (cover in covers) {
            receive(zip.entry("covers/${cover.key}.${typeOf(cover.coverUrl)}", Base64.decode(cover.coverUrl.substringAfter(','))))
        }
        val history = rooms.flatMap(archive::history).joinToString("", prefix = historyStart())
        receive(zip.entry(HISTORY_FILE, history.encodeToByteArray()))
        // The demo has no imports.
        receive(zip.entry(IMPORTS_FILE, (archive.importsStart(emptyList()) + IMPORTS_END).encodeToByteArray()))
        val used = rooms.flatMapTo(mutableSetOf()) { room ->
            (room.items + room.crate.map { it.item }).map { it.recordId } + room.deliveries.flatMap { it.lines }.mapNotNull { it.recordId }
        }
        write(
            archive.end(
                books = state.editions.values.filter { it.createdBy == owner.id && it.edition.id !in used }.map { it.edition },
                media = state.records.values.filter { it.createdBy == owner.id && it.id !in used }.map { it.toApi() },
            ),
        )
        receive(zip.end())
        return archiveName(now)
    }

    private fun checkPause(account: String) {
        val now = state.clock.now()
        if (starts[account]?.let { now < it + 1.minutes } == true) {
            fail(429, ApiErrorCode.TOO_MANY_REQUESTS, "You asked for a copy a moment ago. Wait a minute.")
        }
        starts[account] = now
    }

    /** @param url `data:image/png;base64,…` */
    private fun typeOf(url: String): String = when (url.substringAfter("image/").substringBefore(';')) {
        "png" -> "png"
        "webp" -> "webp"
        else -> "jpg"
    }

    private companion object {
        const val SOFTWARE = "demo"
    }
}
