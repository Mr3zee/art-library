package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.Attempt
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.clothPalette
import io.github.mr3zee.artlibrary.domain.validateCustomStatusName
import io.github.mr3zee.artlibrary.domain.valueOrNull

/**
 * The statuses that a ribbon can have.
 *
 * @property options the built-in statuses, then the statuses of the user
 * @property limitReason the reason why the user can't create another status, or `null`
 * @property draft the status that the user creates or changes, or `null`
 */
data class StatusPicker(
    val options: List<StatusOption> = emptyList(),
    val limitReason: Message? = null,
    val draft: StatusDraft? = null,
)

/**
 * @property name `null` for a status of the user, which has [ownName]
 * @property color `null` for a built-in status: the design has its color
 * @property bookCount the number of books with this status. When it is more than 0, a removal needs a replacement.
 */
data class StatusOption(
    val status: StatusRef,
    val name: Message?,
    val ownName: String?,
    val color: RgbColor?,
    val isSelected: Boolean,
    val bookCount: Int,
)

/**
 * @property statusId `null` for a new status
 * @property color `#rrggbb`
 * @property nameProblem `null` until the user tries to save, except for a name that is too long
 */
data class StatusDraft(
    val statusId: String?,
    val name: String,
    val color: String,
    val nameProblem: Message? = null,
    val colorProblem: Message? = null,
    val isSaving: Boolean = false,
)

/**
 * @property itemId the book that gets a new status
 * @property attempt the last try to create the status when its result is unknown
 */
internal data class StatusInput(
    val itemId: String,
    val statusId: String?,
    val name: String,
    val color: String,
    val showsProblems: Boolean = false,
    val isSaving: Boolean = false,
    val attempt: Attempt<CustomStatusRequest>? = null,
) {
    fun toRequest(): CustomStatusRequest? {
        val name = validateCustomStatusName(name).valueOrNull() ?: return null
        val color = RgbColor.parse(color).valueOrNull() ?: return null
        return CustomStatusRequest(name, color.toString())
    }

    fun toDraft(): StatusDraft {
        val isTooLong = name.trim().length > LibraryLimits.CUSTOM_STATUS_NAME_MAX_LENGTH
        return StatusDraft(
            statusId = statusId,
            name = name,
            color = color,
            nameProblem = (validateCustomStatusName(name) as? Validation.Invalid)?.toMessage()
                ?.takeIf { showsProblems || isTooLong },
            colorProblem = (RgbColor.parse(color) as? Validation.Invalid)?.toMessage()?.takeIf { showsProblems },
            isSaving = isSaving,
        )
    }
}

internal fun CustomStatus.matches(request: CustomStatusRequest) = name == request.name && color == request.color

internal fun Library.statusPicker(item: LibraryItem?, input: StatusInput?): StatusPicker {
    val counts = items.groupingBy { it.status }.eachCount()
    fun option(status: StatusRef, name: Message?, ownName: String?, color: RgbColor?) =
        StatusOption(status, name, ownName, color, isSelected = item?.status == status, bookCount = counts[status] ?: 0)
    return StatusPicker(
        options = builtInStatusesOf(ItemKind.BOOK).map { option(StatusRef.BuiltIn(it), bookStatusName(it), ownName = null, color = null) } +
            customStatuses.map { option(StatusRef.Custom(it.id), name = null, it.name, RgbColor.parse(it.color).valueOrNull()) },
        limitReason = if (hasStatusLimit()) ClientMessages.bookStatusLimit(LibraryLimits.MAX_CUSTOM_STATUSES) else null,
        draft = input?.toDraft(),
    )
}

/** For a book. The other kinds have their own words, see the table of the statuses in `docs/media-model.md`. */
internal fun bookStatusName(status: BuiltInStatus): Message = when (status) {
    BuiltInStatus.NOT_STARTED -> ClientMessages.bookStatusNotStarted()
    BuiltInStatus.IN_PROGRESS -> ClientMessages.bookStatusInProgress()
    BuiltInStatus.FINISHED -> ClientMessages.bookStatusFinished()
    BuiltInStatus.POSTPONED -> ClientMessages.itemStatusPostponed()
    BuiltInStatus.DROPPED -> ClientMessages.itemStatusDropped()
    BuiltInStatus.WAITING, BuiltInStatus.ENDLESS -> error("No book has the status $status.")
}

internal fun Library.hasStatusLimit() = customStatuses.size >= LibraryLimits.MAX_CUSTOM_STATUSES

/** Returns a color that no other status has, as long as there is one. */
internal fun Library.freeStatusColor(): String {
    val used = customStatuses.map { it.color }
    val colors = clothPalette.map { it.toString() }
    return colors.firstOrNull { it !in used } ?: colors.first()
}
