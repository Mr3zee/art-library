package io.github.mr3zee.artlibrary.common

/** Closes every resource in reverse order. Throws the first failure after all resources are closed. */
fun closeAll(resources: List<AutoCloseable>) {
    var failure: Throwable? = null
    for (resource in resources.asReversed()) {
        try {
            resource.close()
        } catch (e: Throwable) {
            failure?.addSuppressed(e) ?: run { failure = e }
        }
    }
    failure?.let { throw it }
}
