@file:OptIn(ExperimentalRpcApi::class)

package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.federation.remote.AskedWing
import io.github.mr3zee.artlibrary.federation.remote.RemotePage
import io.github.mr3zee.artlibrary.federation.remote.readRemotePage
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedPageStart
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.federation.v1.copy
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.CoverCrop
import io.github.mr3zee.artlibrary.library.v1.CoverCrops
import io.github.mr3zee.artlibrary.library.v1.SharedPose
import io.github.mr3zee.artlibrary.library.v1.invoke
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlinx.coroutines.flow.toList
import kotlinx.io.Buffer
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi

/** Visits between this release and the one before films, series, and games had records (M6). */
class MixedVersionsTest {
    private val marshaller = grpcMarshallerOf<ReadSharedLibraryResponse>()

    /** Two books on a shelf and one on the cart, with each fact that a book can have. */
    private fun FakeOwner.fill() {
        fun id(number: Int) = "00000000-0000-4000-8000-${"$number".padStart(12, '0')}"
        shelfId = id(1)
        statuses = listOf(id(2), id(3))
        val crop: (Int) -> CoverCrop = { CoverCrop { left = it; top = 2; height = 3 } }
        setBooks {
            listOf(
                FakeBook(id(10), id(20), statusId = id(2), ratingQuarters = 30, reviews = listOf("One", "Two"), pose = SharedPose.LYING),
                FakeBook(
                    id(11), id(21), opinion = 16 to "So far", pose = SharedPose.ON_ITEM_BEFORE,
                    facts = { format = BookFormat.PAPER; coverCrops = CoverCrops { coverKey = "key-${id(21)}"; standing = crop(1); lying = crop(4) } },
                ),
                FakeBook(id(12), id(22), isOnCart = true),
            )
        }
    }

    /** One line for each message. The version isn't comparable: it is a hash of values that never leave the instance. */
    private suspend fun TestFederation.pageOfBooks(): List<String> {
        catalog.source = EditionSource.OPEN_LIBRARY
        val ann = person("ann").also { it.owner.fill() }
        val eve = Stranger(this, "evil.example")
        return eve.library(eve.befriend(ann)).toList().map { message ->
            val start = (message.part as? ReadSharedLibraryResponse.Part.Start)?.value
            val shown = if (start == null) message else ReadSharedLibraryResponse {
                part = ReadSharedLibraryResponse.Part.Start(start.copy { version = ByteString(ByteArray(16)) })
            }
            marshaller.encode(shown).readByteArray().toHexString()
        }
    }

    private val pageOfM6 get() = checkNotNull(javaClass.getResource("/page-of-books-m6.txt")).readText().trim().lines()

    /** A reader with the release before gets the same bytes as from an owner with its own release. */
    @Test
    fun aPageOfBooksHasTheBytesOfTheReleaseBefore() = federationTest(domain = "b.example") {
        assertEquals(pageOfM6, pageOfBooks())
    }

    /** The owner has all rooms. A reader with the release before asks for the books and names no wing feature. */
    @Test
    fun aReaderOfTheReleaseBeforeSeesTheBooksOnly() = federationTest(domain = "b.example") {
        val ann = person("ann")
        val rooms = OwnerOfAllKinds(this, ann.owner)
        val eve = Stranger(this, "evil.example")
        val id = eve.befriend(ann)
        suspend fun ask(wing: Wing) = eve.library(id, wing = wing).toList()
        val start = (ask(Wing.BOOKS).first().part as ReadSharedLibraryResponse.Part.Start).value
        assertEquals(listOf(Wing.BOOKS), start.library.wings)
        assertEquals(1, start.library.itemCount)
        rooms.fill(Wing.VIDEO)
        for (wing in listOf(Wing.VIDEO, Wing.GAMES)) {
            val answer = ask(wing)
            assertEquals(0, (answer.single().part as ReadSharedLibraryResponse.Part.Start).value.library.itemCount, "$wing")
        }
    }

    /** This release reads the bytes that an owner with the release before sends, and shows each fact. */
    @Test
    fun aReaderOfThisReleaseShowsAPageOfTheReleaseBefore() {
        val messages = pageOfM6.map { marshaller.decode(Buffer().apply { write(it.hexToByteArray()) }) }
        val features = listOf("wing-video", "wing-games")
        val page = assertIs<RemotePage.Open>(readRemotePage(messages, AskedWing(Wing.BOOKS, features), null, null, "ann")).page
        val sent = messages.flatMap { (it.part as? ReadSharedLibraryResponse.Part.Batch)?.value?.items.orEmpty() }
        assertEquals(3, page.items.size)
        // The fake catalog has a title with a space at the end, and the reader cleans it.
        assertEquals("$sent".replace("title=Title ,", "title=Title,"), "${page.items}")
        assertEquals(emptyList(), page.unknownItems)
    }

    /** An owner with a release that has only the books answers each other wing with an empty room that its list of wings lacks. */
    @Test
    fun anOwnerWithOnlyTheBooksHasNoOtherRoom() {
        val start = ReadSharedLibraryResponse {
            part = ReadSharedLibraryResponse.Part.Start(SharedPageStart {
                version = ByteString(ByteArray(16))
                wing = Wing.VIDEO
                library = SharedLibraryHeader { ownerDisplayName = "Ann"; wings = listOf(Wing.BOOKS) }
            })
        }
        val page = assertIs<RemotePage.Open>(readRemotePage(listOf(start), AskedWing(Wing.VIDEO, listOf("wing-video")), null, null, "ann")).page
        assertEquals(listOf(Wing.BOOKS), checkNotNull(page.header).wings)
        assertEquals(emptyList(), page.items)
    }
}
