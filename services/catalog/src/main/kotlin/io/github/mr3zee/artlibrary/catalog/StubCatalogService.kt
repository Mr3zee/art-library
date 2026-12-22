package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnResponse
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

// TODO(WP2): replace the stub with the edition cache, the lookup providers, and the cover storage.
internal class StubCatalogService : CatalogService {
    private val knownEdition = Edition {
        id = "3f0c7c1e-5f0b-4a51-9d0e-0d7f6c0b9a01"
        workId = "3f0c7c1e-5f0b-4a51-9d0e-0d7f6c0b9a02"
        title = "Fantastic Mr. Fox"
        authors = listOf("Roald Dahl")
        isbn13 = "9780140328721"
        source = EditionSource.OPEN_LIBRARY
        sourceKey = "OL7353617M"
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

    override suspend fun searchEditions(message: SearchEditionsRequest): SearchEditionsResponse = unimplemented()

    override suspend fun importEdition(message: ImportEditionRequest): ImportEditionResponse = unimplemented()

    override suspend fun createManualEdition(message: CreateManualEditionRequest): CreateManualEditionResponse =
        unimplemented()

    override suspend fun updateManualEdition(message: UpdateManualEditionRequest): UpdateManualEditionResponse =
        unimplemented()

    override suspend fun getEditions(message: GetEditionsRequest): GetEditionsResponse = unimplemented()

    override suspend fun uploadCover(message: UploadCoverRequest): UploadCoverResponse = unimplemented()

    override fun readCover(message: ReadCoverRequest): Flow<ReadCoverResponse> = flow { unimplemented() }
}

private fun unimplemented(): Nothing = throw GrpcStatusCode.UNIMPLEMENTED.asException()
