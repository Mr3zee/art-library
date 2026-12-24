package io.github.mr3zee.artlibrary.catalog.grpc

import io.github.mr3zee.artlibrary.catalog.core.StoredRecord
import io.github.mr3zee.artlibrary.catalog.core.invalid
import io.github.mr3zee.artlibrary.catalog.v1.ExternalKey
import io.github.mr3zee.artlibrary.catalog.v1.Film
import io.github.mr3zee.artlibrary.catalog.v1.Game
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordKind
import io.github.mr3zee.artlibrary.catalog.v1.Series
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GameEdition
import io.github.mr3zee.artlibrary.domain.GamePart
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ManualRecord
import io.github.mr3zee.artlibrary.domain.OwnPlatform
import io.github.mr3zee.artlibrary.domain.RecordDetails
import io.github.mr3zee.artlibrary.domain.Season
import io.github.mr3zee.artlibrary.catalog.v1.GameEdition as ProtoGameEdition
import io.github.mr3zee.artlibrary.catalog.v1.GamePart as ProtoGamePart
import io.github.mr3zee.artlibrary.catalog.v1.GamePartKind as ProtoGamePartKind
import io.github.mr3zee.artlibrary.catalog.v1.ManualRecord as ProtoManualRecord
import io.github.mr3zee.artlibrary.catalog.v1.OwnPlatform as ProtoOwnPlatform
import io.github.mr3zee.artlibrary.catalog.v1.Season as ProtoSeason

// An assignment to an `optional` field makes it present, so an absent value has no assignment.

internal fun StoredRecord.toProto() = Record {
    id = this@toProto.id
    title = data.title
    data.originalTitle?.let { originalTitle = it }
    data.originalLanguage?.let { originalLanguage = it }
    data.year?.let { year = it }
    this@toProto.cover?.let { cover = it.toProto() }
    manual = isManual
    externalKeys = this@toProto.externalKeys.map { external ->
        ExternalKey {
            source = external.source
            key = external.key
        }
    }
    details = when (val own = data.details) {
        is RecordDetails.Film -> Record.Details.Film(own.toProto())
        is RecordDetails.Series -> Record.Details.Series(own.toProto())
        is RecordDetails.Game -> Record.Details.Game(own.toProto())
    }
}

private fun RecordDetails.Film.toProto() = Film {
    directors = this@toProto.directors
    this@toProto.runtimeMinutes?.let { runtimeMinutes = it }
}

private fun RecordDetails.Series.toProto() = Series {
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

private fun RecordDetails.Game.toProto() = Game {
    developers = this@toProto.developers
    publishers = this@toProto.publishers
    editions = this@toProto.editions.map { edition ->
        ProtoGameEdition {
            platform = edition.platform.name
            case = edition.case.name
            edition.ownPlatform?.let { ownPlatform = it.toProto() }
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

internal fun OwnPlatform.toProto() = ProtoOwnPlatform {
    name = this@toProto.name
    code = this@toProto.code
}

internal fun RecordKind.toDomain(): ItemKind = when (this) {
    RecordKind.FILM -> ItemKind.FILM
    RecordKind.SERIES -> ItemKind.SERIES
    RecordKind.GAME -> ItemKind.GAME
    RecordKind.UNSPECIFIED, is RecordKind.UNRECOGNIZED -> invalid("The kind isn't known.")
}

// The generated property of an absent `optional` field has the default value, not null.

internal fun ProtoManualRecord.coverKeyOrNull(): String? = coverKey.takeIf { presence.hasCoverKey }

internal fun ProtoManualRecord.toDomain() = ManualRecord(
    title = title,
    originalTitle = originalTitle.takeIf { presence.hasOriginalTitle },
    originalLanguage = originalLanguage.takeIf { presence.hasOriginalLanguage },
    year = year.takeIf { presence.hasYear },
    details = when (val own = details) {
        is ProtoManualRecord.Details.Film -> own.value.toDomain()
        is ProtoManualRecord.Details.Series -> own.value.toDomain()
        is ProtoManualRecord.Details.Game -> own.value.toDomain()
        null -> invalid("The kind is missing.")
    },
)

private fun Film.toDomain() = RecordDetails.Film(directors, runtimeMinutes.takeIf { presence.hasRuntimeMinutes })

private fun Series.toDomain() = RecordDetails.Series(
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

private fun Game.toDomain() = RecordDetails.Game(
    developers,
    publishers,
    editions.map { edition ->
        GameEdition(
            platform = GamePlatform.entries.find { it.name == edition.platform } ?: invalid("The platform isn't known."),
            case = GameCase.entries.find { it.name == edition.case } ?: invalid("The case isn't known."),
            ownPlatform = if (edition.presence.hasOwnPlatform) OwnPlatform(edition.ownPlatform.name, edition.ownPlatform.code) else null,
        )
    },
    parts.map { part ->
        val kind = when (part.kind) {
            ProtoGamePartKind.DLC -> GamePartKind.DLC
            ProtoGamePartKind.EXPANSION -> GamePartKind.EXPANSION
            ProtoGamePartKind.UNSPECIFIED, is ProtoGamePartKind.UNRECOGNIZED -> invalid("The kind of an addition isn't known.")
        }
        GamePart(part.name, kind)
    },
)
