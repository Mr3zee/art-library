@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.books

import io.github.mr3zee.artlibrary.client.books.Lookup
import io.github.mr3zee.artlibrary.client.books.LookupState
import io.github.mr3zee.artlibrary.client.books.LookupViewModel
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.gateway
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.domain.IsbnParseResult

@JsExport
@JsName("createLookupViewModel")
fun createJsLookupViewModel(): JsLookupViewModel = JsLookupViewModel(LookupViewModel(gateway.books))

@JsExport
@JsName("LookupViewModel")
class JsLookupViewModel internal constructor(private val model: LookupViewModel) :
    JsViewModel<LookupView>(model.toViewSource(::LookupView)) {
    fun changeText(text: String) {
        model.changeText(text)
    }

    fun submit() {
        model.submit()
    }
}

/**
 * @property isbn13 the normalized ISBN-13, or `null` when the text isn't a valid ISBN
 * @property isbnError the reason why the text isn't a valid ISBN, or `null`
 * @property book the result of the lookup, or `null`
 * @property failure the reason why the lookup failed, or `null`
 */
@JsExport
class LookupView internal constructor(state: LookupState) {
    val text: String = state.text
    val isbn13: String? = (state.isbn as? IsbnParseResult.Valid)?.isbn?.value
    val isbnError: String? = (state.isbn as? IsbnParseResult.Invalid)?.error?.message
    val canSubmit: Boolean = state.canSubmit
    val isLoading: Boolean = state.lookup == Lookup.Loading
    val book: BookView? = (state.lookup as? Lookup.Found)?.edition?.let {
        BookView(it.title, it.authors.toTypedArray(), it.isbn13)
    }
    val failure: String? = (state.lookup as? Lookup.Failed)?.message
}

@JsExport
class BookView internal constructor(val title: String, val authors: Array<String>, val isbn13: String?)
