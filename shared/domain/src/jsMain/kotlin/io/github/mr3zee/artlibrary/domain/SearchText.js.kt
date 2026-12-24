package io.github.mr3zee.artlibrary.domain

internal actual fun decomposed(text: String): String = text.asDynamic().normalize("NFKD").unsafeCast<String>()
