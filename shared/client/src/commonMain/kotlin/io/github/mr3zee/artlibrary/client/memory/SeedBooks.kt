package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.books.BookCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource

/**
 * A real edition. The ISBNs and the keys come from Open Library. The colors and the heights are typical
 * values and not measurements.
 */
internal class SeedBook(
    val isbn13: String,
    /** The key of the edition in Open Library. */
    val key: String,
    val title: String,
    val author: String,
    val pageCount: Int,
    val year: Int,
    val publisher: String,
    val heightMm: Int,
    vararg val colors: String,
) {
    fun toEdition() = BookEdition(
        id = "edition-$isbn13",
        title = title,
        authors = author.split(" & "),
        publisher = publisher,
        publishDate = year.toString(),
        pageCount = pageCount,
        language = "en",
        heightMm = heightMm,
        isbn13 = isbn13,
        cover = BookCover(
            key = "cover-$isbn13",
            coverUrl = "https://covers.openlibrary.org/b/isbn/$isbn13-L.jpg",
            width = 400,
            height = 600,
            dominantColors = colors.toList(),
        ),
        source = BookSource.OPEN_LIBRARY,
        sourceKey = key,
    )
}

/** The books in the library of the demo account. */
internal val seedLibraryBooks: List<SeedBook> = listOf(
    // Science fiction and fantasy.
    SeedBook("9780441172719", "OL59726263M", "Dune", "Frank Herbert", 896, 2020, "Ace", 191, "#c8692b", "#1d2b3a", "#f0d9a8"),
    SeedBook("9780441478125", "OL25800968M", "The Left Hand of Darkness", "Ursula K. Le Guin", 368, 1987, "Ace Books", 171, "#3f6f8c", "#d9e3e6"),
    SeedBook("9780553293357", "OL7825249M", "Foundation", "Isaac Asimov", 320, 1991, "Spectra", 175, "#22355e", "#c9a24a", "#8b1e2d"),
    SeedBook("9780553283686", "OL16710277M", "Hyperion", "Dan Simmons", 481, 1990, "Bantam Books", 175, "#6e3b2a", "#d8a657"),
    SeedBook("9780441569595", "OL1627167M", "Neuromancer", "William Gibson", 271, 1984, "Ace Books", 171, "#0f7a6c", "#11161c", "#d63f8a"),
    SeedBook("9780345391803", "OL52739325M", "The Hitchhiker's Guide to the Galaxy", "Douglas Adams", 224, 1995, "Ballantine Books", 174, "#1b1f4a", "#5fb04a", "#f2c230"),
    SeedBook("9780547928227", "OL33891995M", "The Hobbit", "J.R.R. Tolkien", 300, 2012, "Mariner Books", 203, "#2f5d3a", "#c8a03c", "#7a1f1c"),
    SeedBook("9780261103573", "OL32559371M", "The Fellowship of the Ring", "J.R.R. Tolkien", 407, 2011, "HarperCollins Publishers", 198, "#16181b", "#b8902f", "#8f1d1d"),
    SeedBook("9780060853983", "OL7283145M", "Good Omens", "Terry Pratchett & Neil Gaiman", 432, 2006, "HarperTorch", 171, "#f1efe8", "#1a1a1a", "#b3202a"),
    SeedBook("9780380789030", "OL25632682M", "American Gods", "Neil Gaiman", 608, 2005, "HarperTorch", 171, "#26324a", "#d9b45b"),
    SeedBook("9780765382030", "OL63118918M", "The Three-Body Problem", "Cixin Liu", 400, 2016, "Tor Books", 210, "#0c2a3f", "#3fa0b5", "#e8e2cf"),
    SeedBook("9780804139021", "OL32815550M", "The Martian", "Andy Weir", 369, 2014, "Crown Publishers", 241, "#d4622a", "#f3c08a", "#4a2015"),

    // Classics.
    SeedBook("9780141439518", "OL37076991M", "Pride and Prejudice", "Jane Austen", 435, 2003, "Penguin Books", 198, "#8a5a6b", "#e8d8c3", "#14110f"),
    SeedBook("9780141439556", "OL3700133M", "Wuthering Heights", "Emily Brontë", 353, 2003, "Penguin Books", 198, "#4b5a4a", "#a9b0a0", "#14110f"),
    SeedBook("9780142437247", "OL3704476M", "Moby-Dick", "Herman Melville", 720, 2003, "Penguin Books", 198, "#2c5673", "#dfe7e4", "#14110f"),
    SeedBook("9780451524935", "OL63235753M", "1984", "George Orwell", 328, 1961, "New American Library", 191, "#b5232a", "#101010", "#e9e2d2"),
    SeedBook("9780060850524", "OL40234251M", "Brave New World", "Aldous Huxley", 281, 2006, "Harper Perennial", 203, "#2aa3b8", "#f4f4ee", "#e2572b"),
    SeedBook("9780061120084", "OL9242848M", "To Kill a Mockingbird", "Harper Lee", 323, 2006, "Harper Perennial Modern Classics", 203, "#7b2f26", "#2f3b24", "#e0c58e"),
    SeedBook("9780060883287", "OL22752164M", "One Hundred Years of Solitude", "Gabriel García Márquez", 417, 2006, "Harper Perennial Modern Classics", 203, "#3b7a3f", "#e6b72e", "#c23b2a"),
    SeedBook("9780679720201", "OL41520142M", "The Stranger", "Albert Camus", 123, 1989, "Vintage International", 203, "#e9e4d6", "#1d1d1d"),
    SeedBook("9780374528379", "OL30521039M", "The Brothers Karamazov", "Fyodor Dostoevsky", 796, 2002, "Farrar, Straus and Giroux", 210, "#5a1f24", "#cdb486"),
    SeedBook("9780143035008", "OL7361482M", "Anna Karenina", "Leo Tolstoy", 838, 2004, "Penguin", 213, "#b98aa0", "#5a6b4c", "#f0e6dc"),
    SeedBook("9780141180144", "OL26461933M", "The Master and Margarita", "Mikhail Bulgakov", 411, 2017, "Penguin Books", 198, "#1a1a1d", "#c7332d", "#d9d2c1"),
    SeedBook("9780156001311", "OL1089713M", "The Name of the Rose", "Umberto Eco", 536, 1994, "Harcourt Brace", 203, "#7d6a45", "#3a2a1c", "#a83a2c"),
    SeedBook("9780156453806", "OL16827152M", "Invisible Cities", "Italo Calvino", 165, 1974, "Harcourt Brace Jovanovich", 203, "#d8c9a6", "#5c7f91"),
    SeedBook("9781590171998", "OL20190435M", "Stoner", "John Williams", 278, 2006, "New York Review Books", 203, "#6d5640", "#c9b99b"),

    // Ideas.
    SeedBook("9780553380163", "OL51162205M", "A Brief History of Time", "Stephen Hawking", 212, 1998, "Bantam Books", 229, "#161f3d", "#8a6fb0", "#e9e9f2"),
    SeedBook("9780345539434", "OL26607901M", "Cosmos", "Carl Sagan", 432, 2013, "Ballantine Books", 203, "#10131f", "#4b5fa8", "#e4a14f"),
    SeedBook("9780374533557", "OL26208390M", "Thinking, Fast and Slow", "Daniel Kahneman", 499, 2013, "Farrar, Straus and Giroux", 210, "#f2f0ea", "#c9b037", "#2a2a2a"),
    SeedBook("9780062316097", "OL28440487M", "Sapiens", "Yuval Noah Harari", 464, 2015, "Harper", 235, "#efe9dc", "#b8322a", "#2b2b2b"),
    SeedBook("9780393354324", "OL27413716M", "Guns, Germs, and Steel", "Jared Diamond", 528, 2017, "W. W. Norton & Company", 211, "#a3472c", "#e2c27a", "#2f2a26"),
    SeedBook("9780465050659", "OL25726927M", "The Design of Everyday Things", "Donald A. Norman", 368, 2013, "Basic Books", 210, "#f0c419", "#c4342b", "#fbfaf5"),
    SeedBook("9780465026562", "OL26435358M", "Gödel, Escher, Bach", "Douglas R. Hofstadter", 824, 1999, "Basic Books", 235, "#3a3f45", "#c79a52", "#8c2f2a"),
    SeedBook("9780140449334", "OL62588651M", "Meditations", "Marcus Aurelius", 254, 2006, "Penguin Books", 198, "#7f8f95", "#d9d4c6", "#14110f"),

    // The cart.
    SeedBook("9781400079278", "OL24196633M", "Kafka on the Shore", "Haruki Murakami", 480, 2006, "Vintage", 203, "#d9482f", "#f3ead7", "#1f3a4d"),
    SeedBook("9780307387899", "OL22263727M", "The Road", "Cormac McCarthy", 287, 2006, "Vintage International", 203, "#1b1b1b", "#8d8d88"),
    SeedBook("9780385490818", "OL51647052M", "The Handmaid's Tale", "Margaret Atwood", 311, 1998, "Anchor Books", 203, "#a81e25", "#e7dcc5", "#243447"),
    SeedBook("9780316055437", "OL25434599M", "The Goldfinch", "Donna Tartt", 771, 2013, "Little, Brown and Company", 241, "#e8dfcb", "#c99a2e", "#3a3128"),
    SeedBook("9780156907392", "OL26608293M", "To the Lighthouse", "Virginia Woolf", 209, 1989, "Harcourt Brace Jovanovich", 203, "#4d7ea8", "#e9e3cf", "#d6a33b"),
    SeedBook("9780811216999", "OL32169648M", "Labyrinths", "Jorge Luis Borges", 256, 2007, "New Directions", 203, "#5b3f73", "#d7c8de"),
)

/** The books that the lookup and the search find, but that are not in the library of the demo account. */
internal val seedOtherBooks: List<SeedBook> = listOf(
    SeedBook("9780140328721", "OL7353617M", "Fantastic Mr. Fox", "Roald Dahl", 96, 1988, "Puffin", 197, "#e39a2d", "#7a3b1e", "#f7efda"),
    SeedBook("9780142410370", "OL32765147M", "Matilda", "Roald Dahl", 240, 2013, "Puffin", 197, "#e8c63a", "#2f6fa8", "#c63a35"),
    SeedBook("9780156012195", "OL25435833M", "The Little Prince", "Antoine de Saint-Exupéry", 96, 2000, "HMH Books for Young Readers", 203, "#f4f1e4", "#3f7fa6", "#e5b93c"),
    SeedBook("9780064404990", "OL27900766M", "The Lion, the Witch and the Wardrobe", "C. S. Lewis", 189, 1994, "HarperTrophy", 194, "#4a7fa0", "#d8b26a", "#7d2a22"),
    SeedBook("9780747532699", "OL25726767M", "Harry Potter and the Philosopher's Stone", "J. K. Rowling", 223, 1997, "Bloomsbury Publishing", 205, "#b7232c", "#e0b73c", "#2f5c86"),
    SeedBook("9780439023481", "OL61276815M", "The Hunger Games", "Suzanne Collins", 384, 2008, "Scholastic Inc.", 210, "#141414", "#c8962e"),
    SeedBook("9780141439471", "OL3701481M", "Frankenstein", "Mary Shelley", 273, 2003, "Penguin Books", 198, "#3c4a52", "#b9a98a", "#14110f"),
    SeedBook("9780141439846", "OL10416488M", "Dracula", "Bram Stoker", 466, 2003, "Penguin Books", 198, "#5e1b1f", "#a08d79", "#14110f"),
    SeedBook("9780141439570", "OL3701357M", "The Picture of Dorian Gray", "Oscar Wilde", 252, 2003, "Penguin Books", 198, "#6b5a3a", "#c7b48c", "#14110f"),
    SeedBook("9780140449136", "OL23140636M", "Crime and Punishment", "Fyodor Dostoevsky", 671, 2003, "Penguin", 198, "#545e66", "#b8b1a1", "#14110f"),
    SeedBook("9780140268867", "OL32897268M", "The Odyssey", "Homer", 541, 1996, "Viking", 213, "#2b6c9e", "#d99b4a", "#f1ead8"),
    SeedBook("9780140275360", "OL23245724M", "The Iliad", "Homer", 704, 1998, "Penguin Books", 213, "#a5372a", "#d9b06b", "#1f1a16"),
    SeedBook("9780385333849", "OL39221066M", "Slaughterhouse-Five", "Kurt Vonnegut", 288, 1999, "Delta Trade Paperbacks", 203, "#c5281f", "#f2d13c", "#151515"),
    SeedBook("9780345342966", "OL61248585M", "Fahrenheit 451", "Ray Bradbury", 190, 1991, "Del Rey", 174, "#d3421f", "#f0a32f", "#1c1a19"),
    SeedBook("9780143039433", "OL3432139M", "The Grapes of Wrath", "John Steinbeck", 464, 2006, "Penguin Books", 198, "#b08a4a", "#6b4a2c", "#e9dcb8"),
    SeedBook("9780684801223", "OL16825665M", "The Old Man and the Sea", "Ernest Hemingway", 127, 1995, "Simon & Schuster", 203, "#5f9db5", "#e7e2cf", "#2a4152"),
    SeedBook("9780141182803", "OL7358920M", "Ulysses", "James Joyce", 1040, 2000, "Penguin Books", 198, "#8fa7a0", "#dcd6c4", "#26302e"),
    SeedBook("9780812550702", "OL48210494M", "Ender's Game", "Orson Scott Card", 324, 2004, "Tor", 171, "#1f4f7d", "#d98a35", "#0e1722"),
    SeedBook("9780345404473", "OL22368998M", "Do Androids Dream of Electric Sheep?", "Philip K. Dick", 244, 1996, "Ballantine Books", 209, "#3b2f6b", "#d13d6a", "#e6d9c5"),
    SeedBook("9780156030083", "OL28677690M", "Flowers for Algernon", "Daniel Keyes", 311, 2004, "Harcourt", 203, "#e6d8b5", "#7b9b52", "#a34b35"),
)
