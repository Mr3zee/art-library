package io.github.mr3zee.artlibrary.api.records

import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.RecordLimits
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** The response for one record. */
@Serializable
data class RecordResponse(val record: MediaRecord)

/** A film, a series, or a game. A property is `null` when the value isn't known. */
@Serializable
data class MediaRecord(
    val id: String,
    val title: String,
    val originalTitle: String? = null,
    /** ISO 639 code in lowercase, for example `en`. */
    val originalLanguage: String? = null,
    /** The year of the first release. For a series, the year of its first episode. */
    val year: Int? = null,
    /** A poster, or the front of a box. */
    val cover: RecordCover? = null,
    /** A user typed the record. Only this user can change it. */
    val manual: Boolean = false,
    val details: RecordDetails,
)

/** The facts that only one kind of record has. In the JSON, `type` is the name of the kind. */
@Serializable
sealed interface RecordDetails {
    @Serializable
    @SerialName("FILM")
    data class Film(val directors: List<String> = emptyList(), val runtimeMinutes: Int? = null) : RecordDetails

    /** @property seasons in the order of their numbers. A season can be missing. */
    @Serializable
    @SerialName("SERIES")
    data class Series(val creators: List<String> = emptyList(), val seasons: List<Season> = emptyList()) : RecordDetails

    @Serializable
    @SerialName("GAME")
    data class Game(
        val developers: List<String> = emptyList(),
        val publishers: List<String> = emptyList(),
        val editions: List<GameEdition> = emptyList(),
        val parts: List<GamePart> = emptyList(),
    ) : RecordDetails
}

/**
 * @property number 0 is the specials
 * @property episodes `null` when nobody knows it. 0 is a season without an episode yet.
 */
@Serializable
data class Season(val number: Int, val name: String? = null, val episodes: Int? = null, val year: Int? = null)

/**
 * One form in which a game came out.
 *
 * @property ownPlatform only for [GamePlatform.OTHER]
 */
@Serializable
data class GameEdition(val platform: GamePlatform, val case: GameCase, val ownPlatform: OwnPlatform? = null)

/** A platform that a user named. The [code] has 2 or 3 letters and digits. */
@Serializable
data class OwnPlatform(val name: String, val code: String)

/** An addition to a game. */
@Serializable
data class GamePart(val name: String, val kind: GamePartKind)

/** The values of a record by hand. [RecordLimits] has the limits. An update replaces all values. */
@Serializable
data class ManualRecordRequest(
    val title: String,
    val originalTitle: String? = null,
    val originalLanguage: String? = null,
    val year: Int? = null,
    /** [RecordCover.key] of an uploaded image. */
    val coverKey: String? = null,
    val details: RecordDetails,
)

/** @property hasSource the instance has an outside source for this kind. Without one, a user writes the record by hand. */
@Serializable
data class RecordSearchResponse(val records: List<MediaRecord>, val hasSource: Boolean = false)

@Serializable
data class OwnPlatformsResponse(val platforms: List<OwnPlatform>)
