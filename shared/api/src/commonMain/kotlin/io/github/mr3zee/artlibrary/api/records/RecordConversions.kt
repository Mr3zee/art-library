package io.github.mr3zee.artlibrary.api.records

import io.github.mr3zee.artlibrary.domain.ManualRecord
import io.github.mr3zee.artlibrary.domain.GameEdition as DomainGameEdition
import io.github.mr3zee.artlibrary.domain.GamePart as DomainGamePart
import io.github.mr3zee.artlibrary.domain.OwnPlatform as DomainOwnPlatform
import io.github.mr3zee.artlibrary.domain.RecordDetails as DomainDetails
import io.github.mr3zee.artlibrary.domain.Season as DomainSeason

/** Without the cover, which the rules of the domain don't know. */
fun ManualRecordRequest.toDomain() = ManualRecord(title, originalTitle, originalLanguage, year, details.toDomain())

fun RecordDetails.toDomain(): DomainDetails = when (this) {
    is RecordDetails.Film -> DomainDetails.Film(directors, runtimeMinutes)
    is RecordDetails.Series -> DomainDetails.Series(creators, seasons.map { DomainSeason(it.number, it.name, it.episodes, it.year) })
    is RecordDetails.Game -> DomainDetails.Game(
        developers,
        publishers,
        editions.map { it.toDomain() },
        parts.map { DomainGamePart(it.name, it.kind) },
    )
}

fun DomainDetails.toApi(): RecordDetails = when (this) {
    is DomainDetails.Film -> RecordDetails.Film(directors, runtimeMinutes)
    is DomainDetails.Series -> RecordDetails.Series(creators, seasons.map { Season(it.number, it.name, it.episodes, it.year) })
    is DomainDetails.Game -> RecordDetails.Game(
        developers,
        publishers,
        editions.map { it.toApi() },
        parts.map { GamePart(it.name, it.kind) },
    )
}

fun GameEdition.toDomain() = DomainGameEdition(platform, case, ownPlatform?.toDomain())

fun DomainGameEdition.toApi() = GameEdition(platform, case, ownPlatform?.toApi())

fun OwnPlatform.toDomain() = DomainOwnPlatform(name, code)

fun DomainOwnPlatform.toApi() = OwnPlatform(name, code)
