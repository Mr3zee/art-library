/**
 * The tests that depend on the browser engine. `pnpm test:merge` runs them in WebKit and Chromium too. All other tests run there only in Firefox,
 * because the same JavaScript computes the same places, orders, and contacts in each engine. `pnpm test:scale` runs all tests in all
 * three browsers.
 *
 * An entry is the title of a test or its start. An entry that fits no test fails the run, so a new title can't take a test away.
 */
const GROUPS: { reason: string; tests: string[] }[] = [
  {
    reason: 'The engine paints the shutter and its motion with styles, and it applies the policy of the gateway.',
    tests: ['the shutter ', 'the sign of progress', 'the light between the slats', 'a fast load has', 'the room gets no input', 'nothing on the shutter moves', 'a paper on the shutter', 'the page works with the policy', 'the room draws no frames after the shutter', 'the curtain '],
  },
  {
    reason: 'The engine sets the letters, makes the pictures of the papers, and mixes the colors.',
    tests: ['all words on all papers are readable', 'the titles on the cans are readable', 'the text and its picture are the same', 'the ink is on the picture', 'the text of the open book is on its pages', 'the words on the card are easy to read', 'a long text pushes no word off the card', 'the papers are in the window', 'the longest date and the rating', 'the lamp lights the things below it', 'at night, ', 'the print on the card and the sticker', 'the picture of the note', 'a long note slides', 'the light and the material cut no letter', 'the letters of all scripts', 'an emoji in a title', 'no word is smaller than 11 pixels', 'a crossed-out line is faded', 'the words "Not finished"', 'all words of the front desk', 'the engraved words of the slide', 'a note on the wall', 'a late cover picture changes no book', 'each number is in the center of its ring', 'in the test language, the strip and the tag', 'the rating on a front is readable', 'the words on the cards of the films', 'no word leaves the cards of the films', 'no control on the cards of the films'],
  },
  {
    reason: 'The engine has its own graphics driver, pixel density, and loss of the graphics card.',
    tests: ['the scene stays in its budgets', 'only a computer without a graphics card has', 'a browser without a graphics card shows', 'a screen with another pixel density', 'the room comes back after the graphics card stops', 'a book in the hand goes back when the graphics card stops', 'without WebGL', 'all books stand on their boards', 'the tops of the books', 'the shaders of a second kind', 'the cans of a large library keep the budgets', 'the drawers of the films keep the budgets', 'the red cabinet looks like painted steel', 'a large library with stacks and fronts keeps the budgets'],
  },
  {
    reason: 'The engine decides where the focus goes and which keys, clicks, and touches arrive.',
    tests: [
      'the keyboard reaches, opens, and moves each book', 'the crank turns the wheel', 'the keyboard reaches each thing of the film room', 'the keyboard alone opens a can', 'the keyboard alone writes a film', 'the title page of a book by hand', 'Escape goes back one step at a time, and a line', 'the mirror says the words of each can', 'the sign on the wall and the keys', 'a finger that moves over the wall', 'the keyboard hands in the card', 'the keyboard writes a read', 'the invisible button puts the book back', 'the bell and the closed drawer show the focus',
      'the focus goes with a line', 'a long card stands still', 'the buttons of a new line', 'only the second press', 'the keyboard crosses a line out', 'the private note is crossed out', 'the private note comes out', 'a key that stays down', 'a click without a pointer', 'a pointer carries a book', 'a finger scrolls with a swipe', 'the shelves stay under a slow finger', 'the lever and all other inputs', 'a finger on a label', 'the keyboard sets, changes, and hears', 'the mouse wheel, a drag, and a finger', 'a reader turns an item with each input', 'in a narrow window, a finger holds an item',
      'the keyboard finds the crate', 'the next key after Escape', 'a paper that opens right after Escape', 'only the keys: remove a book', 'Delete puts a book of a shelf',
    ],
  },
  {
    reason: 'The engine sets the letters of the slip about a problem, and decides where the focus goes after it.',
    tests: ['the slip about a failed save', 'a card that the library doesn\'t save'],
  },
  {
    reason: 'The engine reads files, stores the settings, writes dates in a language, plays the audio, and sends the requests.',
    tests: ['a book by hand has its own cover', 'a new film goes to a shelf', 'a reload and another window', 'the page starts in the last room', 'the lamp turns off', 'the sounds play', 'the drawer has the bell and the slide', 'the choice of the drawer is stronger', 'a date with two meanings', 'each browser engine has the same dates', 'the library card and the invite have the dates', 'an ISBN brings its book without Enter', 'a page gets nothing from another host', 'a page of a script gets nothing'],
  },
  {
    reason: 'The engine decides if the app draws a field again between two listeners of the same key.',
    tests: ['the field for'],
  },
  {
    reason: 'One contact check for each engine shows that the check itself works there.',
    tests: ['1: a book comes out of a full row and goes back, a small library'],
  },
  {
    reason: 'The door of a visit has its own shaders and papers, it takes and returns the focus, and a pointer pulls its edge.',
    tests: ['a friend\'s book opens', 'the door stays shut', 'at home, the room is', 'nothing goes through another thing during a complete visit', 'a pull of the door edge', 'at night, all words in a friend\'s room', 'all words of a visit', 'Backspace never leaves'],
  },
  {
    reason: 'The open can and the open case of a series have their own papers and shaders.',
    tests: ['all words of the open case are readable', 'the open case keeps the budgets', 'the light table keeps the budgets', 'all words of the light table are readable', 'no control of the open series lies under', 'the strip runs with the wheel', 'a press on a ring punches it', 'Escape goes back one step at a time, and only the keyboard', 'all words of the open can are readable', 'the open can keeps the budgets', 'no control of the open film lies under', 'without WebGL, no control of the open film', 'the leader of an open film is'],
  },
  {
    reason: 'The address book sets its words on turning pages, and the engine decides where its focus goes.',
    tests: ['all words of the address book', 'in the test language, no word of the address book', 'the page "Only for you" has space for all its words', 'the keyboard opens the address book', 'nothing goes through another thing while the address book', 'the open address book draws no frames', 'only the second pull', 'all words of the empty card', 'in the test language, no word of the new cards', 'the keyboard sends a card', 'nothing goes through another thing while a card is written', 'only the second press of the rubber', 'without a clipboard', 'the open pocket', 'a press before the script', 'when the script doesn\'t load', 'a refused tick goes back', 'the keyboard ticks each box', 'five boxes and three rooms', 'all words of three rooms', 'the pen draws no frame of the room', 'the address book opens, the answered question'],
  },
  {
    reason: 'The keeper\'s side has its own shaders and paper, a hand pulls the board, and the engine decides where the focus goes.',
    tests: ['the key leads along the desk', 'the keyboard goes to the keeper’s side', 'the arrow keys and the hand go from stop to stop', 'nothing goes through another thing on the walk along the desk', 'after a sign-out, the next reader', 'a reader without the role'],
  },
  {
    reason: 'The engine sets the print and the place of the bookplate, mixes its colors, and decides where the focus stays.',
    tests: ['the print of the bookplate is readable', 'in the test language, the print of the bookplate', 'the keyboard turns the bookplate', 'no control of the open book lies under', 'without WebGL, no control of the open book'],
  },
  {
    reason: 'The engine sets the print and the place of the label on the card of a film, and decides where the focus stays.',
    tests: ['the print of the label of a film is readable', 'no word of the card runs under the label', 'the keyboard turns the label of a film', 'without WebGL, the label of a film'],
  },
  {
    reason: 'The words of a letter have a clip path while its envelope opens, and the engine decides where the focus goes.',
    tests: ['all words of the letters', 'in the test language, no word of the letters', 'the keyboard opens a letter', 'an accepted request becomes a card', 'only the second pull declines', 'nothing goes through another thing while letters', 'an open letter draws no frames', 'a refused tick on a letter'],
  },
]

export const ENGINES = GROUPS.flatMap(({ tests }) => tests)
