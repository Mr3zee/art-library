package io.github.mr3zee.artlibrary.catalog.core

import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext

/** Marks the requests of a coroutine that no user waits for. They let all other requests go first. */
internal class BackgroundWork : AbstractCoroutineContextElement(BackgroundWork) {
    companion object Key : CoroutineContext.Key<BackgroundWork>
}
