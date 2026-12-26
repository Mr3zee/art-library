# Visual audit of the world elements

Each element of the rooms gets a check of its look and of all its motions, alone and by day and at night. `web/catalog/elements.ts` has the list.
`pnpm catalog:shoot` and `pnpm catalog:page` in `web/` make the pictures and the page, see "The catalog of the elements" in
[architecture.md](architecture.md). The page reads this file.

## The same in many elements

One change of a shared material or of a shared motion can repair many rows. After it, remove the repaired elements from the list, and set their rows to `Fixed, to check again`.

| Fault | What it looks like | Elements |
|---|---|---|
| Paper is a flat fill | No sheet has a thickness, a cut edge, or fibers. The noise in the paper has square blocks, clear by night. | `books-drawers`, `books-cart-sign`, `books-duster`, `books-old-labels`, `books-crate`, `films-drawers`, `films-spare-label`, `films-old-labels`, `can-lid`, `can-card`, `can-friends-label`, `desk-reader-card`, `desk-key-tag`, `friends-card`, `friends-empty-card` |
| Papers have no holes for what holds them | The strings, the cords, and the hooks end at the edge of the paper or on a black disc. | `books-old-labels`, `films-spare-label`, `films-old-labels`, `film-seasons` |
| Round things have corners | The outline is a polygon at the size of the product or a little larger. | `films-label`, `films-way-sign`, `can-thicknesses`, `can-row`, `can-front`, `can-open`, `can-reel`, `paper-ink-pad`, `desk`, `desk-bell`, `desk-key-tag` |
| Shadows have saw teeth | The edge of the shadow of a thin thing has steps, lumps, or blocks. | `books-cart`, `books-cart-sign`, `books-lamp`, `books-bell`, `books-duster`, `books-crate`, `books-column`, `films-trolley-lever`, `films-duster`, `films-spare-label`, `films-floor`, `paper-old-labels` |
| Things don't touch what carries them | A gap shows between a thing and its cord, its pin, or its axle. | `films-lamp`, `films-crate`, `can-front`, `can-reel`, `desk-bell` |
| Motions start too fast, or a thing pops in | The thing is half of the way in the second of ten pictures, or it grows from a small flat picture. | `books-lever`, `can-friends-label`, `film-catalog`, `paper-find-card`, `desk-reader-card` |
| The grain of the wood repeats | The same short dark dashes are on each piece of furniture, as if stamped. | `books-bookcase`, `books-boards`, `books-doors`, `books-drawers`, `films-cabinet`, `films-trolley`, `desk`, `desk-drawer`, `desk-keeper-side` |
| Ribbons are flat bars | The ribbon has no fold over the edge, no bend, and no gloss of silk. | `can-front`, `paper-ribbon-card` |
| Metal without a reflection | The brass or the steel is one flat color, or it has the texture of another material. | `films-way-sign`, `can-standing`, `can-open`, `can-reel` |
| Nothing answers the pointer | The drawers, the crate, the levers, the ring, and the dusters move a little under the pointer. These things stay as they are, in the product too. | `books-lamp`, `books-bell`, `desk-bell`, `desk-key` |
| To ask: is the night too dark? | The stand has exactly the night of the room. With it, dark things lose their form, and red ink is almost black. The stakeholder approved this night in an earlier round. | `books-bookcase`, `books-doors`, `books-lever`, `books-cart`, `books-cart-lever`, `books-bell`, `books-crate`, `books-wall`, `books-floor`, `films-cabinet`, `films-label`, `films-spare-label`, `films-floor`, `can-standing`, `film-seasons`, `games-cabinet`, `paper-library-card`, `paper-ink-pad`, `paper-ribbon-card`, `paper-hand-card`, `friends-clasp-slip` |

## The states

| State | Meaning |
|---|---|
| Not checked | Nobody looked at all its states and motions from near yet. |
| Findings open | The element has findings that nobody fixed. |
| Fixed, to check again | All findings are fixed, and the independent critic didn't look again yet. |
| Passed | The independent critic and the coordinator found nothing more. |
| Sent back by the stakeholder | The stakeholder looked at the element and wants a change. The finding has the words of the stakeholder. |

How to write a row:

- Write each finding short and concrete, and put a semicolon between two findings. A cell has no other semicolon and no vertical bar.
- A finding that starts with "To ask:" is a question for the stakeholder and no fault to fix.
- A finding names a size of text only with a measured value. The limit is 11 px in the usual window.
- "What changed" is the last finding that was fixed. "Commit" is the commit of this change.
- The rows have the order of the list. A test compares the IDs and the names.

## The elements

| ID | Name | State | Findings | What changed | Commit |
|---|---|---|---|---|---|
| `books-bookcase` | Bookcase | Findings open | The grain repeats the same short dark streaks on each board; To ask: by night, the inside is pure black, and the form is lost | The base has closed ends | `5688d7ef` |
| `books-boards` | Shelf boards | Findings open | The grain repeats on each board; The new label at the lower shelf comes half cut from behind the base | No strip shows above the base or below the top in the motion | `5688d7ef` |
| `books-doors` | Doors in front of the free space of a bay | Findings open | The grain is short dark dashes that look stamped; To ask: by night, the doors are black | The knobs stand on brass rosettes, and the doors have a real gap | `5688d7ef` |
| `books-label` | Brass label holder on the shelf | Findings open | The words are blurred, because their picture is too small for this size | The frame throws a soft shadow on the paper | `da9c2e97` |
| `books-lever` | Brass lever on the side of the bookcase | Findings open | The white spot on the plate is hard; The pull starts fast; To ask: by night, the lever is black | The chain runs around two wheels and moves with the gear | `94f9d5b8` |
| `books-drawers` | Card catalog drawers | Findings open | The index cards are plain slabs without lines; The grain is the same short dark dashes on each drawer | | |
| `books-cart` | Library cart of the wishlist | Findings open | The shadows of the thin rails have lumps; To ask: by night, only a black grid shows | The slats end in their posts, and each shelf has three planks | `5688d7ef` |
| `books-cart-sign` | Standing sign on the cart | Findings open | The paper is one flat fill; By night, the sign with a reason is pale gray, and the one with the name is dark blue; The shadow has saw teeth | The feet are turned brass | `0bdd800f` |
| `books-cart-lever` | Lever of the cart | Findings open | To ask: by night, the lever is black on black | The scale has its first and its last number, and the chain runs around its wheels | `94f9d5b8` |
| `books-lamp` | Hanging lamp | Findings open | The edge of the shadow has lumps | The cord ends in its cap, and the bulb has a wire that cools through red | `de2c83b6` |
| `books-bell` | Brass bell on the wall | Findings open | The red hood is one flat color with a moire from the knitting; The shadow on the wall is a cloud of blocks; To ask: by night, the bell is black | The bell hangs on its arm, and the hood rolls down over it | `6c3f0b90` |
| `books-duster` | Feather duster on its hook | Findings open | The shadow is made of blocks; The head turns bright white under the lamp while it sweeps | Each feather is its own, and the tags hang on strings that fold out of the handle | `31029d5d` |
| `books-note` | Note on a pin in the wall | Fixed, to check again | | A sheet with an edge, a curl, and a shadow comes down from above, and the pin goes in | `da9c2e97` |
| `books-spare-label` | Spare label holders on the wall | Fixed, to check again | | The label starts from rest at its place and comes nearer | `da9c2e97` |
| `books-old-labels` | Ring with old labels on the wall | Findings open | The string ends behind the edge of the paper, and there is no hole | The ring comes to its pin in its full size, and the string loops around its wire | `de2c83b6` |
| `books-way-sign` | Signs to the other rooms | Findings open | The words and the arrow are flat gray and no enamel; By day, the sign is too dark for an invitation | The letters stay whole from the side, and the arrow is glass with a low light | `5688d7ef` |
| `books-crate` | Wooden crate on the floor | Findings open | The sheet has no thickness and no shadow; The shadow of the gaps has saw teeth; To ask: by night, the crate is a black block, and only the sheet is readable | The cord of the ring comes out of its hole, and the floor shuts with a small bounce | `de2c83b6` |
| `books-chair` | Reading chair | Fixed, to check again | | New leather with whole folds, a cushion with seams, round outlines, and a real open book | `955f04c3` |
| `books-column` | Column between two rooms | Findings open | The column is a plain box with a thin line on it, and its base is one step; The wood has almost no contrast; The rail on the floor is a flat black strip; The edge of the shadow on the floor has steps | | |
| `books-wall` | Wall with old paper and painted boards | Findings open | The ground between the leaves has soft square blocks; To ask: by night, only the light of the window shows the wall | The leaves meet on a stalk | `5688d7ef` |
| `books-floor` | Floor | Findings open | To ask: by night, the floor is almost pure black | The boards meet without a groove, and whole boards go around the opening | `fb5217bd` |
| `book-standing` | Book that stands | Fixed, to check again | | Boards with round edges, shoulders, and a joint, head bands, a silk ribbon that hangs by its own weight, and a paper sticker over the line of the spine, the keyboard moves the book out and draws only a thin line, "Has no space to turn" left the list, because such a book pushes others to the next board | `2759c16c` |
| `book-row` | Row of books with rating stickers | Fixed, to check again | | Silk ribbons over the head bands with a frayed end and a shadow, stickers of paper with round corners, one loose corner, and a shadow, wear is pale cloth at the edges, the side of a book has its weave, its joint, and a soft light | `2759c16c` |
| `book-lying` | Books that lie in a stack | Fixed, to check again | | Page ends between thin boards on each book, emoji in the colors of the system, and ribbons that come out of the pages and bend to the floor | `66b5963c` |
| `book-front` | Book with its cover to the front | Fixed, to check again | | A ribbon that folds over the edge of the board, round corners, boards with a thickness and a joint, and letters with smooth edges | `2759c16c` |
| `book-open` | Open book | Findings open | The name "Art Library" stands on an empty flat pocket; The numbers of the ratings are 10.9 px, below 11 px | The cover lies flat on the spine and keeps its color and its picture on its way, the pages go down into the fold and show their leaves, and a silk ribbon lies in the fold with its shadow | `8fcf9f05` |
| `films-cabinet` | Walnut cabinet | Findings open | To ask: by night, the inside is pure black | The catalog shows the cabinet with its drawers, the top edge is round, and the brass strip lies in a groove | `2f617513` |
| `films-label` | Embossed tape with the name of a shelf | Findings open | The dark plate lies in the metal without a lip or a line of shadow; The rounded corners have visible facets; By night, the reflection of the brushed metal is a jagged white spot at the left end; To ask: by night, the name is gray on black | | |
| `films-lever` | Loop of film on the side of the cabinet | Fixed, to check again | | The film is one glossy strip that bends around two bars, its frames move with it, and the enamel of the plate has no cloud | `ecd42285` |
| `films-drawers` | Card catalog drawers of the films | Findings open | From the side, the knob is two balls, one in the other; The shadow of the knob is a gray smudge | The fronts have brush marks and worn edges, each name lies in a brass holder, and the cards have their own heights, tones, and tabs | `2f617513` |
| `films-trolley` | Trolley of the wishlist | Findings open | The grain repeats the same short streaks | The shelves have closed ends, and the bar of the handle is straight | `2f617513` |
| `films-trolley-sign` | Sign on the trolley | Findings open | The feet are bright boxes with cut corners; The tape has no texture | The white bar beside the tape is gone | `2f617513` |
| `films-trolley-lever` | Lever of the trolley | Findings open | The shadow has saw teeth | The scale is a row of marks, and the brass clamps are closed rings with an arm to the plate | `3a6ea3b5` |
| `films-lamp` | Orange dome lamp | Findings open | The cord ends above the brass cap, and a gap shows, also in the motion; The inside of the shade is one flat pale yellow without a bulb; The light goes out within two pictures of the strip, like a switch and not like a wire that cools | | |
| `films-speaker` | Speaker for the sounds | Fixed, to check again | | Woven cloth, one strip of veneer around the corners without a joint, and a knob that answers the pointer | `a75fd56e` |
| `films-phone` | Telephone that calls the front desk | Fixed, to check again | | Smooth bakelite, a wheel with open holes, a real coil, a sign without the white strip, and a receiver that answers the pointer | `a75fd56e` |
| `films-duster` | Feather duster with a painted handle | Findings open | The shadow of the handle breaks into blocks | The handle has the lacquer of the other orange things | `2f617513` |
| `films-note` | Note on a pin in the wall of the films | Fixed, to check again | | A sheet with an edge, a curl, and a shadow comes down from above, and the turned pin holds it | `da9c2e97` |
| `films-spare-label` | Spare orange tapes on the wall | Findings open | The insert is a flat orange fill without the grain of paper, and its color is too loud for a tool; The string goes behind the metal without a hole or a knot; The shadow has steps; To ask: by night, the words are almost gone | | |
| `films-old-labels` | Ring with old tapes | Findings open | The string ends behind the edge of the tape, and there is no hole; The brass ring goes through the loop of the string | The tape shows all of its letters, with sharp edges | `2f617513` |
| `films-way-sign` | Sign back to the books | Findings open | The brass frame is one flat ochre without a reflection; The arrow is a cone with visible facets; From the side, the letters break into stripes, because two surfaces have the same depth; By day, the lamp doesn't reach the sign | | |
| `films-crate` | Painted crate on the floor | Findings open | The first line of the slip lies over the loop of the string | The slip counts cans and has the color of cardboard, the red lines are worn, and the metal corners lie on the wood | `2f617513` |
| `films-projector` | Projector beside the cabinet | Fixed, to check again | | The reels have wound film behind open holes, the base is hammered enamel with a chrome line, the cans have labels, and the lens is deep with coated glass | `ecd42285` |
| `films-wall` | Sand wall with arches | Fixed, to check again | | The arches overlap without cut pieces, and a row of them starts at the rail | `2f617513` |
| `films-floor` | Floor of the film room | Findings open | The light of the lamp ends in a hard edge with small waves; The part outside of the light is a pure dark blue without the color of the floor; The grooves between the boards are bright lines and not dark ones; To ask: by night, the floor is black | | |
| `can-standing` | Film can that stands | Findings open | The picture on the lid is a square with a hard edge on a round lid; The dark brass is flat brown; With the keyboard, a flat yellow veil lies over the can, and the words lose their contrast; In "Lies down", the can stands on its edge without weight; To ask: by night, the lid is pure black | | |
| `can-thicknesses` | Three thicknesses of a can | Findings open | Long titles end with "…", though space is free under the year; The outline of a can has 24 corners; The band ends in a hard line at the top and at the bottom; The left and the right side are pure black, also by day | | |
| `can-row` | Row of cans with rating stickers | Findings open | The outline of the cans has corners; The rating sticker has no edge and no shadow; The picture at the top fades into the title with a blur that looks like a mistake of the print; The picture on the lid has a hard square edge | | |
| `can-lying` | Cans that lie in a stack | Findings open | The year is cut into pieces: "00" with a part of "2000" above it, and "94" with a cut "1947"; A piece of the rating sticker shows a second time under "94"; Vertical seams show between the pieces of the band | | |
| `can-front` | Can with its lid to the front | Findings open | The rim has visible corners; The can doesn't lie in its stand, which is a thin frame of boxes; The paper label goes over the raised rings as if there were none; The ribbon is a flat rectangle; By night, a white sheet of light with noise covers the left part of the lid and ends in a straight line at the label | | |
| `can-open` | Open can | Findings open | The can shuts and flies back to its board with the complete inspection card on it, and the card shows on all sides of the can: "step" in "OpenCan.ts" starts the way back when "cover.value" is below 0.02, but "placeCard" hides the card only at exactly 0; The rim of the reel has visible corners; The leader comes out of a black hole with a jagged edge; The picture on the lid is a flat rectangle over the raised rings; The metal has no brush marks and no reflection of the room; The names of the formats are 10.7 px and the place of the show 10.9 px, below 11 px | | |
| `can-lid` | Lid of the open can | Findings open | The picture lies flat over the raised rings, without a bend, a thickness, or the grain of a print; From the side, the lid is a disc without a rim | | |
| `can-reel` | Reel in the open can | Findings open | The outline has 28 corners, visible at each size; The metal is one flat beige with sharp edges and no bevel, like cardboard; The film is a flat dark disc that doesn't touch the rim; The reel has no hub, no screws, and no print | | |
| `can-leader` | Film leader with the countdown strip | Findings open | Between the last number and the frames of the poster, the clear film is almost as dark as the wood behind it, so the strip seems to end there; The frames of the countdown are small: check the size of each number and of each place to press; The back edge of the film goes about 3 mm through the floor of the thinnest can; Not looked at: reduced motion, a new size of the window with the can open, the private note over the film | One ribbon of 35 mm film with a real edge and cut holes, four for each frame. It leaves the last turn of the reel, passes under the flange, and bends into the flat strip. Acetate that lets a little light through. The reel turns by the length of the film | `d138f729` |
| `can-card` | Print inspection card | Findings open | The card has sharp corners and no visible edge of paper; The paper clip is an oval ring and no bent wire, and it doesn't press the note; The names of the formats are 10.7 px, and "Not finished? Write why" and the place of the show are 10.9 px, below 11 px; By night, the note is blue and the card gray-green, as if they had two lights | | |
| `case-standing` | Travel case of a series | Not checked | | | |
| `case-folded` | Folded travel case on the trolley | Not checked | | | |
| `case-open` | Open travel case with the cans of the seasons | Not checked | | | |
| `case-strip` | Punch strip of the seasons | Not checked | | | |
| `series-card` | Card of a season and of the whole series | Not checked | | | |
| `film-seasons` | Season lines on the card of a series | Findings open | The crosses at the right stand above the lines of their rows; The hole is a flat black disc, and the cord goes over it and not through it; The two tabs are empty; To ask: by night, the red words are almost black | | |
| `can-friends-label` | Label for friends on the inspection card | Findings open | The label is a square without thickness or an edge of glue; The turn starts too fast: the label is on its edge in the second picture, and the last half almost stands still; By night, the paper has vertical streaks like wood | | |
| `film-catalog` | Catalog cards of the films | Findings open | One entry of the list has letters of two families; The card leaves the drawer as a small flat picture that only gets larger, and it doesn't come up between other cards | | |
| `games-cabinet` | Red steel cabinet | Findings open | The reflection on the doors is one thin wavy band of equal strength from edge to edge, so it looks like a smear and not like a window or a lamp; The faces around the band are one flat red; The end of each vent has two small white points; The lock has no shadow on the door; To ask: by night, the red is a brown black, and the side of the cabinet is pure black | | |
| `games-wall` | White wall with its skirting board | Findings open | Near, the roller paint is short flat dashes in rows and not round bumps; There is no line of shadow between the skirting board and the wall | | |
| `games-floor` | Floor of pale ash | Findings open | The boards are gray, without the warm tone of ash; The grooves between the boards are bright lines and not dark ones; The knots are the same small gray spot; The seams at the ends are short black slashes | | |
| `paper-library-card` | Library card in the pocket of the book | Findings open | To ask: by night, the red and the blue ink are both almost black | Paper with fibers, a ring with uneven ink, and words of 11 px | `da9c2e97` |
| `paper-entry` | New line on the library card | Findings open | The stamp is on the paper in one picture and away in the next one, so no pressure shows | The ink of a marker on the chosen date, a ring with uneven ink, and words of 11 px | `da9c2e97` |
| `paper-ink-pad` | Ink pad and rating stamp with its brass wheel | Findings open | The grooves of the handle are too deep, so it looks like clay; The lower end of the handle has visible corners; The teeth of the brass wheel are thick and simple; The streaks of the wood run across the round form; The pad is one flat red without wet spots; To ask: by night, the pad is a black shape | | |
| `paper-crossed-line` | Crossed-out line and the rubber | Findings open | The eraser is a small gray block | Strokes of a pen that end with the words, whole buttons, and words of 11 px | `da9c2e97` |
| `paper-private-note` | Private note | Findings open | The open note is larger than its folded form allows | The folds show by day, and the paper is almost white, so the night colors it like the other papers | `da9c2e97` |
| `paper-bookplate` | Bookplate on the title page | Findings open | In the turn, the back is gray for one picture and then cream | A sheet with an edge, and a turn with two equal halves | `da9c2e97` |
| `paper-format` | Format stamp on the title page | Findings open | The three stamps are very light, so they look like words of a form | The frames are thin whole lines of a stamp | `da9c2e97` |
| `paper-ribbon` | Ribbon bookmark of the book | Fixed, to check again | | Silk with a woven edge, soft bands of light, and a cut end that frays, over the head of the spine and down into the fold | `43bad655` |
| `paper-ribbon-card` | Ribbon card with the statuses | Findings open | The ends of the ribbon beside the names are flat; The ribbons are paler while the card moves, and they change their color when it stops; To ask: by night, all colors are black, so nobody can choose one | | |
| `paper-label-editor` | Paper label in the hand | Fixed, to check again | | Strings through holes with rings, the ink of a marker, and a label that comes nearer with its words | `da9c2e97` |
| `paper-targets` | List of shelves to choose from | Findings open | No sign shows where each shelf is | Strings through holes with rings, and paper with fibers | `da9c2e97` |
| `paper-old-labels` | Old labels in the hand | Findings open | The shadow of the ring has steps | Strings with knots through holes, and the tag keeps its words while the halves fall | `da9c2e97` |
| `paper-crate-strip` | Strip of paper at the crate | Fixed, to check again | | One left edge, two lines of a pen for the focus, red ink only for the final step, and paper with fibers | `da9c2e97` |
| `paper-problem-slip` | Paper slip with a problem | Fixed, to check again | | Paper with fibers and a cut edge | `da9c2e97` |
| `paper-find-card` | Index card: find a book | Findings open | In the motion, the card is a small flat picture that grows out of the drawer | Each found card has its shadow on the next one | `d24be600` |
| `paper-hand-card` | Index card: write a book by hand | Findings open | The print stays up to the edge in the turn, and the back has no tone of its own; To ask: by night, the red words are almost black | A ring of strong paper around the hole, and corners in pencil for the picture | `da9c2e97` |
| `paper-list-card` | Index card: a list of ISBNs | Findings open | The two boxes at the lower edge are pale brown on cream, with weak contrast | A ring of strong paper around the hole | `da9c2e97` |
| `desk` | Front desk | Findings open | The front is a wall of planks with large repeated grain, without legs, a molding, or a shadow of the top; The slot is a thin line along the complete top; The ink bottle and its lid have visible corners; The bottle is a dull black without glass | | |
| `desk-drawer` | Drawer of the desk with the bell, the felt cap, and the brass slide | Findings open | The felt is almost pure black and flat; The sheet with the labels stands in the drawer, and nothing holds it; The knob is two balls, one in the other; The grain of the front has another size than the one of the desk | | |
| `desk-reader-card` | Reader's card in the slot of the desk | Findings open | The slot isn't visible: the card ends at a thin line; There is no shadow between the card and the one behind it; The change to "New reader" has a hard jump in the second picture | | |
| `desk-bell` | Bell on the bookcase with the card "Front desk" | Findings open | The outlines of the dome, the knob, and the base have visible corners; The dome floats over the base, and no axle is in the gap; The words "Front desk" have rough, blurred outlines; The two sides of the folded card don't meet at the bottom | | |
| `desk-key` | Brass key on its hook and felt board | Findings open | Under the pointer, nothing on the board moves; Near, the felt is a regular grid of thin lines without fibers | | |
| `desk-key-tag` | Paper tag of the brass key | Findings open | The hole has visible corners; The paper is a flat fill without fibers; "Look at the proxy" and "Key refused" have the same red frame as "No copy of the key", so the frame doesn't show what is urgent | | |
| `desk-keeper-side` | Keeper's side of the desk with the second key board | Findings open | On the walk, the key stands upright in the air and turns its thin edge to the reader, so it is only a stick without a hand; The same knot repeats on the front of the desk | | |
| `friends-rack` | Brass rack with the chute for the letters | Fixed, to check again | | Round wires with bends and solder at each joint, a pressed brass sheet, and turned feet that reach the wall | `afd658dd` |
| `friends-letters` | Letters in the brass rack | Fixed, to check again | | Each envelope has its own flap with a round end and a shadow, and a letter falls and lands with its weight | `afd658dd` |
| `friends-address-book` | Address book in the brass rack | Fixed, to check again | | Pages, a spine that bends, a label with a printed frame, finer cloth, a deeper orange, and a flight that grows evenly | `21bc6c4e` |
| `friends-pages` | Pages of the address book with the cards of friends | Fixed, to check again | | Paper corners, a curve at the fold, a leaf that bends and lands, and one leaf for each press | `21bc6c4e` |
| `friends-sharing` | Card "What friends see" | Fixed, to check again | | A rubber takes the tick away, the sentence stays at its place, and the small print is as dark as the other words | `21bc6c4e` |
| `friends-pocket` | Pocket with the calling cards | Fixed, to check again | | A pocket of strong paper with a hem, a cut for the thumb, and three blank cards in it | `21bc6c4e` |
| `friends-calling-card` | Calling card | Findings open | The second side is almost empty | A sheet with an edge slides out of the pocket in its real size | `da9c2e97` |
| `friends-card` | Card of a friend | Findings open | The card is a plain rectangle without an edge, a print, or a mark of the friend | The card slides out of its pocket in its real size | `da9c2e97` |
| `friends-empty-card` | Empty card for a new friend | Findings open | The middle of the card is a large empty area | A line of the pen marks the field | `da9c2e97` |
| `friends-letter` | Friend request | Fixed, to check again | | A lined envelope with a cut edge and a flap that bends, and two rows of two words | `338b64cd` |
| `friends-clasp-slip` | Slip at the closed clasp | Findings open | To ask: by night, "Try again" is almost black | Paper with fibers and a cut edge | `da9c2e97` |
| `visit-door` | Wide sliding door | Fixed, to check again | | The rail comes down on its arms, each panel is another board, the bolt is closed, the edge is thicker, and all things throw a shadow | `e79b8eed` |
| `visit-door-note` | Card and note on the door | Fixed, to check again | | Two lines of a pen mark the focus | `da9c2e97` |
| `visit-name-card` | Folded card with the name of the friend | Fixed, to check again | | One sheet with a round fold, fibers, and typewriter letters | `66b5963c` |
| `shutter-slats` | Shutter of oak slats | Findings open | The grain goes on over the gaps between the slats; The handle is flat; The slats go out of the picture as one flat picture and don't bend at the top | | |
| `shutter-curtain` | Curtain of velvet | Findings open | The folds don't move when the curtain goes up, only the lower edge does; The line of the title breaks over the folds, but the letters don't | | |
| `no-card` | Page for a browser without a graphics card | Findings open | The page is a web page: a flat cream ground and a card with a thin line, and nothing of the room is in it; The lines between the browsers have two colors | | |
| `mirror` | Lists of the library without the 3D room | Findings open | The page is bare text of a web page: no margin at the right, no columns, and no thing of the library | | |
