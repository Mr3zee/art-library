package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.client.friends.VisitRefusal
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.IsbnError
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.RecordLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.ValueName

/**
 * The message for a refusal of the server. It comes from the code, the reason, and the values, and never from [ApiError.message]. An unknown
 * reason has the message of its code, and an unknown code has a general one.
 */
internal fun ApiError?.toMessage(): Message {
    if (this == null) return ClientMessages.problemInTrouble()
    return reason?.let { messageOf(it) } ?: messageOfCode()
}

/** Returns `null` when the code says enough, for example for the reasons that only the desk of the administrator shows. */
private fun ApiError.messageOf(reason: ApiErrorReason): Message? = when (reason) {
    ApiErrorReason.TOO_SHORT -> wrongValue(ValidationError.TOO_SHORT)
    ApiErrorReason.TOO_LONG -> wrongValue(ValidationError.TOO_LONG)
    ApiErrorReason.WRONG_CHARACTER -> wrongValue(ValidationError.WRONG_CHARACTER)
    ApiErrorReason.WRONG_FORMAT -> wrongValue(ValidationError.WRONG_FORMAT)
    ApiErrorReason.OUT_OF_RANGE -> wrongValue(ValidationError.OUT_OF_RANGE)
    ApiErrorReason.DUPLICATE -> wrongValue(ValidationError.DUPLICATE)
    ApiErrorReason.OTHER_INSTANCE -> wrongValue(ValidationError.OTHER_INSTANCE)

    ApiErrorReason.ITEM_IN_CRATE ->
        if (code == ApiErrorCode.ALREADY_IN_LIBRARY) ClientMessages.refusalInLibraryCrate() else ClientMessages.refusalInCrate()

    ApiErrorReason.WRONG_KIND -> ClientMessages.refusalWrongKind()
    ApiErrorReason.ITEM_HAS_LINES -> ClientMessages.refusalHasLines()
    ApiErrorReason.ITEM_HAS_EPISODES -> ClientMessages.refusalHasEpisodes()
    ApiErrorReason.ITEM_HAS_PLAY_TIME -> ClientMessages.refusalHasPlayTime()
    ApiErrorReason.LAST_SHELF -> ClientMessages.shelfLast()
    ApiErrorReason.SHELF_HAS_ITEMS -> ClientMessages.shelfChooseOther()
    ApiErrorReason.STATUS_NOT_IN_WING -> ClientMessages.refusalStatusNotInRoom()
    ApiErrorReason.WISHLIST_CHANGED -> ClientMessages.refusalWishlistChanged()
    ApiErrorReason.WRONG_TRAY -> ClientMessages.refusalWrongTray()

    ApiErrorReason.OTHER_CREATOR -> ClientMessages.refusalOtherCreator()
    ApiErrorReason.RECORDS_OF_THE_DAY -> ClientMessages.catalogTooManyCards(max(RecordLimits.MAX_NEW_RECORDS_PER_DAY))
    ApiErrorReason.COVERS_OF_THE_DAY -> ClientMessages.catalogTooManyCovers(max(BookLimits.MAX_NEW_COVERS_PER_DAY))
    ApiErrorReason.COVERS_TOO_FAST -> ClientMessages.catalogCoverPause()
    ApiErrorReason.COVERS_IN_WORK -> ClientMessages.catalogCoverBusy()
    ApiErrorReason.COVER_EMPTY -> ClientMessages.catalogCoverEmpty()
    ApiErrorReason.COVER_INCOMPLETE -> ClientMessages.catalogCoverFailed()
    ApiErrorReason.COVER_WRONG_TYPE -> ClientMessages.catalogCoverNotAnImage()
    ApiErrorReason.COVER_NOT_READABLE -> ClientMessages.catalogCoverNotReadable()
    // `toPictureProblem` knows the size of the picture and has a better message.
    ApiErrorReason.COVER_TOO_LARGE -> ClientMessages.refusalTooLarge()
    ApiErrorReason.COVER_TOO_NARROW -> ClientMessages.catalogCoverTooNarrow(max(BookLimits.COVER_MAX_SIDE_RATIO))
    ApiErrorReason.COVER_ANIMATED -> ClientMessages.catalogCoverAnimated()
    ApiErrorReason.COVER_TOO_MANY_PIXELS -> ClientMessages.catalogCoverTooManyPixels(max(BookLimits.COVER_MAX_PIXELS / 1_000_000))
    ApiErrorReason.COVER_TOO_MANY_SCANS -> ClientMessages.catalogCoverTooManyScans()

    ApiErrorReason.OWN_ADDRESS -> ClientMessages.friendsOwnAddress()
    ApiErrorReason.OWN_DOMAIN -> ClientMessages.friendsOwnDomain()
    ApiErrorReason.LETTER_IS_NO_REQUEST -> ClientMessages.friendsNoRequest()
    ApiErrorReason.REQUESTS_OF_THE_DAY -> ClientMessages.friendsRequestLimit(max(FriendLimits.MAX_REQUESTS_PER_DAY))
    ApiErrorReason.FRIENDS_FULL -> ClientMessages.friendsFriendLimit(max(FriendLimits.MAX_FRIENDS))
    ApiErrorReason.INVITES_FULL -> ClientMessages.friendsInviteLimit(max(FriendLimits.MAX_OPEN_INVITES))
    ApiErrorReason.BLOCKS_FULL -> ClientMessages.friendsBlockLimit(max(FriendLimits.MAX_BLOCKS))

    // `AdministrationProblem` gives these reasons to the papers of the administration, which have their own texts.
    ApiErrorReason.NO_DOMAIN, ApiErrorReason.MODE_OFF, ApiErrorReason.KEY_CHANGED, ApiErrorReason.DOCUMENT_NOT_LOADED,
    ApiErrorReason.DOCUMENT_HAS_OTHER_KEY, ApiErrorReason.KEY_FILE_WRONG, ApiErrorReason.NO_ROTATION, ApiErrorReason.RULES_FULL,
    ApiErrorReason.SELF_TEST_RUNS, ApiErrorReason.OWN_ACCOUNT, ApiErrorReason.ACCOUNT_IS_OFF, ApiErrorReason.ACCOUNT_IS_ACTIVE,
    -> null
}

private fun ApiError.messageOfCode(): Message = when (code) {
    ApiErrorCode.UNKNOWN, ApiErrorCode.METHOD_NOT_ALLOWED, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE -> ClientMessages.problemInTrouble()
    ApiErrorCode.BAD_REQUEST -> ClientMessages.refusalNotValid()
    ApiErrorCode.UNAUTHENTICATED -> ClientMessages.problemSignedOut()
    ApiErrorCode.FORBIDDEN -> ClientMessages.refusalNoAccess()
    ApiErrorCode.NOT_FOUND -> ClientMessages.refusalNotFound()
    ApiErrorCode.CONFLICT -> ClientMessages.refusalConflict()
    ApiErrorCode.PAYLOAD_TOO_LARGE -> ClientMessages.refusalTooLarge()
    ApiErrorCode.TOO_MANY_REQUESTS -> ClientMessages.problemPause()
    ApiErrorCode.INTERNAL, ApiErrorCode.SERVICE_UNAVAILABLE -> ClientMessages.problemUnavailable()

    ApiErrorCode.INVALID_CREDENTIALS -> ClientMessages.cardWrongCredentials()
    ApiErrorCode.WRONG_PASSWORD -> ClientMessages.cardWrongPassword()
    ApiErrorCode.USER_NAME_TAKEN -> ClientMessages.cardNameTaken()
    ApiErrorCode.REGISTRATION_CLOSED -> ClientMessages.cardRegistrationClosed()
    ApiErrorCode.INVALID_INVITE -> ClientMessages.cardWrongInvite()
    ApiErrorCode.INVALID_PASSWORD_LINK -> ClientMessages.valuePasswordLinkUsed()

    ApiErrorCode.INVALID_ISBN -> ClientMessages.valueIsbnWrong()
    ApiErrorCode.EDITION_NOT_FOUND -> ClientMessages.refusalNoEdition()
    ApiErrorCode.INVALID_COVER -> ClientMessages.catalogCoverNotReadable()
    ApiErrorCode.COVER_NOT_FOUND -> ClientMessages.catalogCoverLost()
    ApiErrorCode.PLATFORM_CODE_USED -> ClientMessages.catalogPlatformCodeUsed()
    ApiErrorCode.SOURCE_NOT_CONFIGURED -> ClientMessages.refusalNoSource()
    ApiErrorCode.EXPORT_TOO_LARGE -> ClientMessages.exportTooLarge()

    ApiErrorCode.WINGS_CHANGED -> ClientMessages.refusalWingsChanged()
    ApiErrorCode.ALREADY_IN_LIBRARY -> ClientMessages.refusalInLibrary()
    ApiErrorCode.ITEM_HAS_READS -> ClientMessages.refusalHasLines()
    ApiErrorCode.ITEM_NOT_IN_LIBRARY -> ClientMessages.refusalOnCart()
    ApiErrorCode.ITEM_NOT_NEW -> ClientMessages.refusalNotNew()
    ApiErrorCode.ITEM_CHANGED -> ClientMessages.itemChanged()
    ApiErrorCode.SHELF_CHANGED -> ClientMessages.refusalShelfOrder()
    ApiErrorCode.SHELF_NOT_DELETABLE -> ClientMessages.refusalShelfStays()
    ApiErrorCode.CUSTOM_STATUS_LIMIT -> ClientMessages.bookStatusLimit(max(LibraryLimits.MAX_CUSTOM_STATUSES))
    ApiErrorCode.CRATE_CHANGED -> ClientMessages.crateChanged()
    ApiErrorCode.CRATE_FULL -> ClientMessages.refusalCrateFull(max(LibraryLimits.MAX_CRATE_ITEMS))
    ApiErrorCode.OLD_SHELVES_CHANGED -> ClientMessages.refusalRingChanged()
    ApiErrorCode.OLD_SHELF_LIMIT -> ClientMessages.refusalRingFull(max(LibraryLimits.MAX_OLD_SHELVES))
    ApiErrorCode.CUT_STATUSES_CHANGED -> ClientMessages.refusalRibbonsChanged()
    ApiErrorCode.CUT_STATUS_LIMIT -> ClientMessages.refusalRibbonsFull(max(LibraryLimits.MAX_CUT_STATUSES))
    ApiErrorCode.DELIVERY_CHANGED -> ClientMessages.refusalDeliveryChanged()
    ApiErrorCode.DELIVERY_SEARCHING -> ClientMessages.refusalDeliverySearching()
    ApiErrorCode.DELIVERY_FULL -> ClientMessages.refusalDeliveryFull(max(LibraryLimits.MAX_DELIVERY_LINES))
    ApiErrorCode.CROSSED_OUT_LIMIT -> ClientMessages.refusalCardFull(max(LibraryLimits.MAX_CROSSED_OUT_LINES))

    ApiErrorCode.INVALID_ADDRESS -> ClientMessages.friendsWrongAddress()
    ApiErrorCode.ALREADY_FRIENDS -> ClientMessages.friendsAlready()
    ApiErrorCode.ADDRESS_BLOCKED -> ClientMessages.friendsBlocked()
    ApiErrorCode.FEDERATION_NOT_ALLOWED -> ClientMessages.friendsNoContact()
    ApiErrorCode.LOCK_CHANGED -> ClientMessages.friendsLockChanged()
    ApiErrorCode.INVITE_USED -> ClientMessages.friendsInviteUsed()

    ApiErrorCode.NOT_FRIENDS -> VisitRefusal.NOT_FRIENDS.message
    ApiErrorCode.FRIEND_PAUSED -> VisitRefusal.PAUSED.message
    ApiErrorCode.FRIEND_OFFLINE -> VisitRefusal.OFFLINE.message
    ApiErrorCode.FRIEND_INCOMPATIBLE -> VisitRefusal.INCOMPATIBLE.message
    ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE -> VisitRefusal.TOO_LARGE.message
    ApiErrorCode.FRIEND_LIBRARY_CHANGED -> VisitRefusal.CHANGING.message
    ApiErrorCode.FRIEND_LOCK_CHECK -> VisitRefusal.LOCK_CHECK.message
}

/** An instance can have another limit than this app knows. */
private fun ApiError.max(default: Int): Int = values?.max ?: default

private fun ApiError.wrongValue(error: ValidationError): Message? = values?.value?.let { messageOf(it, error, values?.min, values?.max) }

/** The message for a value that the user wrote. */
internal fun Validation.Invalid.toMessage(): Message = messageOf(value, error, min, max) ?: ClientMessages.refusalNotValid()

/** Returns `null` for a value that no user writes, and for an error that the value can't have. */
private fun messageOf(value: ValueName, error: ValidationError, min: Int?, max: Int?): Message? {
    val low = min ?: 0
    val high = max ?: 0
    return when (value) {
        ValueName.TITLE -> line(error, ClientMessages.valueTitleEmpty(), ClientMessages.valueTitleTooLong(high), ClientMessages.valueTitleWrongCharacter())
        ValueName.SUBTITLE -> line(error, null, ClientMessages.valueSubtitleTooLong(high), ClientMessages.valueSubtitleWrongCharacter())
        ValueName.AUTHOR -> line(error, null, ClientMessages.valueAuthorTooLong(high), ClientMessages.valueAuthorWrongCharacter())
        ValueName.PUBLISHER -> line(error, null, ClientMessages.valuePublisherTooLong(high), ClientMessages.valuePublisherWrongCharacter())
        ValueName.SEARCH_TEXT -> line(error, null, ClientMessages.valueSearchTooLong(high), ClientMessages.valueSearchWrongCharacter())
        ValueName.REVIEW -> line(error, null, ClientMessages.valueReviewTooLong(high), ClientMessages.valueReviewWrongCharacter())
        ValueName.PRIVATE_NOTES -> line(error, null, ClientMessages.valuePrivateNoteTooLong(high), ClientMessages.valuePrivateNoteWrongCharacter())
        ValueName.SHELF_NAME ->
            line(error, ClientMessages.valueShelfNameEmpty(), ClientMessages.valueShelfNameTooLong(high), ClientMessages.valueShelfNameWrongCharacter())

        ValueName.STATUS_NAME ->
            line(error, ClientMessages.valueStatusNameEmpty(), ClientMessages.valueStatusNameTooLong(high), ClientMessages.valueStatusNameWrongCharacter())

        ValueName.DISPLAY_NAME ->
            line(error, ClientMessages.cardDisplayNameEmpty(), ClientMessages.cardDisplayNameTooLong(high), ClientMessages.cardDisplayNameWrongCharacter())

        ValueName.USER_NAME ->
            line(error, ClientMessages.cardUserNameTooShort(low), ClientMessages.cardUserNameTooLong(high), ClientMessages.friendsWrongUserName())

        ValueName.PASSWORD -> line(error, ClientMessages.cardPasswordTooShort(low), ClientMessages.cardPasswordTooLong(high), null)
        ValueName.AUTHORS -> ClientMessages.valueAuthorTooMany(high)
        ValueName.PAGE_COUNT -> number(error, ClientMessages.valuePageCountRange(low, high))
        ValueName.HEIGHT -> number(error, ClientMessages.valueHeightRange(low, high))
        ValueName.WIDTH -> number(error, ClientMessages.valueWidthRange(low, high))
        ValueName.CROP_SIZE -> ClientMessages.valueCropTooSmall()
        ValueName.THICKNESS -> number(error, ClientMessages.valueThicknessRange(low, high))
        ValueName.LANGUAGE -> ClientMessages.valueLanguageWrong()
        ValueName.ISBN -> ClientMessages.valueIsbnWrong()
        ValueName.RATING -> ClientMessages.itemRatingRange()
        ValueName.COLOR -> ClientMessages.itemStatusColor()
        ValueName.DATE -> when (error) {
            ValidationError.TOO_SHORT -> ClientMessages.valueDateEmpty()
            ValidationError.OUT_OF_RANGE -> ClientMessages.valueDateNotReal()
            else -> ClientMessages.valueDateWrong()
        }

        ValueName.DOMAIN -> if (error == ValidationError.TOO_LONG) ClientMessages.friendsDomainTooLong(high) else ClientMessages.friendsWrongDomain()
        ValueName.INVITE_LINK ->
            if (error == ValidationError.OTHER_INSTANCE) ClientMessages.friendsInviteElsewhere() else ClientMessages.friendsInviteIncomplete()

        ValueName.PASSWORD_LINK -> ClientMessages.valuePasswordLinkWrong()

        // The cards of films, series, and games check these values with their own messages. The user writes none of the others.
        ValueName.LETTER_ID, ValueName.LETTER_COUNT,
        ValueName.RESULT_COUNT, ValueName.ISBN_COUNT, ValueName.BATCH_KEY, ValueName.SOURCE_KEY, ValueName.ORIGINAL_TITLE,
        ValueName.DIRECTORS, ValueName.CREATORS, ValueName.DEVELOPERS, ValueName.PUBLISHERS, ValueName.YEAR, ValueName.RUNTIME,
        ValueName.SEASONS, ValueName.SEASON_NUMBER, ValueName.SEASON_NAME, ValueName.EPISODES, ValueName.EDITIONS, ValueName.PARTS,
        ValueName.PART_NAME, ValueName.PLATFORM_NAME, ValueName.PLATFORM_CODE, ValueName.POSITION, ValueName.PLAY_TIME, ValueName.COPIES,
        ValueName.STORE, ValueName.CROP,
        -> null
    }
}

private fun line(error: ValidationError, tooShort: Message?, tooLong: Message, wrongCharacter: Message?): Message? = when (error) {
    ValidationError.TOO_SHORT -> tooShort
    ValidationError.TOO_LONG -> tooLong
    ValidationError.WRONG_CHARACTER -> wrongCharacter
    ValidationError.WRONG_FORMAT, ValidationError.OUT_OF_RANGE, ValidationError.DUPLICATE, ValidationError.OTHER_INSTANCE -> null
}

private fun number(error: ValidationError, range: Message): Message =
    if (error == ValidationError.OUT_OF_RANGE) range else ClientMessages.catalogNotANumber()

internal fun IsbnError.toMessage(): Message = when (this) {
    IsbnError.EMPTY -> ClientMessages.valueIsbnEmpty()
    IsbnError.WRONG_LENGTH -> ClientMessages.valueIsbnWrongLength()
    IsbnError.WRONG_CHARACTER -> ClientMessages.valueIsbnWrongCharacter()
    IsbnError.WRONG_PREFIX -> ClientMessages.valueIsbnWrongPrefix()
    IsbnError.WRONG_CHECK_DIGIT -> ClientMessages.valueIsbnWrongCheckDigit()
}
