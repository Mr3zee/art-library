package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.PingRequest
import io.github.mr3zee.artlibrary.library.v1.PingResponse
import io.github.mr3zee.artlibrary.library.v1.invoke

internal class LibraryServiceImpl : LibraryService {
    override suspend fun ping(message: PingRequest): PingResponse = PingResponse {}
}
