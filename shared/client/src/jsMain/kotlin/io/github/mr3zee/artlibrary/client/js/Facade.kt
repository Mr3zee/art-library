@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import kotlinx.coroutines.DelicateCoroutinesApi
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.promise
import kotlin.js.Promise

/**
 * The result of [validateIsbn].
 *
 * @property isbn13 the normalized ISBN-13, or `null` when the text isn't a valid ISBN
 * @property error the reason in plain English, or `null` when the text is a valid ISBN
 */
@JsExport
class IsbnValidation internal constructor(val isbn13: String?, val error: String?)

@JsExport
class Book internal constructor(val title: String, val authors: Array<String>, val isbn13: String)

@JsExport
fun validateIsbn(text: String): IsbnValidation = when (val result = Isbn13.parse(text)) {
    is IsbnParseResult.Valid -> IsbnValidation(isbn13 = result.isbn.value, error = null)
    is IsbnParseResult.Invalid -> IsbnValidation(isbn13 = null, error = result.error.message)
}

private val gateway by lazy { GatewayClient(baseUrl = js("globalThis.location.origin") as String) }

/** Calls the gateway on the origin of the page. The promise rejects with an `Error` when the lookup fails. */
@JsExport
@OptIn(DelicateCoroutinesApi::class)
fun lookupBook(isbn: String): Promise<Book> = GlobalScope.promise {
    val edition = gateway.lookupBook(isbn)
    Book(edition.title, edition.authors.toTypedArray(), edition.isbn13)
}
