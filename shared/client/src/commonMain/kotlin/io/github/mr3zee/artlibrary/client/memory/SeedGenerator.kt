package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.books.BookCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.library.BookRead
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import kotlin.random.Random
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant

/**
 * A large library with difficult books, for tests of the visuals: all lengths of titles, five scripts,
 * extreme sizes, missing data, and empty shelves. The same number of books always gives the same library.
 */
internal fun MemoryState.addGeneratedAccount(signIn: Boolean, bookCount: Int) {
    val account = createAccount(InMemoryGateway.DEMO_USER_NAME, InMemoryGateway.DEMO_PASSWORD, "Demo Reader")
    if (signIn) signedIn = account

    val statuses = List(LibraryLimits.MAX_CUSTOM_STATUSES) { number ->
        CustomStatus("status-$number", "Status ${number + 1}", hexColor(Random(number)))
    }
    val items = mutableListOf<LibraryItem>()
    fun add(place: ItemPlace, script: Script): String {
        val number = items.size
        val random = Random(number)
        // The catalog doesn't have some editions.
        val editionId = "edition-generated-$number"
        if (number % 47 != 46) store(generatedEdition(editionId, number, script, random))
        val reads = if (place == ItemPlace.Cart) emptyList() else generatedReads(random)
        items += LibraryItem(
            id = nextId("item"),
            editionId = editionId,
            place = place,
            status = if (place == ItemPlace.Cart) null else generatedStatus(random, statuses, reads.isNotEmpty()),
            format = BookFormat.entries.getOrNull(random.nextInt(BookFormat.entries.size + 2)),
            reads = reads.map { it.copy(id = nextId("read")) }.onEach { account.readNumbers[it.id] = nextNumber() },
            addedAt = Instant.parse("2020-01-10T18:00:00Z") + number.hours,
        )
        return items.last().id
    }

    val shelves = generatedShelves(bookCount).map { seed ->
        val id = nextId("shelf")
        val script = seed.script
        Shelf(id, seed.name, List(seed.size) { add(ItemPlace.OnShelf(id), script ?: Script.entries[it % 9 % Script.entries.size]) })
    }
    val cart = List(bookCount * 3 / 40) { add(ItemPlace.Cart, Script.entries[it % Script.entries.size]) }
    repeat(GENERATED_SOURCE_BOOKS) { number ->
        val isbn = generatedIsbn(number)
        val key = "OL${GENERATED_KEY + number}M"
        sourceEditions += generatedEdition("edition-$isbn", number, Script.LATIN, Random(-1 - number))
            .copy(isbn13 = isbn, source = BookSource.OPEN_LIBRARY, sourceKey = key)
    }
    account.apply(
        LibraryChange(
            // The account sets the revision.
            revision = 0,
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
    val vocabulary = words.getValue(script).random(random)
    val wordCount = when (number % 10) {
        0 -> 1
        1 -> random.nextInt(14, 26)
        else -> random.nextInt(2, 7)
    }
    val title = when (number % 97) {
        13 -> "K"
        14 -> "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft"
        else -> List(wordCount) { vocabulary.random(random) }.joinToString(if (script == Script.CJK) "" else " ")
    }
    val authorCount = when (number % 23) {
        5 -> 0
        6 -> 12
        else -> random.nextInt(1, 4)
    }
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
        authors = List(authorCount) { names.getValue(script).random(random) }.let { if (authorCount < 12) it.distinct() else it },
        publisher = "Generated Press".takeIf { number % 5 != 0 },
        publishDate = (1900 + random.nextInt(126)).toString().takeIf { number % 6 != 0 },
        pageCount = pages,
        heightMm = height,
        cover = if (number % 3 == 0) null else BookCover("cover-$id", generatedCoverUrl(colors), 400, 600, colors),
        source = BookSource.MANUAL,
        sourceKey = id,
    )
}

/** An image without a request to a server. */
private fun generatedCoverUrl(colors: List<String>): String {
    fun color(index: Int) = colors[index % colors.size].replace("#", "%23")
    return "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='600'%3E" +
        "%3Crect width='400' height='600' fill='${color(0)}'/%3E" +
        "%3Ccircle cx='200' cy='250' r='140' fill='${color(1)}' stroke='white' stroke-width='6'/%3E%3C/svg%3E"
}

private fun generatedReads(random: Random): List<BookRead> {
    val years = List(if (random.nextInt(5) < 3) 0 else random.nextInt(1, 5)) { random.nextInt(1990, 2027) }
    return years.sortedDescending().map { year ->
        BookRead(
            id = "",
            date = year.toString(),
            ratingQuarters = random.nextInt(Rating.MIN_QUARTERS - 1, Rating.MAX_QUARTERS + 1).takeIf { it >= Rating.MIN_QUARTERS },
            review = List(random.nextInt(1, 60)) { "word" }.joinToString(" ").takeIf { random.nextBoolean() },
        )
    }
}

private fun generatedStatus(random: Random, custom: List<CustomStatus>, hasReads: Boolean): StatusRef = when {
    random.nextInt(4) == 0 -> StatusRef.Custom(custom.random(random).id)
    hasReads -> StatusRef.BuiltIn(BuiltInStatus.READ)
    else -> StatusRef.BuiltIn(BuiltInStatus.entries.filter { it != BuiltInStatus.READ }.random(random))
}

private fun hexColor(random: Random): String = "#" + random.nextInt(0x1000000).toString(16).padStart(6, '0')
