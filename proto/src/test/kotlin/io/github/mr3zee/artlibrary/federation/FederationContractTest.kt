package io.github.mr3zee.artlibrary.federation

import com.google.protobuf.DescriptorProtos.DescriptorProto
import com.google.protobuf.DescriptorProtos.FieldDescriptorProto
import com.google.protobuf.DescriptorProtos.FileDescriptorProto
import com.google.protobuf.DescriptorProtos.FileDescriptorSet
import com.google.protobuf.DescriptorProtos.MethodDescriptorProto
import io.github.mr3zee.artlibrary.domain.AccountLimits
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.ManualEditionLimits
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RecordLimits
import java.io.File
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Pins the parts of `artlibrary.federation.v1` that must never change without a decision. */
class FederationContractTest {
    private val files: List<FileDescriptorProto> =
        FileDescriptorSet.parseFrom(File(System.getProperty("contract.descriptor")).readBytes()).fileList
            .filter { it.`package` == "artlibrary.federation.v1" }
            .sortedBy { it.name }

    /**
     * A new line in the table is a compatible change. A changed or removed line breaks other instances.
     * See "Rules for the contract" in `docs/federation.md`.
     */
    @Test
    fun keepsNumbersTypesAndNames() {
        val golden = checkNotNull(javaClass.getResource("/federation/v1.txt")).readText()
        assertEquals(golden.trim(), files.flatMap(::describe).joinToString("\n"))
    }

    /** Another instance never learns that a reader opened a letter (P-263). */
    @Test
    fun hasNoWordAboutAnOpenedLetter() {
        val lines = files.flatMap(::describe)
        val words = Regex("letter|opened|seen|unread|read_at", RegexOption.IGNORE_CASE)
        assertEquals(emptyList(), lines.filter { words.containsMatchIn(it) })
    }

    @Test
    fun startsEachEnumWithUnspecified() {
        for (enum in files.flatMap { it.enumTypeList }) {
            assertEquals(0, enum.valueList.first().number, enum.name)
            assertTrue(enum.valueList.first().name.endsWith("_UNSPECIFIED"), enum.name)
        }
    }

    /** The limits of v1 are frozen. The numbers here are fixed on purpose and don't come from `shared/domain`. */
    @Test
    fun documentsTheFrozenLimits() {
        val comments = files.flatMap(::comments).toMap()
        for ((element, limits) in FROZEN_LIMITS) {
            val comment = checkNotNull(comments[element]) { "$element has no comment" }
            // The number must end with the text. Otherwise "At most 100" also accepts "At most 1000".
            for (limit in limits) assertContains(comment, Regex(Regex.escape(limit) + "(?![0-9,]*[0-9])"), message = element)
        }
    }

    /** With a higher own limit, the sender must cut the value. This test then shows that the code for it is due. */
    @Test
    fun ownLimitsFitIntoTheContract() {
        val limits = listOf(
            AccountLimits.USER_NAME_MAX_LENGTH to 30,
            AccountLimits.DISPLAY_NAME_MAX_LENGTH to 60,
            LibraryLimits.SHELF_NAME_MAX_LENGTH to 60,
            LibraryLimits.CUSTOM_STATUS_NAME_MAX_LENGTH to 30,
            LibraryLimits.MAX_CUSTOM_STATUSES to 100,
            LibraryLimits.REVIEW_MAX_LENGTH to 10_000,
            Rating.MIN_QUARTERS to 4,
            Rating.MAX_QUARTERS to 40,
            ManualEditionLimits.TITLE_MAX_LENGTH to 500,
            ManualEditionLimits.AUTHOR_MAX_LENGTH to 200,
            ManualEditionLimits.MAX_AUTHORS to 50,
            ManualEditionLimits.PUBLISHER_MAX_LENGTH to 200,
            ManualEditionLimits.PAGE_COUNT.last to 100_000,
            ManualEditionLimits.SIZE_MM.last to 2_000,
            RecordLimits.TITLE_MAX_LENGTH to 500,
            RecordLimits.NAME_MAX_LENGTH to 200,
            RecordLimits.MAX_NAMES to 50,
            RecordLimits.YEAR.last to 9_999,
            RecordLimits.RUNTIME_MINUTES.last to 60_000,
            RecordLimits.MAX_SEASONS to 200,
            RecordLimits.SEASON_NAME_MAX_LENGTH to 100,
        )
        for ((own, contract) in limits) assertTrue(own <= contract, "$own is above the limit $contract of v1")
        assertTrue(AccountLimits.USER_NAME_MIN_LENGTH >= 3)
    }

    private fun describe(file: FileDescriptorProto): List<String> = buildList {
        for (service in file.serviceList) for (method in service.methodList) add(describe(service.name, method))
        for (message in file.messageTypeList) {
            add("message ${message.name}")
            for (field in message.fieldList) add("  ${field.number} ${describe(message, field)}")
            for (range in message.reservedRangeList) for (number in range.start until range.end) add("  $number reserved")
            for (name in message.reservedNameList) add("  reserved $name")
        }
        for (enum in file.enumTypeList) {
            add("enum ${enum.name}")
            for (value in enum.valueList) add("  ${value.number} ${value.name}")
        }
    }

    private fun describe(service: String, method: MethodDescriptorProto): String {
        val response = (if (method.serverStreaming) "stream " else "") + method.outputType.simpleName()
        val request = (if (method.clientStreaming) "stream " else "") + method.inputType.simpleName()
        return "rpc $service/${method.name}($request) returns ($response)"
    }

    private fun describe(message: DescriptorProto, field: FieldDescriptorProto): String {
        val type = if (field.hasTypeName()) field.typeName.simpleName() else field.type.name.removePrefix("TYPE_").lowercase()
        val prefix = when {
            field.label == FieldDescriptorProto.Label.LABEL_REPEATED -> "repeated "
            field.proto3Optional -> "optional "
            field.hasOneofIndex() -> "oneof ${message.getOneofDecl(field.oneofIndex).name} "
            else -> ""
        }
        return "$prefix$type ${field.name}"
    }

    private fun String.simpleName() = removePrefix(".artlibrary.federation.v1.").removePrefix(".")

    /** Maps `Message`, `Message.field`, and `Service.Method` to their comments, with single spaces. */
    private fun comments(file: FileDescriptorProto): List<Pair<String, String>> =
        file.sourceCodeInfo.locationList.filter { it.hasLeadingComments() }.mapNotNull { location ->
            val path = location.pathList
            val name = when (path.first()) {
                FileDescriptorProto.MESSAGE_TYPE_FIELD_NUMBER -> file.getMessageType(path[1]).let { message ->
                    when {
                        path.size == 2 -> message.name
                        path[2] == DescriptorProto.FIELD_FIELD_NUMBER -> "${message.name}.${message.getField(path[3]).name}"
                        // A `oneof` or a reserved number.
                        else -> return@mapNotNull null
                    }
                }

                FileDescriptorProto.SERVICE_FIELD_NUMBER -> file.getService(path[1]).let { service ->
                    if (path.size == 2) service.name else "${service.name}.${service.getMethod(path[3]).name}"
                }

                else -> return@mapNotNull null
            }
            name to location.leadingComments.replace(Regex("\\s+"), " ")
        }

    private companion object {
        val FROZEN_LIMITS = mapOf(
            "InstanceService" to listOf("64 KiB (65,536 bytes)", "8 KiB (8,192 bytes)", "1 MiB (1,048,576 bytes)", "at most 1 hour"),
            "GetCapabilitiesResponse.features" to listOf("At most 100 names of at most 50 characters"),
            "GetCapabilitiesResponse.software_version" to listOf("At most 50 characters"),
            "FriendshipService" to listOf("`friendship_id` is 16 random bytes"),
            "RequestFriendshipRequest.friendship_id" to listOf("16 bytes"),
            "RequestFriendshipRequest.sender_user_name" to listOf("3 to 30 characters: `a` to `z`, digits, `_`, `-`"),
            "RequestFriendshipRequest.sender_display_name" to listOf("1 to 60 characters"),
            "RequestFriendshipRequest.invite_proof" to listOf("32 bytes"),
            "ConfirmFriendshipRequest.accepter_display_name" to listOf("1 to 60 characters"),
            "SharedLibraryService.ReadSharedLibrary" to listOf(
                "at most 64 messages", "at most 1 MiB (1,048,576 bytes)", "at most 500 items", "at most 2,500 reads", "10 MiB (10,485,760 bytes)", "14 MiB",
                "more than 200,000 items, 2,000 shelves, 100 statuses, or 1,000 reads",
            ),
            "SharedLibraryService.ReadSharedCover" to listOf("at most 1,024 messages"),
            "ReadSharedLibraryRequest.known_version" to listOf("16 bytes"),
            "ReadSharedLibraryRequest.features" to listOf("At most 100 names"),
            "ReadSharedLibraryRequest.page_token" to listOf("At most 256 bytes"),
            "SharedPageStart.version" to listOf("16 bytes"),
            "SharedPageStart.next_page_token" to listOf("1 to 256 bytes"),
            "SharedLibraryHeader.owner_display_name" to listOf("1 to 60 characters"),
            "SharedLibraryHeader.shelves" to listOf("At most 2,000"),
            "SharedLibraryHeader.custom_statuses" to listOf("At most 100"),
            "SharedLibraryHeader.item_count" to listOf("At most 200,000"),
            "SharedShelf.name" to listOf("1 to 60 characters"),
            "SharedCustomStatus.name" to listOf("1 to 30 characters"),
            "SharedItem.reads" to listOf("At most 1,000 for one item"),
            "SharedItem.copies" to listOf("At most 50"),
            "SharedItem.seasons" to listOf("At most 1,000", "256 KiB (262,144 bytes)"),
            "SharedItem.total_minutes" to listOf("0 to 6,000,000"),
            "SharedGameCopy.platform" to listOf("At most 40 characters"),
            "SharedOwnPlatform.name" to listOf("1 to 60 characters"),
            "SharedOwnPlatform.code" to listOf("2 or 3 letters or digits"),
            "SharedSeason.season" to listOf("0 to 9,999"),
            "SharedSeason.episodes" to listOf("0 to 10,000"),
            "SharedItem.poster_crop" to listOf("at least 3,333"),
            "SharedFrontCrop" to listOf("`middle_y` are 0 to 10,000", "3,333 to 10,000"),
            "SharedCoverCrop" to listOf("1/10,000", "`left` 0 to 10,000", "at most 10,000"),
            "SharedRead.season" to listOf("0 to 9,999"),
            "SharedRead.minutes" to listOf("0 to 6,000,000"),
            "SharedOpinion.rating_quarters" to listOf("4 to 40:"),
            "SharedOpinion.review" to listOf("At most 10,000 characters"),
            "SharedRead.rating_quarters" to listOf("4 to 40:"),
            "SharedRead.review" to listOf("At most 10,000 characters"),
            "SharedEdition.title" to listOf("1 to 500 characters"),
            "SharedEdition.subtitle" to listOf("At most 500 characters"),
            "SharedEdition.authors" to listOf("At most 50 names of at most 200 characters"),
            "SharedEdition.publisher" to listOf("At most 200 characters"),
            "SharedEdition.page_count" to listOf("1 to 100,000"),
            "SharedEdition.height_mm" to listOf("1 to 2,000"),
            "SharedWork.title" to listOf("1 to 500 characters"),
            "SharedWork.people" to listOf("At most 50 names of at most 200 characters"),
            "SharedWork.year" to listOf("1,000 to 9,999"),
            "SharedFilm.runtime_minutes" to listOf("1 to 60,000"),
            "SharedSeries.seasons" to listOf("At most 200"),
            "SharedSeriesSeason.number" to listOf("0 to 9,999"),
            "SharedSeriesSeason.name" to listOf("At most 100 characters"),
            "SharedSeriesSeason.episodes" to listOf("0 to 10,000"),
            "SharedSeriesSeason.year" to listOf("1,000 to 9,999"),
            "SharedEditionKey.key" to listOf("At most 40 characters"),
            "SharedCover.width" to listOf("1 to 2,000"),
            "SharedCover.dominant_colors" to listOf("1 to 5 colors"),
            "ReadSharedCoverResponse" to listOf("2,000 pixels"),
            "ReadSharedCoverResponse.chunk" to listOf("64 KiB (65,536 bytes)"),
            "SharedCoverHeader.total_bytes" to listOf("8 MiB (8,388,608 bytes)"),
        )
    }
}
