package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

// TODO(WP2): replace the stub with the edition cache and the lookup providers.
internal class StubCatalogService : CatalogService {
    private val knownEdition = Edition {
        title = "Fantastic Mr. Fox"
        authors = listOf("Roald Dahl")
        isbn13 = "9780140328721"
    }

    override suspend fun lookupByIsbn(message: LookupByIsbnRequest): LookupByIsbnResponse {
        val isbn = when (val result = Isbn13.parse(message.isbn)) {
            is IsbnParseResult.Valid -> result.isbn
            is IsbnParseResult.Invalid ->
                throw GrpcStatusCode.INVALID_ARGUMENT.asException(result.error.message)
        }
        if (isbn.value != knownEdition.isbn13) {
            throw GrpcStatusCode.NOT_FOUND.asException("No edition has the ISBN $isbn.")
        }
        return LookupByIsbnResponse { edition = knownEdition }
    }
}
