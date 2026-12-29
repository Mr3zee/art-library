package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.ManualRecord
import io.github.mr3zee.artlibrary.domain.RecordDetails
import io.github.mr3zee.artlibrary.domain.Season
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import kotlin.random.Random
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant

/**
 * A large library with difficult books, for tests of the visuals: all lengths of titles, five scripts,
 * extreme sizes, missing data, and empty shelves. The same number of books always gives the same library.
 */
internal fun MemoryState.addGeneratedAccount(signIn: Boolean, bookCount: Int) {
    val account = createAccount(InMemoryGateway.DEMO_USER_NAME, InMemoryGateway.DEMO_PASSWORD, "Demo Reader")
    val books = openWing(account, Wing.BOOKS)
    if (signIn) signedIn = account
    addGeneratedItems(books, bookCount, { ItemKind.BOOK }) { number, script, random ->
        // The catalog doesn't have some editions.
        "edition-generated-$number".also { if (number % 47 != 46) store(generatedEdition(it, number, script, random)) }
    }
    repeat(GENERATED_SOURCE_BOOKS) { number ->
        val isbn = generatedIsbn(number)
        val key = "OL${GENERATED_KEY + number}M"
        sourceEditions += generatedEdition("edition-$isbn", number, Script.LATIN, Random(-1 - number))
            .copy(isbn13 = isbn, source = BookSource.OPEN_LIBRARY, sourceKey = key)
    }
}

/** Generated books that nobody has, for a list that waits. Their numbers come after the ones of the source, and their scripts are mixed. */
internal fun waitingEditions(count: Int): List<BookEdition> = List(count) { index ->
    val number = GENERATED_WAITING + index
    val isbn = generatedIsbn(number)
    generatedEdition("edition-$isbn", number, Script.entries[index % Script.entries.size], Random(number)).copy(isbn13 = isbn)
}

/** The number of the first book of [waitingEditions]. */
private const val GENERATED_WAITING = 80_000_000

/** Opens the wing of the films with as many difficult films and series on its shelves as [addGeneratedAccount] has books. */
internal fun MemoryState.addGeneratedFilms(account: MemoryAccount, filmCount: Int) {
    fun kindOf(number: Int) = if (number % SERIES_SHARE == 4) ItemKind.SERIES else ItemKind.FILM
    addGeneratedItems(openWing(account, Wing.VIDEO), filmCount, ::kindOf) { number, script, random ->
        // The catalog doesn't have some films.
        "film-generated-$number".also { if (number % 47 != 46) records[it] = generatedFilm(it, number, kindOf(number), script, random) }
    }
}

/** One of so many items in the room of the films is a series. */
private const val SERIES_SHARE = 9

/** The numbers of seasons of the generated series, in turn. Most series are short, and few need two cases. */
private val seasonCounts = listOf(1, 3, 2, 5, 1, 4, 8, 2, 1, 6, 3, 12, 1, 2, 7, 4, 20, 1, 9, 0, 3, 2, 40, 1, 5, 10)

/** @param addRecord stores the edition or the film with this number, and returns its ID */
private fun MemoryState.addGeneratedItems(wing: MemoryWing, count: Int, kindOf: (Int) -> ItemKind, addRecord: (Int, Script, Random) -> String) {
    val statuses = List(LibraryLimits.MAX_CUSTOM_STATUSES) { number ->
        CustomStatus("${if (wing.wing == Wing.BOOKS) "" else "film-"}status-$number", "Status ${number + 1}", hexColor(Random(number)))
    }
    val items = mutableListOf<LibraryItem>()
    fun add(place: ItemPlace, script: Script): String {
        val number = items.size
        val kind = kindOf(number)
        val random = Random(number)
        val recordId = addRecord(number, script, random)
        val reads = if (place == ItemPlace.Cart) emptyList() else generatedReads(random)
        items += LibraryItem(
            id = nextId("item"),
            kind = kind,
            recordId = recordId,
            place = place,
            status = if (place == ItemPlace.Cart) null else generatedStatus(random, kind, statuses, reads.isNotEmpty()),
            format = if (kind == ItemKind.BOOK) BookFormat.entries.getOrNull(random.nextInt(BookFormat.entries.size + 2)) else null,
            reads = reads.map { it.copy(id = nextId("read")) }.onEach { wing.readNumbers[it.id] = nextNumber() },
            addedAt = Instant.parse("2020-01-10T18:00:00Z") + number.hours,
        )
        if (kind == ItemKind.SERIES && place != ItemPlace.Cart) items[number] = items[number].copy(seasons = generatedProgress(recordId, number))
        return items.last().id
    }

    val shelves = generatedShelves(count).map { seed ->
        val id = nextId("shelf")
        val script = seed.script
        Shelf(id, seed.name, List(seed.size) { add(ItemPlace.OnShelf(id), script ?: Script.entries[it % 9 % Script.entries.size]) })
    }
    val cart = List(count * 3 / 40) { add(ItemPlace.Cart, Script.entries[it % Script.entries.size]) }
    wing.apply(
        MemoryChange(
            items = items,
            shelves = shelves,
            shelfOrder = shelves.map { it.id },
            cart = cart,
            customStatuses = statuses,
        ),
    )
}

/** The number of generated books that only the lookup and the search find. */
internal const val GENERATED_SOURCE_BOOKS = 500

private const val GENERATED_KEY = 90_000_000

/** `9798`, then the number with 8 digits, and then the check digit. */
internal fun generatedIsbn(number: Int): String {
    val digits = "9798" + number.toString().padStart(8, '0')
    val sum = digits.withIndex().sumOf { (index, digit) -> digit.digitToInt() * if (index % 2 == 0) 1 else 3 }
    return digits + (10 - sum % 10) % 10
}

/** @property script `null` mixes all scripts */
private class GeneratedShelf(val name: String, val size: Int, val script: Script? = Script.LATIN)

private fun generatedShelves(bookCount: Int): List<GeneratedShelf> {
    val special = listOf(
        GeneratedShelf("Mixed", bookCount / 50, script = null),
        GeneratedShelf("The long shelf", bookCount * 2 / 5, script = null),
        GeneratedShelf("Empty", 0),
        GeneratedShelf("One book", minOf(1, bookCount)),
        GeneratedShelf("Русская литература", bookCount / 40, Script.CYRILLIC),
        GeneratedShelf("日本語と中文", bookCount / 40, Script.CJK),
        GeneratedShelf("ספרים وكتب", bookCount / 40, Script.RIGHT_TO_LEFT),
        GeneratedShelf("🎈 Emoji 📚", bookCount / 80, Script.EMOJI),
        GeneratedShelf("A shelf name that has the maximum length of sixty characters".take(LibraryLimits.SHELF_NAME_MAX_LENGTH), bookCount / 60),
        GeneratedShelf("X", bookCount / 100),
        GeneratedShelf("Empty too", 0),
    )
    val rest = bookCount - special.sumOf { it.size }
    val sizes = List(NORMAL_SHELVES) { rest / NORMAL_SHELVES + if (it < rest % NORMAL_SHELVES) 1 else 0 }
    return special + sizes.mapIndexed { index, size -> GeneratedShelf("Shelf ${index + 1}", size) }
}

private const val NORMAL_SHELVES = 24

private enum class Script { LATIN, CYRILLIC, CJK, RIGHT_TO_LEFT, EMOJI }

private val words: Map<Script, List<List<String>>> = mapOf(
    Script.LATIN to listOf(
        "The A of and Night Garden River Shadow Winter Letters House Memory Silence Atlas Stone History Machine Light Ångström Straße Łódź Incomprehensibilities"
            .split(' '),
    ),
    Script.CYRILLIC to listOf("Война и мир Преступление Ночь Сад Река Тень Письма Дом Память Тишина Ёлка Достопримечательность Їжак".split(' ')),
    Script.CJK to listOf("雪国 夜 銀河鉄道 の 吾輩は猫である 三体 紅楼夢 物語 ノルウェイの森 山月記 走ることについて語るときに".split(' ')),
    Script.RIGHT_TO_LEFT to listOf(
        "ألف ليلة وليلة موسم الهجرة إلى الشمال النبي بين القصرين".split(' '),
        "סיפור על אהבה וחושך הזקן בן המאה תמול שלשום ספר הדקדוק הפנימי".split(' '),
    ),
    Script.EMOJI to listOf("The 🌊 Sea 🚀 to 👩‍🚀 Mars 🐈‍⬛ Cat ❤️ of 🏳️‍🌈 Stars ✨".split(' ')),
)

private val names: Map<Script, List<String>> = mapOf(
    Script.LATIN to listOf("Li Wu", "Anna Berg", "Jean-Baptiste de la Fontaine-Montmorency", "Ursula K. Le Guin", "Bo", "Søren Østergård", "Plato"),
    Script.CYRILLIC to listOf("Лев Толстой", "Фёдор Достоевский", "Анна Ахматова"),
    Script.CJK to listOf("川端康成", "夏目 漱石", "刘慈欣"),
    Script.RIGHT_TO_LEFT to listOf("نجيب محفوظ", "עמוס עוז", "جبران خليل جبران"),
    Script.EMOJI to listOf("Sam 🖊️ Hill", "Kim"),
)

private fun generatedEdition(id: String, number: Int, script: Script, random: Random): BookEdition {
    val title = generatedTitle(number, script, random)
    val authorCount = generatedNameCount(number, random)
    val pages = when (number % 19) {
        3 -> 20
        4 -> 1_500
        5 -> null
        else -> random.nextInt(90, 700)
    }
    val height = when (number % 61) {
        7 -> 100
        8 -> 335
        9 -> null
        else -> random.nextInt(165, 245)
    }
    val colors = List(random.nextInt(1, 4)) { hexColor(random) }
    return BookEdition(
        id = id,
        title = title,
        subtitle = "A novel in several parts".takeIf { number % 7 == 0 },
        authors = generatedNames(authorCount, script, random),
        publisher = "Generated Press".takeIf { number % 5 != 0 },
        publishDate = (1900 + random.nextInt(126)).toString().takeIf { number % 6 != 0 },
        pageCount = pages,
        heightMm = height,
        cover = if (number % 3 == 0) null else RecordCover("cover-$id", generatedCoverUrl(colors), 400, 600, colors),
        source = BookSource.MANUAL,
        sourceKey = id,
    )
}

/** The user saw a part of the series: nothing, some seasons and a half of the next one, or all. */
private fun MemoryState.generatedProgress(recordId: String, number: Int): List<SeasonProgress> {
    val seasons = (records[recordId]?.data?.details as? RecordDetails.Series)?.seasons.orEmpty()
    val finished = number / SERIES_SHARE % 4 * seasons.size / 3
    return seasons.take(finished + 1).mapNotNull { season ->
        val episodes = season.episodes ?: return@mapNotNull null
        SeasonProgress(season.number, if (season.number <= finished) episodes else episodes / 2).takeIf { finished > 0 }
    }
}

/** Films of each thickness of a can, and series for travel cases of all widths. */
private fun generatedFilm(id: String, number: Int, kind: ItemKind, script: Script, random: Random): StoredRecord {
    val title = generatedTitle(number, script, random)
    val directorCount = generatedNameCount(number, random)
    val minutes = when (number % 19) {
        3 -> 7
        4 -> 566
        5 -> null
        else -> random.nextInt(70, 170)
    }
    val year = (1900 + random.nextInt(126)).takeIf { number % 6 != 0 }
    val colors = List(random.nextInt(1, 4)) { hexColor(random) }
    val people = generatedNames(directorCount, script, random)
    val seasons = List(seasonCounts[number / SERIES_SHARE % seasonCounts.size]) { Season(it + 1, episodes = 6 + (number + it) % 17, year = year?.plus(it)) }
    val data = ManualRecord(title, year = year, details = if (kind == ItemKind.SERIES) RecordDetails.Series(people, seasons) else RecordDetails.Film(people, minutes))
    val cover = if (number % 3 == 0) null else RecordCover("cover-$id", generatedCoverUrl(colors), 400, 600, colors)
    return StoredRecord(id, data, cover, createdBy = null, createdAt = Instant.DISTANT_PAST)
}

private fun generatedTitle(number: Int, script: Script, random: Random): String {
    val vocabulary = words.getValue(script).random(random)
    val wordCount = when (number % 10) {
        0 -> 1
        1 -> random.nextInt(14, 26)
        else -> random.nextInt(2, 7)
    }
    return when (number % 97) {
        13 -> "K"
        14 -> "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft"
        else -> List(wordCount) { vocabulary.random(random) }.joinToString(if (script == Script.CJK) "" else " ")
    }
}

private fun generatedNameCount(number: Int, random: Random): Int = when (number % 23) {
    5 -> 0
    6 -> 12
    else -> random.nextInt(1, 4)
}

private fun generatedNames(count: Int, script: Script, random: Random): List<String> =
    List(count) { names.getValue(script).random(random) }.let { if (count < 12) it.distinct() else it }

/** An image without a request to a server. */
internal fun generatedCoverUrl(colors: List<String>): String {
    fun color(index: Int) = colors[index % colors.size].replace("#", "%23")
    return "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='600'%3E" +
        "%3Crect width='400' height='600' fill='${color(0)}'/%3E" +
        "%3Ccircle cx='200' cy='250' r='140' fill='${color(1)}' stroke='white' stroke-width='6'/%3E%3C/svg%3E"
}

private fun generatedReads(random: Random): List<Experience> {
    val years = List(if (random.nextInt(5) < 3) 0 else random.nextInt(1, 5)) { random.nextInt(1990, 2027) }
    return years.sortedDescending().map { year ->
        Experience(
            id = "",
            date = year.toString(),
            ratingQuarters = random.nextInt(Rating.MIN_QUARTERS - 1, Rating.MAX_QUARTERS + 1).takeIf { it >= Rating.MIN_QUARTERS },
            review = List(random.nextInt(1, 60)) { "word" }.joinToString(" ").takeIf { random.nextBoolean() },
        )
    }
}

private fun generatedStatus(random: Random, kind: ItemKind, custom: List<CustomStatus>, hasReads: Boolean): StatusRef = when {
    random.nextInt(4) == 0 -> StatusRef.Custom(custom.random(random).id)
    hasReads -> StatusRef.BuiltIn(BuiltInStatus.FINISHED)
    else -> StatusRef.BuiltIn(builtInStatusesOf(kind).filter { it != BuiltInStatus.FINISHED }.random(random))
}

/** One of the [bookColors], a little lighter, darker, or warmer, because no two printings have the same ink. */
private fun hexColor(random: Random): String {
    val value = random.nextInt(0x1000000)
    val base = bookColors[(value ushr 12) * bookColors.size / 0x1000]
    val channels = listOf(16, 8, 0).map { shift ->
        val change = (value ushr shift / 2 and 0xf) - 8
        ((base ushr shift and 0xff) + change).coerceIn(0, 0xff)
    }
    return "#" + channels.joinToString("") { it.toString(16).padStart(2, '0') }
}

/** The colors that publishers use. A dark cloth and a pale paper are common, and a strong color is rare. */
private val bookColors: List<Int> = run {
    val cloth = listOf(
        0x7a2e2a, 0x8f4530, 0x2f5142, 0x2b3f5c, 0x1f2c44, 0x51405e, 0x5b4636, 0x1d1b1a, 0x3a3b3d, 0x5e6b3a, 0x2f5d62, 0x5a1f2a,
    )
    val paper = listOf(0xefe6d2, 0xf4efe2, 0xddd2ba, 0xa9bcc4, 0xa7b096, 0xd3aaa0, 0xb5ab98, 0xe4e3de, 0xd8c08e, 0x7fa3b5)
    val medium = listOf(0xb98a3e, 0xb5622f, 0x5f7180, 0x7c8450, 0xb8694c, 0x8d7488, 0x4a6a86)
    val strong = listOf(0xc8371f, 0xd9692a, 0xe3b02e, 0x1f4f96, 0x1f7a55, 0xa82c56, 0x2a93a0)
    cloth + cloth + cloth + paper + paper + paper + medium + medium + strong
}
