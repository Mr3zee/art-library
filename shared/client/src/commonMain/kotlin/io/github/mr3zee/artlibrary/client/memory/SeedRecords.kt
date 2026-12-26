package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GameEdition
import io.github.mr3zee.artlibrary.domain.GamePart
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ManualRecord
import io.github.mr3zee.artlibrary.domain.OwnPlatform
import io.github.mr3zee.artlibrary.domain.RecordDetails
import io.github.mr3zee.artlibrary.domain.Season
import io.github.mr3zee.artlibrary.domain.clothPalette
import kotlin.time.Instant

// All titles, persons, and companies are invented.

/** Title, director, year, minutes. Then the original title and its language. */
private val films = """
    The Lamplighter's Ninth Ledger|Orsolya Venn|1931|74
    Salt for the Paper Whale|Tobiah Quillfeather|1938|81
    Eleven Umbrellas at Dunmarrow|Hesper Vantongeren|1944|92
    A Tram Named Gideon Moss|Ilario Pestrane|1947|88
    The Cartographer's Left Glove|Orsolya Venn|1951|101
    Moths over Ostrava Lane|Radomil Skarnik|1953|96|Můry nad Ostravnou|cs
    Sundial for a Night Porter|Edda Rosvik|1956|84
    Kettle Drum Harbor|Barnaby Oduya-Finch|1958|110
    The Beekeeper's Alibi Clock|Hesper Vantongeren|1960|99
    Un Hiver sans Boussole Rouge|Amarante Delcourville|1962|107|Un hiver sans boussole rouge|fr
    The Second Echo of Pell Mountain|Barnaby Oduya-Finch|1964|133
    Teacups in Zero Weather|Yorick Malabranche|1966|90
    Стеклянный трамвай|Лукерья Заозёрная|1968|115|Стеклянный трамвай|ru
    Goodnight, Velvet Tractor|Wilhelmina Craddockson|1970|79
    The Orchard That Owed Money|Ilario Pestrane|1972|124
    Nine Knots of Marrowby|Edda Rosvik|1974|118
    Lighthouse Without a Tuesday|Yorick Malabranche|1975|95
    Pigeon Ambassador|Cosimo Hallendorf|1977|87
    The Quiet Arithmetic of Foxgloves|Wilhelmina Craddockson|1979|141
    硝子の郵便船|Hanae Tsukuyomori|1981|103|硝子の郵便船|ja
    Rust Opera at Kilometer Forty|Cosimo Hallendorf|1983|97
    My Uncle, the Weathervane|Philippa Ngaruwahine-Stroud|1985|93
    Concrete Swans of Vyborne|Radomil Skarnik|1986|112
    The Elevator Has Opinions|Dashiell Umberwick|1988|89
    Marzipan Barricade|Amarante Delcourville|1990|105
    Postcards to a Submerged Piano|Hanae Tsukuyomori|1992|128
    Half a Lantern for Mirabel Stoat|Philippa Ngaruwahine-Stroud|1994|100
    The Accordion Heist of Lower Brill|Dashiell Umberwick|1996|117
    Ångström and the Sleeping Ferry|Sölvi Tjarnarkot|1998|98|Ångström och den sovande färjan|sv
    Thunder Is a Slow Translator|Nkiruka Abernethy-Osei|2001|136
    Velocity of Marmalade|Dashiell Umberwick|2003|91
    A Short History of the Long Corridor in the East Wing of the Museum of Unfinished Bridges|Nkiruka Abernethy-Osei|2006|163
    The Moon Pays in Coins|Sölvi Tjarnarkot|2008|109
    Seventeen Doors, One Umbrella|Leocadia Brandywhistle|2011|102
    Paper Tigers Need Glue|Leocadia Brandywhistle|2013|94
    El faro que contaba ovejas|Ximena Arroyuelo-Paz|2015|120|El faro que contaba ovejas|es
    Snowplow Sonata No. 6|Ferris Okonjo-Lindqvist|2018|113
    The Understudy's Understudy|Ximena Arroyuelo-Paz|2020|106
    Borrowed Thunder, Returned|Ferris Okonjo-Lindqvist|2023|129
    Untitled Hedgehog Project|Ferris Okonjo-Lindqvist||
""".rows()

/** Title, creator, year, number of seasons. */
private val series = """
    The Ferrymen of Quillon Reach|Maudlin Ashgrove-Tey|2019|1
    Department of Lost Ladders|Ignatius Bellweather-Oke|2016|2
    Copper Hollow Night Shift|Maudlin Ashgrove-Tey|2013|3
    Seven Clerks and a Volcano|Rosalind Pumphrey-Adeyemi|2010|4
    The Turnip Commission|Ignatius Bellweather-Oke|2008|5
    Brass Weather|Severin Klokkengard|2005|6
    Aunt Philomena Investigates Fog|Rosalind Pumphrey-Adeyemi|2001|8
    Station Marrow-Six|Severin Klokkengard|1997|10
    The Long Tea Interval|Octavia Drumgoolde|1990|13
    Harbor Vet, Upper Skelling|Octavia Drumgoolde|1984|16
    The Bramblewick Almanac Hour|Thaddeus Mwangi-Frost|1979|20
    Pudding Lane Regional Hospital|Thaddeus Mwangi-Frost|1963|40
""".rows()

/** Title, developer, publisher, year, codes of the platforms. `*` is an edition without a box, and `!` is a big box. */
private val games = """
    Turnstile Moth|Bent Spoon Arithmetic|Nine Kettles|1986|NES
    Gravel Prince|Bent Spoon Arithmetic|Nine Kettles|1988|NES GB
    Owl Dentist|Lopsided Heron Works|Nine Kettles|1990|GB
    Sir Biscuit's Tax Return|Lopsided Heron Works|Ottoman Pigeon|1991|SNES
    Mildew Kart Regatta|Marble Yeti|Ottoman Pigeon|1993|SNES
    The Clockwork Turnip|Marble Yeti|Ottoman Pigeon|1994|PC! SNES
    Escape from Lake Cardigan|Tin Walrus Syndicate|Ottoman Pigeon|1995|PC!
    Baron Wobble's Gravity Farm|Tin Walrus Syndicate|Umbral Teapot|1996|PS1 PC!
    Nocturne for Eleven Forklifts|Bent Spoon Arithmetic|Umbral Teapot|1997|PS1
    Penguin Notary|Marble Yeti|Umbral Teapot|1997|N64
    Moss Racer Deluxe|Marble Yeti|Umbral Teapot|1998|N64 GBC
    Tiny Mayor, Big Hat|Lopsided Heron Works|Nine Kettles|1999|GBC
    Lantern Smuggler|Velvet Anvil Club|Umbral Teapot|1999|PS1 PC!
    The Ninth Umbrella Stand|Velvet Anvil Club|Umbral Teapot|2000|PS2 PC!
    Cathedral of Spoons|Velvet Anvil Club|Sleepy Comet|2001|PS2 X GC
    Yak Diplomacy|Tin Walrus Syndicate|Sleepy Comet|2002|X PC
    Pocket Glacier|Lopsided Heron Works|Nine Kettles|2002|GBA
    Gutter Ballet Academy|Marble Yeti|Sleepy Comet|2003|GC PS2
    Hex & Marmalade|Lopsided Heron Works|Nine Kettles|2003|GBA
    Submarine Librarian|Paper Badger|Sleepy Comet|2004|X PS2 PC
    Doctor Pebble's Moving Castle Insurance|Paper Badger|Sleepy Comet|2005|DS
    Bees Versus Bureaucracy|Paper Badger|Quarrelsome Fig|2006|DS
    Falconer 88|Hollow Trombone|Quarrelsome Fig|2006|PSP
    Rhubarb Uprising|Hollow Trombone|Quarrelsome Fig|2007|WII
    Asphalt Choir|Velvet Anvil Club|Quarrelsome Fig|2007|X360 PS3
    The Weight of Teaspoons|Velvet Anvil Club|Quarrelsome Fig|2008|X360 PS3 PC
    Bowling for Archdukes|Marble Yeti|Quarrelsome Fig|2009|WII
    Sandcastle Litigation|Hollow Trombone|Quarrelsome Fig|2009|PSP
    Nebula Janitors|Crooked Lighthouse Nine|Quarrelsome Fig|2010|X360 PC
    Ashes of the Tangerine Empire|Crooked Lighthouse Nine|Mumbling Oak|2011|PS3 X360 PC
    Origami Siege|Paper Badger|Mumbling Oak|2012|3DS
    Mister Fog Delivers|Hollow Trombone|Mumbling Oak|2012|PSV
    Kraken Etiquette|Marble Yeti|Mumbling Oak|2013|WIIU
    Stilt Village|Crooked Lighthouse Nine|Mumbling Oak|2013|IOS* GPL*
    Wardens of the Beige Citadel|Velvet Anvil Club|Mumbling Oak|2014|PS4 X1 PC*
    Cactus Hotel Manager|Paper Badger|Mumbling Oak|2014|PSV 3DS
    A Goat Named Protocol|Damp Meteor|Damp Meteor|2015|PC*
    Thirteen Thousand Buttons|Damp Meteor|Damp Meteor|2015|IOS*
    Iron Marmot|Crooked Lighthouse Nine|Mumbling Oak|2016|PS4 X1
    Knitwear of the Damned|Sideways Pelican|Damp Meteor|2016|PC* PS4*
    Hollow Teacup Saga|Sideways Pelican|Damp Meteor|2017|NS PC*
    Quarry of Whispering Goats|Crooked Lighthouse Nine|Grand Lentil|2017|PS4 X1 PC
    Cloud Accountant|Damp Meteor|Damp Meteor|2018|GPL*
    Lighthouse Kitchen Panic|Sideways Pelican|Grand Lentil|2018|NS
    The Last Zeppelin Barber|Velvet Anvil Club|Grand Lentil|2019|PS4 X1 PC*
    Rook, Bishop, Badger|Sideways Pelican|Grand Lentil|2019|NS IOS*
    Permafrost Disco|Crooked Lighthouse Nine|Grand Lentil|2020|PS5 XS PS4 X1
    Moonlit Plumbing Company|Sideways Pelican|Grand Lentil|2020|NS
    Vesper & the Vending Machine|Damp Meteor|Grand Lentil|2021|PS5 PC*
    Forty Winks to Midnight Quay|Velvet Anvil Club|Grand Lentil|2021|XS* PC*
    Tundra Postmaster|Sideways Pelican|Yawning Harp|2022|NS PS5
    Saffron Mecha Choirboys|Crooked Lighthouse Nine|Yawning Harp|2022|PS5 XS
    The Unreasonable Gardener|Damp Meteor|Yawning Harp|2023|PC*
    Marrowlight|Velvet Anvil Club|Yawning Harp|2023|PS5 XS PC*
    Duchess of Potholes|Sideways Pelican|Yawning Harp|2024|NS
    Glass Badger Tactics|Paper Badger|Yawning Harp|2025|NS2
    Orbital Haberdashery|Crooked Lighthouse Nine|Yawning Harp|2025|NS2 PS5 XS PC*
    Captain Yeast|Tin Walrus Syndicate|Ottoman Pigeon|1989|OTHER!
    Swamp Typist|Tin Walrus Syndicate|Ottoman Pigeon|1990|OTHER! PC!
    Untitled Walrus Game|Tin Walrus Syndicate|||
""".rows()

private fun String.rows(): List<List<String>> = trimIndent().lines().map { it.split('|') }

private fun String.ifWritten(): String? = ifEmpty { null }

private val demoFilms = films.map { row ->
    val (title, director, year, minutes) = row
    ManualRecord(
        title, row.getOrNull(4), row.getOrNull(5), year.toIntOrNull(), RecordDetails.Film(listOf(director), minutes.toIntOrNull()),
    )
}

private val demoSeries = series.mapIndexed { index, (title, creator, year, count) ->
    val seasons = (1..count.toInt()).map { Season(it, episodes = 6 + (it * 5 + index) % 17, year = year.toInt() + it - 1) }
    // Every third series has specials. The one with 40 seasons has none, so it fills two cases.
    val specials = listOf(Season(0, "Specials", episodes = 2 + index)).filter { index % 3 == 2 && seasons.size < 40 }
    ManualRecord(title, year = year.toInt(), details = RecordDetails.Series(listOf(creator), specials + seasons))
}

private val demoGames = games.mapIndexed { index, (title, developer, publisher, year, codes) ->
    ManualRecord(
        title,
        year = year.toIntOrNull(),
        details = RecordDetails.Game(
            developers = listOf(developer),
            publishers = listOfNotNull(publisher.ifWritten()),
            editions = codes.split(' ').filter { it.isNotEmpty() }.map(::edition),
            parts = if (index % 10 == 5) listOf(GamePart("$title: The Second Helping", GamePartKind.EXPANSION), GamePart("Hat Pack", GamePartKind.DLC))
            else emptyList(),
        ),
    )
}

private fun edition(text: String): GameEdition {
    val code = text.trimEnd('*', '!')
    val platform = GamePlatform.entries.find { it.code == code } ?: GamePlatform.OTHER
    val case = when (text.last()) {
        '*' -> GameCase.DIGITAL
        '!' -> GameCase.BIG_BOX
        else -> platform.usualCase
    }
    return GameEdition(platform, case, if (platform == GamePlatform.OTHER) OwnPlatform("Quibble 64", "QUI") else null)
}

/** The records are visible to all accounts, as the ones from a source. The IDs are always the same. */
internal fun MemoryState.addDemoRecords() {
    for ((kind, demo) in listOf("film" to demoFilms, "series" to demoSeries, "game" to demoGames)) {
        for ((index, data) in demo.withIndex()) {
            val id = "$kind-${index + 1}"
            val colors = listOf(0, 5).map { clothPalette[(index * 7 + it) % clothPalette.size].toString() }
            val cover = RecordCover("cover-$id", generatedCoverUrl(colors), 400, 600, colors)
            records[id] = StoredRecord(id, data, cover, createdBy = null, createdAt = Instant.DISTANT_PAST)
        }
    }
}
