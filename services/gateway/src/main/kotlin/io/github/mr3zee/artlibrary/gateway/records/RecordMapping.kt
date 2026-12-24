package io.github.mr3zee.artlibrary.gateway.records

import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.api.records.toDomain
import io.github.mr3zee.artlibrary.catalog.v1.Film
import io.github.mr3zee.artlibrary.catalog.v1.Game
import io.github.mr3zee.artlibrary.catalog.v1.ManualRecord
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordKind
import io.github.mr3zee.artlibrary.catalog.v1.Series
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.validateManualRecord
import io.github.mr3zee.artlibrary.gateway.books.toApi
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.catalog.v1.GameEdition as ProtoGameEdition
import io.github.mr3zee.artlibrary.catalog.v1.GamePart as ProtoGamePart
import io.github.mr3zee.artlibrary.catalog.v1.GamePartKind as ProtoGamePartKind
import io.github.mr3zee.artlibrary.catalog.v1.OwnPlatform as ProtoOwnPlatform
import io.github.mr3zee.artlibrary.catalog.v1.Season as ProtoSeason
import io.github.mr3zee.artlibrary.domain.RecordDetails as DomainDetails

internal fun ItemKind.toProto(): RecordKind = when (this) {
    ItemKind.FILM -> RecordKind.FILM
    ItemKind.SERIES -> RecordKind.SERIES
    ItemKind.GAME -> RecordKind.GAME
    ItemKind.BOOK -> error("A book isn't a record of this service.")
}

// The generated property of an `optional` field is never null: only `presence` shows a missing value.
internal fun Record.toApi() = MediaRecord(
    id = id,
    title = title,
    originalTitle = originalTitle.takeIf { presence.hasOriginalTitle },
    originalLanguage = originalLanguage.takeIf { presence.hasOriginalLanguage },
    year = year.takeIf { presence.hasYear },
    cover = if (presence.hasCover) cover.toApi() else null,
    manual = manual,
    details = when (val own = details) {
        is Record.Details.Film -> own.value.toApi()
        is Record.Details.Series -> own.value.toApi()
        is Record.Details.Game -> own.value.toApi()
        null -> error("The record has no kind.")
    },
)

private fun Film.toApi() = RecordDetails.Film(directors, runtimeMinutes.takeIf { presence.hasRuntimeMinutes })

private fun Series.toApi() = RecordDetails.Series(
    creators,
    seasons.map { season ->
        Season(
            number = season.number,
            name = season.name.takeIf { season.presence.hasName },
            episodes = season.episodes.takeIf { season.presence.hasEpisodes },
            year = season.year.takeIf { season.presence.hasYear },
        )
    },
)

private fun Game.toApi() = RecordDetails.Game(
    developers,
    publishers,
    editions.map { edition ->
        GameEdition(
            GamePlatform.valueOf(edition.platform), GameCase.valueOf(edition.case), if (edition.presence.hasOwnPlatform) edition.ownPlatform.toApi() else null,
        )
    },
    parts.map { part ->
        val kind = when (part.kind) {
            ProtoGamePartKind.DLC -> GamePartKind.DLC
            ProtoGamePartKind.EXPANSION -> GamePartKind.EXPANSION
            ProtoGamePartKind.UNSPECIFIED, is ProtoGamePartKind.UNRECOGNIZED -> error("The addition has no kind.")
        }
        GamePart(part.name, kind)
    },
)

internal fun ProtoOwnPlatform.toApi() = OwnPlatform(name, code)

/** Checks the values, so that a wrong one costs no call. An assignment to an `optional` field makes it present. */
internal fun ManualRecordRequest.toProto(): ManualRecord {
    val values = validateManualRecord(toDomain()).orBadRequest()
    val cover = coverKey
    return ManualRecord {
        title = values.title
        values.originalTitle?.let { originalTitle = it }
        values.originalLanguage?.let { originalLanguage = it }
        values.year?.let { year = it }
        cover?.let { coverKey = it }
        details = when (val own = values.details) {
            is DomainDetails.Film -> ManualRecord.Details.Film(own.toProto())
            is DomainDetails.Series -> ManualRecord.Details.Series(own.toProto())
            is DomainDetails.Game -> ManualRecord.Details.Game(own.toProto())
        }
    }
}

private fun DomainDetails.Film.toProto() = Film {
    directors = this@toProto.directors
    this@toProto.runtimeMinutes?.let { runtimeMinutes = it }
}

private fun DomainDetails.Series.toProto() = Series {
    creators = this@toProto.creators
    seasons = this@toProto.seasons.map { season ->
        ProtoSeason {
            number = season.number
            season.name?.let { name = it }
            season.episodes?.let { episodes = it }
            season.year?.let { year = it }
        }
    }
}

private fun DomainDetails.Game.toProto() = Game {
    developers = this@toProto.developers
    publishers = this@toProto.publishers
    editions = this@toProto.editions.map { edition ->
        ProtoGameEdition {
            platform = edition.platform.name
            case = edition.case.name
            edition.ownPlatform?.let { own ->
                ownPlatform = ProtoOwnPlatform {
                    name = own.name
                    code = own.code
                }
            }
        }
    }
    parts = this@toProto.parts.map { part ->
        ProtoGamePart {
            name = part.name
            kind = when (part.kind) {
                GamePartKind.DLC -> ProtoGamePartKind.DLC
                GamePartKind.EXPANSION -> ProtoGamePartKind.EXPANSION
            }
        }
    }
}
