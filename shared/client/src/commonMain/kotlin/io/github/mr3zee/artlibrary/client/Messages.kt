package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.LibraryLimits

/** The texts of the view models for the user. The checks in `shared/domain` have their own texts. */
internal object Messages {
    const val SIGNED_OUT = "You are signed out. Sign in and try again."
    const val OTHER_READER = "Another reader is signed in now. Nothing was saved."
    const val CHANGED_ELSEWHERE = "Your library changed on another device. This is how it looks now."
    const val UNCONFIRMED = "The server didn't confirm the change. Look at the library before you try again."
    const val NO_CONNECTION = "The server doesn't answer. Check the connection."
    const val UNAVAILABLE = "The service isn't available now. Try again later."
    const val TOO_MANY_REQUESTS = "Too many requests. Try again later."

    const val NOT_SENT = "The server doesn't answer, so nothing was sent. Try again later."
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
    const val REMOVAL_LOST = "The session ended before the server got your last removal. What you removed is back."

    const val NO_BOOK_WITH_ISBN = "No book with this ISBN was found. You can write the card by hand."
    const val NO_BOOK_WITH_TEXT = "No book was found. You can write the card by hand."
    const val SOURCES_UNAVAILABLE = "The book catalogs don't answer now. Try again later."
    const val SOURCES_SKIPPED = "The book catalogs didn't answer for this ISBN. Try it again later."
    const val TOO_MANY_LOOKUPS = "The book catalogs need a pause. Try again later."
    const val NO_CARD = "This card isn't in the drawer any more. Search again."
    const val NO_BOOK_IN_HAND = "Take a book out of the drawer first."
    const val ON_CART = "This book is on the cart."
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
    const val ACCOUNT_UNCONFIRMED = "The server didn't confirm your account. Try to sign in before you register again."
    const val PASSWORD_UNCONFIRMED = "The server didn't confirm the new password. It can be valid already."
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
