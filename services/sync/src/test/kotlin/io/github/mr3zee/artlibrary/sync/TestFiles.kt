package io.github.mr3zee.artlibrary.sync

fun testFile(name: String): ByteArray = checkNotNull(object {}.javaClass.getResourceAsStream("/$name")) { "No file $name" }.use { it.readBytes() }
