package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualRecordResponse
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ListOwnPlatformsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListOwnPlatformsResponse
import io.github.mr3zee.artlibrary.catalog.v1.ManualRecord
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.SearchRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.SearchRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualRecordResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.records.RecordsApi
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.catalog.v1.Film as ProtoFilm
import io.github.mr3zee.artlibrary.catalog.v1.Game as ProtoGame
import io.github.mr3zee.artlibrary.catalog.v1.GameEdition as ProtoGameEdition
import io.github.mr3zee.artlibrary.catalog.v1.GamePart as ProtoGamePart
import io.github.mr3zee.artlibrary.catalog.v1.GamePartKind as ProtoGamePartKind
import io.github.mr3zee.artlibrary.catalog.v1.OwnPlatform as ProtoOwnPlatform
import io.github.mr3zee.artlibrary.catalog.v1.Season as ProtoSeason
import io.github.mr3zee.artlibrary.catalog.v1.Series as ProtoSeries

/** The service for films, series, and games over the in-memory gateway [api]. */
internal class MemoryRecords(private val api: RecordsApi, private val checkAccount: suspend (String) -> Unit) : RecordService {
    override suspend fun createManualRecord(message: CreateManualRecordRequest) = call {
        checkAccount(message.accountId)
        val created = api.createManual(message.record.toApi())
        CreateManualRecordResponse { record = created.toProto() }
    }

    override suspend fun updateManualRecord(message: UpdateManualRecordRequest) = call {
        checkAccount(message.accountId)
        val updated = api.updateManual(message.recordId, message.record.toApi())
        UpdateManualRecordResponse { record = updated.toProto() }
    }

    override suspend fun getRecords(message: GetRecordsRequest) = call {
        val found = message.ids.distinct().mapNotNull { id ->
            try {
                api.get(id)
            } catch (e: GatewayException) {
                if (e.status == 404) null else throw e
            }
        }
        GetRecordsResponse {
            records = found.map { it.toProto() }
            missingIds = message.ids - found.map { it.id }.toSet()
        }
    }

    override suspend fun searchRecords(message: SearchRecordsRequest) = call {
        checkAccount(message.accountId)
        val kind = ItemKind.entries.single { it.name == message.kind.toString() }
        val found = api.search(kind, message.query, message.year.takeIf { message.presence.hasYear }, message.limit)
        SearchRecordsResponse {
            records = found.records.map { it.toProto() }
            hasSource = found.hasSource
        }
    }

    override suspend fun listOwnPlatforms(message: ListOwnPlatformsRequest) = call {
        checkAccount(message.accountId)
        val found = api.ownPlatforms()
        ListOwnPlatformsResponse { platforms = found.map { it.toProto() } }
    }
}

private fun MediaRecord.toProto(): Record {
    val api = this
    return Record {
        id = api.id
        title = api.title
        api.originalTitle?.let { originalTitle = it }
        api.originalLanguage?.let { originalLanguage = it }
        api.year?.let { year = it }
        api.cover?.let { cover = it.toProto() }
        manual = api.manual
        details = when (val own = api.details) {
            is RecordDetails.Film -> Record.Details.Film(ProtoFilm {
                directors = own.directors
                own.runtimeMinutes?.let { runtimeMinutes = it }
            })

            is RecordDetails.Series -> Record.Details.Series(ProtoSeries {
                creators = own.creators
                seasons = own.seasons.map { season ->
                    ProtoSeason {
                        number = season.number
                        season.name?.let { name = it }
                        season.episodes?.let { episodes = it }
                        season.year?.let { year = it }
                    }
                }
            })

            is RecordDetails.Game -> Record.Details.Game(ProtoGame {
                developers = own.developers
                publishers = own.publishers
                editions = own.editions.map { edition ->
                    ProtoGameEdition {
                        platform = edition.platform.name
                        case = edition.case.name
                        edition.ownPlatform?.let { ownPlatform = it.toProto() }
                    }
                }
                parts = own.parts.map { part ->
                    ProtoGamePart {
                        name = part.name
                        kind = if (part.kind == GamePartKind.DLC) ProtoGamePartKind.DLC else ProtoGamePartKind.EXPANSION
                    }
                }
            })
        }
    }
}

private fun OwnPlatform.toProto(): ProtoOwnPlatform {
    val api = this
    return ProtoOwnPlatform {
        name = api.name
        code = api.code
    }
}

private fun ManualRecord.toApi() = ManualRecordRequest(
    title = title,
    originalTitle = originalTitle.takeIf { presence.hasOriginalTitle },
    originalLanguage = originalLanguage.takeIf { presence.hasOriginalLanguage },
    year = year.takeIf { presence.hasYear },
    coverKey = coverKey.takeIf { presence.hasCoverKey },
    details = when (val own = checkNotNull(details)) {
        is ManualRecord.Details.Film ->
            own.value.let { film -> RecordDetails.Film(film.directors, film.runtimeMinutes.takeIf { film.presence.hasRuntimeMinutes }) }

        is ManualRecord.Details.Series -> RecordDetails.Series(own.value.creators, own.value.seasons.map { season ->
            Season(
                season.number,
                season.name.takeIf { season.presence.hasName },
                season.episodes.takeIf { season.presence.hasEpisodes },
                season.year.takeIf { season.presence.hasYear },
            )
        })

        is ManualRecord.Details.Game -> RecordDetails.Game(
            own.value.developers,
            own.value.publishers,
            own.value.editions.map { edition ->
                val platform = edition.ownPlatform.takeIf { edition.presence.hasOwnPlatform }
                GameEdition(GamePlatform.valueOf(edition.platform), GameCase.valueOf(edition.case), platform?.let { OwnPlatform(it.name, it.code) })
            },
            own.value.parts.map { GamePart(it.name, GamePartKind.valueOf(it.kind.toString())) },
        )
    },
)
