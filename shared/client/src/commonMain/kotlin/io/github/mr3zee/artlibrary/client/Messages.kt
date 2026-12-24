package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.LibraryLimits

/** The texts of the view models for the user. The checks in `shared/domain` have their own texts. */
internal object Messages {
    /** The causes of a failed load. The room adds what the reader can do. */
    const val NO_ANSWER = "The library doesn't answer."
    const val NEEDS_PAUSE = "The library needs a pause."
    const val IN_TROUBLE = "The library has a problem."

    const val SIGNED_OUT = "You are signed out. Sign in and try again."
    const val OTHER_READER = "Another reader is signed in now. Nothing was saved."
    const val CHANGED_ELSEWHERE = "Your library changed on another device. This is how it looks now."
    const val UNCONFIRMED = "The library didn't confirm the change. Look at it before you try again."
    const val NO_CONNECTION = "$NO_ANSWER Check the connection."
    const val UNAVAILABLE = "$NO_ANSWER Try again later."
    const val TOO_MANY_REQUESTS = "$NEEDS_PAUSE Try again later."

    const val NOT_SENT = "The library doesn't answer, so nothing was sent. Try again later."
    const val NO_OPEN_BOOK = "Take a book from the room first."
    const val NO_OPEN_LINE = "Start a line on the card first."
    const val NO_OPEN_NOTES = "Open the private note first."
    const val NO_OPEN_STATUS = "Start a status first."
    const val NO_OPEN_LABEL = "Choose a label first."
    const val STILL_SAVING = "The app is still saving. Wait a moment."
    const val PUT_ON_SHELF_FIRST = "Put the book on a shelf first."
    const val READ_REMOVED_ELSEWHERE = "Another device removed this line. Your text is still here. Write it down to keep it."
    const val STATUS_LIMIT = "You have ${LibraryLimits.MAX_CUSTOM_STATUSES} statuses of your own. Delete one first."

    const val LAST_SHELF = "The bookcase needs at least one shelf."
    const val CHOOSE_SHELF_FOR_BOOKS = "Choose another shelf for the books first."

    const val REMOVED_READ = "The line is erased."
    const val REMOVED_NOTES = "The private note is erased."
    const val REPLACED_READ = "The new line replaced the old one."
    const val REPLACED_NOTES = "The new private note replaced the old one."
    const val REMOVED_BOOK = "The book is removed."
    const val REMOVED_SHELF = "The shelf is removed."
    const val REMOVED_STATUS = "The status is removed."
    const val REMOVAL_LOST = "Your card ran out before your last removal was written down. What you removed is back."

    const val NO_BOOK_WITH_ISBN = "No book with this ISBN was found. You can write the card by hand."
    const val NO_BOOK_WITH_TEXT = "No book was found. You can write the card by hand."
    const val SOURCES_UNAVAILABLE = "The book catalogs don't answer now. Try again later."
    const val SOURCES_SKIPPED = "The book catalogs didn't answer for this ISBN. Try it again later."
    const val TOO_MANY_LOOKUPS = "The book catalogs need a pause. Try again later."
    const val NO_CARD = "This card isn't in the drawer any more. Search again."
    const val NO_BOOK_IN_HAND = "Take a book out of the drawer first."
    const val ON_CART = "This book is on the cart."
    const val IN_CRATE = "This book is in the crate."
    const val CRATE_FULL = "The crate is full. Empty it, or take a book out."
    const val CRATE_NO_SPACE = "The crate has no space for this book. Empty it, or take a book out."
    const val CRATE_CHANGED = "The books in the crate changed on another device. Look at them before you try again."
    const val CRATED_SHELF_IS_GONE = "Its shelf is gone. Carry it to a shelf."
    const val SHELF_IS_GONE = "This shelf isn't there any more. Choose another place."
    const val TWICE_ON_LIST = "This ISBN is on the list twice."
    const val FINISH_CARD_FIRST = "This card isn't finished. Write it down first, or tear it up."
    const val ONLY_ISBN_IN_LIST = "A list can have only ISBNs."

    const val NO_MANUAL_CARD = "Start a card by hand first."
    const val NOT_A_NUMBER = "Write a whole number."
    const val COVER_EMPTY = "The picture file is empty."
    const val COVER_TOO_LARGE = "The picture is larger than 2 MiB. Choose a smaller one."
    const val COVER_NOT_AN_IMAGE = "The file isn't a picture that works here. Choose a JPEG, PNG, or WebP picture."
    const val COVER_BUSY = "Too many pictures are in work now. Try again later."
    const val COVER_LOST = "The picture is lost. Add it again."

    const val WRONG_ADDRESS = "This address isn't possible. Look at it again."
    const val OWN_ADDRESS = "This is your own address."
    const val NO_ADDRESS_BOOK = "The address book doesn't open at the moment. Your own library works."
    const val ALREADY_FRIENDS = "You are friends already."
    const val ADDRESS_BLOCKED = "You block this address. Remove the block first."
    const val NO_CONTACT = "This library has no contact with the other library."
    const val LOCK_CHANGED = "The lock changed again. Compare the new key before you continue."
    const val REQUEST_LIMIT = "You can send ${FriendLimits.MAX_REQUESTS_PER_DAY} requests in one day. Try again tomorrow."
    const val FRIEND_LIMIT = "The address book is full. It has space for ${FriendLimits.MAX_FRIENDS} friends and requests."
    const val INVITE_LIMIT = "You have ${FriendLimits.MAX_OPEN_INVITES} open invite links. Revoke one first."
    const val FRIENDS_UNCONFIRMED = "The library didn't confirm the change. Look at the address book before you try again."

    const val VISIT_OFFLINE = "Nobody answers. The library is offline at the moment."
    const val VISIT_TOO_LARGE = "This library is too large for a visit."
    const val VISIT_CHANGING = "This library is changing at the moment. Try again in a few minutes."
    const val VISIT_LOCK_CHECK = "The lock of this library is being checked. Try again later."
    const val VISIT_PAUSED = "This library isn't open at the moment."
    const val VISIT_NOT_FRIENDS = "This library doesn't know you any more."
    const val VISIT_INCOMPATIBLE = "The two libraries have versions that don't fit. One of them needs an update."
    const val VISIT_UNAVAILABLE = "Your own library can't reach other libraries at the moment."

    const val COPY_ADDED = "For my wishlist"
    const val COPY_WITHOUT_COVER = "Copied without its cover"
    const val COPY_ALREADY_THERE = "You have this book"
    const val COPY_IN_CRATE = "You have this book. It is in the crate."
    const val COPY_LATER = "Try again later"
    const val COPY_AGAIN = "Try again"

    const val NO_FORM = "Turn the card to a form first."
    const val FORM_NOT_POSSIBLE = "Sign in or out first to use this form."
    const val ONLY_ADMINISTRATOR = "Only the administrator can invite readers."
    const val WRITE_USER_NAME = "Write your user name."
    const val WRITE_PASSWORD = "Write your password."
    const val WRITE_INVITE = "Write your invite code."
    const val WRONG_CREDENTIALS = "The user name or the password is wrong."
    const val WRONG_PASSWORD = "The current password is wrong."
    const val NAME_TAKEN = "Another reader has this user name."
    const val WRONG_INVITE = "The invite code isn't valid. Ask for a new one."
    const val REGISTRATION_CLOSED = "This library doesn't accept new readers."
    /** The server doesn't send the time. A user name has the longest limit for a sign-in, and a source for a registration. */
    const val TOO_MANY_ATTEMPTS = "Too many attempts. Wait 15 minutes, then try again."
    const val TOO_MANY_REGISTRATIONS = "Too many attempts. Wait an hour, then try again."
    const val ACCOUNT_UNCONFIRMED = "The library didn't confirm your account. Try to sign in before you register again."
    const val PASSWORD_UNCONFIRMED = "The library didn't confirm the new password. It can be valid already."
    const val PASSWORD_CHANGED = "Your password is changed."
    const val NAME_CHANGED = "Your name is changed."

    fun onShelf(name: String) = "This book is on the shelf $name."

    fun nameOf(status: BuiltInStatus): String = when (status) {
        BuiltInStatus.UNREAD -> "Unread"
        BuiltInStatus.READING -> "Reading"
        BuiltInStatus.READ -> "Read"
        BuiltInStatus.POSTPONED -> "Postponed"
        BuiltInStatus.DROPPED -> "Dropped"
    }
}
