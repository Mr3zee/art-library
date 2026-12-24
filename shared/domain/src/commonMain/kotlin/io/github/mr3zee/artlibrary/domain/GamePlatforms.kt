package io.github.mr3zee.artlibrary.domain

/** The platforms whose marks have one color. */
enum class PlatformGroup { PLAYSTATION, XBOX, NINTENDO_TELEVISION, NINTENDO_HANDHELD, PC, PHONE, OTHER }

/**
 * The kind of box that a game comes in. The room knows the size of each box from the case and the platform.
 *
 * The names are part of the HTTP API and of the contract of `catalog`.
 */
enum class GameCase {
    CD_CASE,
    DVD_CASE,
    BLU_RAY_CASE,

    /** The case for a game card, for example of the Switch. */
    CARD_CASE,

    /** The smaller cases of the PSP, the PS Vita, the Nintendo DS, and the Nintendo 3DS. */
    HANDHELD_CASE,
    CARTRIDGE_BOX,
    BIG_BOX,

    /** The game never had a box. */
    DIGITAL,

    /** A plain disc case for a platform that the library has no shape for. */
    OTHER,
}

/**
 * The platforms of video games. The names are part of the HTTP API and of the contract of `catalog`.
 *
 * @property code the mark on the spine: 1 to 4 characters that no other platform and no [GameStore] has. `null` only for [OTHER]:
 * the user writes the code.
 * @property title the name of the product. It has no translation.
 * @property usualCase the case that most of its games have
 */
enum class GamePlatform(val code: String?, val title: String, val group: PlatformGroup, val usualCase: GameCase) {
    PLAYSTATION("PS1", "PlayStation", PlatformGroup.PLAYSTATION, GameCase.CD_CASE),
    PLAYSTATION_2("PS2", "PlayStation 2", PlatformGroup.PLAYSTATION, GameCase.DVD_CASE),
    PLAYSTATION_3("PS3", "PlayStation 3", PlatformGroup.PLAYSTATION, GameCase.BLU_RAY_CASE),
    PLAYSTATION_4("PS4", "PlayStation 4", PlatformGroup.PLAYSTATION, GameCase.BLU_RAY_CASE),
    PLAYSTATION_5("PS5", "PlayStation 5", PlatformGroup.PLAYSTATION, GameCase.BLU_RAY_CASE),
    PSP("PSP", "PSP", PlatformGroup.PLAYSTATION, GameCase.HANDHELD_CASE),
    PS_VITA("PSV", "PS Vita", PlatformGroup.PLAYSTATION, GameCase.HANDHELD_CASE),

    XBOX("X", "Xbox", PlatformGroup.XBOX, GameCase.DVD_CASE),
    XBOX_360("X360", "Xbox 360", PlatformGroup.XBOX, GameCase.DVD_CASE),
    XBOX_ONE("X1", "Xbox One", PlatformGroup.XBOX, GameCase.BLU_RAY_CASE),
    XBOX_SERIES("XS", "Xbox Series", PlatformGroup.XBOX, GameCase.BLU_RAY_CASE),

    NES("NES", "NES", PlatformGroup.NINTENDO_TELEVISION, GameCase.CARTRIDGE_BOX),
    SUPER_NES("SNES", "Super NES", PlatformGroup.NINTENDO_TELEVISION, GameCase.CARTRIDGE_BOX),
    NINTENDO_64("N64", "Nintendo 64", PlatformGroup.NINTENDO_TELEVISION, GameCase.CARTRIDGE_BOX),
    GAMECUBE("GC", "GameCube", PlatformGroup.NINTENDO_TELEVISION, GameCase.DVD_CASE),
    WII("WII", "Wii", PlatformGroup.NINTENDO_TELEVISION, GameCase.DVD_CASE),
    WII_U("WIIU", "Wii U", PlatformGroup.NINTENDO_TELEVISION, GameCase.DVD_CASE),
    SWITCH("NS", "Switch", PlatformGroup.NINTENDO_TELEVISION, GameCase.CARD_CASE),
    SWITCH_2("NS2", "Switch 2", PlatformGroup.NINTENDO_TELEVISION, GameCase.CARD_CASE),

    GAME_BOY("GB", "Game Boy", PlatformGroup.NINTENDO_HANDHELD, GameCase.CARTRIDGE_BOX),
    GAME_BOY_COLOR("GBC", "Game Boy Color", PlatformGroup.NINTENDO_HANDHELD, GameCase.CARTRIDGE_BOX),
    GAME_BOY_ADVANCE("GBA", "Game Boy Advance", PlatformGroup.NINTENDO_HANDHELD, GameCase.CARTRIDGE_BOX),
    NINTENDO_DS("DS", "Nintendo DS", PlatformGroup.NINTENDO_HANDHELD, GameCase.HANDHELD_CASE),
    NINTENDO_3DS("3DS", "Nintendo 3DS", PlatformGroup.NINTENDO_HANDHELD, GameCase.HANDHELD_CASE),

    /** The mark of a PC game from a [GameStore] is the code of the store. */
    PC("PC", "PC", PlatformGroup.PC, GameCase.DVD_CASE),

    // Each phone platform has one store, so the mark of the platform is the one of the store.
    IOS("IOS", "App Store", PlatformGroup.PHONE, GameCase.DIGITAL),
    ANDROID("GPL", "Google Play", PlatformGroup.PHONE, GameCase.DIGITAL),

    /** A platform with a name and a code from the user. */
    OTHER(null, "Other", PlatformGroup.OTHER, GameCase.OTHER),
}

/**
 * The stores of PC games. A store is a fact about the copy of a user, so no record of the catalog has one.
 *
 * @property code see [GamePlatform.code]
 */
enum class GameStore(val code: String, val title: String) {
    STEAM("STM", "Steam"),
    GOG("GOG", "GOG"),
    EPIC_GAMES("EPIC", "Epic Games"),
    ITCH_IO("ITCH", "itch.io"),
    BATTLE_NET("BNET", "Battle.net"),
    UBISOFT("UBI", "Ubisoft"),
    EA_APP("EA", "EA app"),
    MICROSOFT_STORE("MS", "Microsoft Store"),
}

/** The codes that belong to the library. A user can't write one of them for an own platform. */
val BUILT_IN_CODES: Set<String> = (GamePlatform.entries.mapNotNull { it.code } + GameStore.entries.map { it.code }).toSet()

/** A platform that a user named, for example Amiga with the code AMI. */
data class OwnPlatform(val name: String, val code: String)

/**
 * Proposes a code for an own platform: the first three characters of its name. When a code is taken, the first free one of these: the first two
 * characters, the first two with a later one, the first one with a number.
 *
 * @param taken the codes of the other own platforms of the user
 * @return `null` when the name has no letter and no digit, or when all these codes are taken
 */
fun proposePlatformCode(name: String, taken: Set<String>): String? {
    val characters = name.uppercase().filter { it.isLetterOrDigit() }
    if (characters.isEmpty()) return null
    val proposals = sequence {
        yield(characters.take(3))
        yield(characters.take(2))
        for (later in characters.drop(3)) yield(characters.take(2) + later)
        for (number in 1..99) yield("${characters.first()}$number")
    }
    return proposals.firstOrNull { it.length in RecordLimits.OWN_CODE_LENGTH && it !in BUILT_IN_CODES && it !in taken }
}
