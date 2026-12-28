package io.github.mr3zee.artlibrary.domain

/** The value that a check refused. The names are part of the HTTP API. A name says what the value is, and never what the user wrote. */
enum class ValueName {
    USER_NAME,
    DISPLAY_NAME,
    PASSWORD,
    PASSWORD_LINK,

    SEARCH_TEXT,
    RESULT_COUNT,
    ISBN,
    ISBN_COUNT,
    BATCH_KEY,

    /** The key of an edition in a book source. */
    SOURCE_KEY,

    TITLE,
    SUBTITLE,
    ORIGINAL_TITLE,

    /** The number of authors. */
    AUTHORS,

    /** The name of one author. */
    AUTHOR,
    PUBLISHER,
    LANGUAGE,
    PAGE_COUNT,
    HEIGHT,
    WIDTH,
    THICKNESS,

    /** The names of the persons or companies, or their number. The same for [CREATORS], [DEVELOPERS], and [PUBLISHERS]. */
    DIRECTORS,
    CREATORS,
    DEVELOPERS,
    PUBLISHERS,
    YEAR,
    RUNTIME,
    SEASONS,
    SEASON_NUMBER,
    SEASON_NAME,
    EPISODES,

    /** The editions of a game. */
    EDITIONS,

    /** The additions of a game. */
    PARTS,
    PART_NAME,
    PLATFORM_NAME,
    PLATFORM_CODE,

    SHELF_NAME,
    STATUS_NAME,
    COLOR,
    POSITION,
    REVIEW,
    PRIVATE_NOTES,
    RATING,

    /** The date of a line on a card, or the date of a publication. */
    DATE,
    PLAY_TIME,
    COPIES,
    STORE,

    /** A part of a cover that an item shows, or the key of its picture. */
    CROP,

    /** How much of a picture a part shows. */
    CROP_SIZE,

    /** The domain of an instance, also in the address of a friend. */
    DOMAIN,
    INVITE_LINK,

    /** The ID of a letter that the reader opened. */
    LETTER_ID,

    /** The number of IDs of letters in one call. */
    LETTER_COUNT,
}
