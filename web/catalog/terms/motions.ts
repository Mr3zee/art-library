import type { Term } from './term.ts'

const COMING: readonly Term[] = [
  { name: 'Comes', also: ['comes in', 'comes to the reader'], text: 'A paper or a thing moves from its place, or from the edge of the window, to its place in front of you.', shownIn: ['paper-crate-strip', 'paper-problem-slip', 'paper-label-editor', 'books-note'], picture: { state: 'About one book' } },
  { name: 'Goes back', also: ['goes away', 'leaves'], text: 'The opposite of "Comes": the paper or the thing returns to the place where it came from.', shownIn: ['paper-crate-strip', 'friends-address-book', 'paper-label-editor'] },
  { name: 'Comes out and opens', also: ['opening of a book', 'pulled from the shelf'], text: 'A book, a can, or a case leaves its board, comes to you, and opens. Press a thing on a shelf to see it.', shownIn: ['book-open', 'can-open', 'case-open'] },
  { name: 'Shuts and goes back', also: ['closing of a book'], text: 'The open book, can, or case closes and returns to its place on the board. Press the room beside it to see it.', shownIn: ['book-open', 'can-open', 'case-open'] },
  { name: 'Unfolds', also: ['folds', 'fold'], text: 'A sheet with a fold opens to its full size. It folds before it goes back.', shownIn: ['paper-private-note'], picture: { state: 'Unfolded and empty' } },
  { name: 'Turns over', also: ['turn over'], text: 'A sign, a tag, or a label shows its other side. The other side has the other choice, or the reason why something isn\'t possible.', shownIn: ['paper-bookplate', 'can-friends-label', 'books-way-sign', 'books-wheel-sign', 'films-wheel-sign'], picture: { of: 'books-wheel-sign', state: 'With the reason of a refusal' } },
  { name: 'Page turns', also: ['turn of a page'], text: 'A page of the address book moves over to show the next one. Press a letter at the edge to see it.', shownIn: ['friends-pages'] },
]

const ON_THE_SHELVES: readonly Term[] = [
  { name: 'Shelves travel', also: ['scroll', 'shelves scroll', 'travel'], text: 'All boards of the bookcase or of the film cabinet move up or down together, and they stop at a whole board. Pull the lever, turn the mouse wheel, or swipe.', shownIn: ['books-boards', 'films-lever'] },
  { name: 'Wheel turns', also: ['trays turn'], text: 'The trays of the reading wheel go around the axle and stay level. The wheel starts and stops softly, and it stops only when two whole trays stand in front.', shownIn: ['books-wheel', 'books-wheel-crank', 'films-wheel', 'films-wheel-crank'] },
  { name: 'Far jump', also: ['long travel', 'jump to a far shelf'], text: 'A travel over many boards at once. The boards between go by fast.', shownIn: ['books-boards'] },
  { name: 'Turns on its board', also: ['turned', 'way of standing'], text: 'A book or a can changes how it stands: upright, flat in a stack, or with its front to the room. Right-click it.', shownIn: ['book-standing', 'book-front', 'can-standing', 'case-standing'], picture: { of: 'book-front', state: 'With a picture' } },
  { name: 'Pushes to the next board', also: ['push', 'makes room'], text: 'You put a book on a full board, and the last books of this board move to the next one.', shownIn: ['book-standing', 'book-lying'] },
  { name: 'In the hand', also: ['held', 'dragged', 'drag'], text: 'You hold a thing with the pointer, and it follows the pointer until you let it go.', shownIn: ['books-duster', 'books-label'], picture: { of: 'books-duster', state: 'In the hand, with the paper tags' } },
  { name: 'Refused', also: ['refusal', 'comes back'], text: 'A place can\'t take the thing that you drop on it. The thing returns to its board, and a sign shows the reason.', shownIn: ['books-wheel', 'books-wheel-sign', 'books-way-sign'], picture: { of: 'books-wheel-sign', state: 'With the reason of a refusal' } },
  { name: 'Tidied', also: ['sweep', 'sweeps over a shelf', 'sorted'], text: 'The duster goes along a shelf, and the books take the order of the tag that you pressed.', shownIn: ['books-duster'] },
  { name: 'Is folded', also: ['folds to a small width'], text: 'A travel case with more than five cans gets small when it goes to the reading wheel or into the crate. It gets wide again on a shelf.', shownIn: ['case-folded'] },
]

const AT_THE_CRATE: readonly Term[] = [
  { name: 'Dropped into the crate', also: ['falls into the crate'], text: 'You let a book or a can go over the crate, and it falls in. It stays there, and you can still take it out.', shownIn: ['book-standing', 'can-standing', 'books-crate'], picture: { of: 'books-crate', state: 'Full' } },
  { name: 'Floor opens', also: ['open floor'], text: 'The bottom of the crate moves aside a little after the first pull of its ring. Nothing is lost yet.', shownIn: ['books-crate', 'films-crate'], picture: { of: 'books-crate', state: 'With an open floor' } },
  { name: 'Floor shuts', also: ['close the floor', 'the floor closes'], text: 'The bottom of the crate closes again, and all things stay. Press "Close the floor" on the strip to see it.', shownIn: ['books-crate', 'paper-crate-strip'], picture: { of: 'paper-crate-strip', state: 'Above the open floor' } },
  { name: 'Books fall', also: ['the cans fall', 'let it fall'], text: 'The things in the crate fall through the floor after the second pull of the ring. They are gone from your library.', shownIn: ['books-crate', 'films-crate'], picture: { of: 'books-crate', state: 'With an open floor' } },
]

const ON_PAPER: readonly Term[] = [
  { name: 'Torn', also: ['tear', 'tears', 'torn halves', 'torn halves of a card'], text: 'A card, a letter, or an old label breaks into two halves, and the halves fall away. It shows that something ended for good, for example a friendship.', shownIn: ['friends-card', 'friends-letter', 'paper-old-labels'], picture: { of: 'friends-card', state: 'The question before the end' } },
  { name: 'Crossed out', also: ['cross out', 'the pen crosses a line out'], text: 'The pen draws a stroke through a line of a card. The line stays, and you can write it again.', shownIn: ['paper-crossed-line'] },
  { name: 'Rubbed out', also: ['rub out', 'the rubber rubs a line out'], text: 'The orange rubber takes a line away for good.', shownIn: ['paper-crossed-line'], picture: { state: 'Open, with the question' } },
  { name: 'Stamped', also: ['the stamp prints'], text: 'The rating stamp takes ink from its tin and prints your number on the card.', shownIn: ['paper-ink-pad', 'paper-entry'], picture: { of: 'paper-entry', state: 'With a rating' } },
  { name: 'Punched', also: ['the punch makes holes'], text: 'A hole goes through a ring of the punch strip for each episode that you saw.', shownIn: ['case-strip'] },
  { name: 'Hung up again', also: ['hang it up again'], text: 'An old label leaves the ring and becomes an empty shelf with the same name.', shownIn: ['paper-old-labels'] },
  { name: 'Near view of the ring', also: ['the reader goes near'], text: 'You press the ring of old labels, and you move close to it. You see one label case at a time, and you can choose another one.', shownIn: ['paper-old-labels'], picture: { state: 'Ten labels' } },
]

const LIGHT_AND_REST: readonly Term[] = [
  { name: 'By day', also: ['day', 'lamp lit', 'lit'], text: 'The room with its lamp on. The left picture of each pair on this page is by day.', shownIn: ['books-lamp'] },
  { name: 'By night', also: ['night', 'at night', 'lamp out'], text: 'The room with its lamp off. It is dark and bluish, and you can still use everything. The right picture of each pair on this page is by night.', shownIn: ['books-lamp', 'films-lamp'] },
  { name: 'Put out', also: ['lamp goes out'], text: 'You pull the chain of the lit lamp, and the room gets dark.', shownIn: ['books-lamp', 'films-lamp'] },
  { name: 'Lit again', also: ['lamp goes on'], text: 'You pull the chain of the dark lamp. The light returns, and the library loads again.', shownIn: ['books-lamp', 'films-lamp'] },
  { name: 'Under the pointer', also: ['hover', 'answers the pointer'], text: 'The pointer is over a thing, and you didn\'t press yet. The thing shows that you can press it, for example with a small move.', shownIn: ['book-standing', 'books-lever', 'books-lamp', 'films-phone'], picture: { of: 'book-standing', state: 'Under the pointer' } },
  { name: 'At rest', also: ['rest', 'nothing moves'], text: 'Nothing moves, and you touch nothing. The room then draws no new picture, so the computer stays cool.', shownIn: ['books-bookcase', 'book-row'], picture: { of: 'book-row', state: 'At rest' } },
  { name: 'Swings', also: ['sways', 'swing'], text: 'A thing that hangs moves to and fro and then stops: the chain of the lamp, the bell, or a label case on its twine.', shownIn: ['books-lamp', 'books-bell'], picture: { of: 'books-bell', state: 'At rest' } },
  { name: 'Calm motion', also: ['reduced motion', 'reduce motion', 'Calm'], text: 'The setting for people who don\'t want large moves. Things then change with short, small moves. Choose it with the brass slide in the desk drawer.', shownIn: ['desk-drawer'] },
]

const WAYS: readonly Term[] = [
  { name: 'Walk along the desk', also: ['the walk', 'walk to the keeper\'s side'], text: 'You press the brass key, and the view goes to the left end of the front desk. The key board runs with you.', shownIn: ['desk-keeper-side', 'desk-rail'], picture: { of: 'desk-keeper-side', state: 'In front of the reader' } },
  { name: 'Way between two rooms', also: ['the way', 'walk to the other room'], text: 'The view moves from one room to the other, past the column. Press the way sign to go.', shownIn: ['books-way-sign', 'books-column'], picture: { of: 'books-column', state: 'At rest' } },
  { name: 'Shutter goes up', also: ['shutter opens', 'the curtain goes up', 'rolls up'], text: 'The shutter or the curtain opens after the load, and you see the room.', shownIn: ['shutter-slats', 'shutter-curtain'] },
]

/** What the things do, and how they look meanwhile. */
export const MOTIONS: readonly Term[] = [...COMING, ...ON_THE_SHELVES, ...AT_THE_CRATE, ...ON_PAPER, ...LIGHT_AND_REST, ...WAYS]
