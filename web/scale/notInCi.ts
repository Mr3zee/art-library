/**
 * The tests that the CI doesn't run. It has no graphics card, so it draws the room with the lowest quality, and no person sees this picture
 * (P-122). There, only the behavior of the room counts. All tests of this list run in Firefox with a graphics card, before each merge
 * (`pnpm test:merge`), and in all three browsers at night (`pnpm test:scale`).
 *
 * An entry is the title of a test or its start. An entry that fits no test fails `pnpm test:merge`.
 */
const GROUPS: { reason: string; tests: string[] }[] = [
  {
    reason: 'It reads the pixels of the letters on the spines.',
    tests: ['the light and the material cut no letter of a spine', 'the letters of all scripts and materials are whole', 'the letters on the trays of the wheel', 'while the cart refuses the book', 'on the way to another shelf, and from the cart', 'while the hand takes the book and puts it back', 'while the shelves travel far behind the book'],
  },
  {
    reason: 'It opens each of the 40 books of the demo. Without a graphics card, so many motions take many minutes.',
    tests: ['each demo book, opened, leaves the room at rest'],
  },
  {
    reason: 'It reads the pixels of the numbers and their rings.',
    tests: ['each number is in the center of its ring'],
  },
  {
    reason: 'It judges the colors of the books.',
    tests: ['the books of the demo have the colors of cloth and paper', 'the tape of a can has the color of the status'],
  },
  {
    reason: 'It reads the brightness, the colors, or the shadows of the picture, or the colors of the inks.',
    tests: [
      'the lamp lights the things below it', 'at night, the papers and the spines sink into the dark room', 'at night, all papers in front of the reader have the same light',
      'each light has its own shadows', 'the light follows the wire of the bulb', 'the papers change their inks while the light changes',
      'after a failed load, the room has the light of the night', 'at the front desk, only the desk has warm light', 'the red cabinet looks like painted steel',
    ],
  },
  {
    reason: 'It needs letters of the full size. With the lowest quality, the titles of both libraries fit into the same texture.',
    tests: ['the pages of a large library never draw all titles again in one frame'],
  },
  {
    reason: 'It measures the places and the sizes of the letters.',
    tests: ['all words of the front desk have a place', 'the engraved words of the slide have a space', 'the words below a crossed-out line stay on the card', 'in the test language, no word of the address book leaves its paper', 'all words about old labels and cut ribbons have a place', 'in the test language, no word of the new cards leaves its paper', 'in the test language, no word of the letters leaves its paper', 'five boxes and three rooms have a place on the pages', 'in the test language, the print of the bookplate', 'no word of the card runs under the label', 'no print of the title page touches the bookplate', 'no word leaves the cards of the films'],
  },
  {
    reason: 'It measures the contrast and the size of the words.',
    tests: [
      'all words of the film room are readable', 'all words of the open can are readable', 'all words of the open case are readable', 'all words of the light table are readable', 'the words on the front of a case are readable', 'the titles on the cans are readable', 'all words of a visit are large and dark enough', 'at night, all words in a friend\'s room are readable',
      'the address book stands in its rack, and its word is readable', 'all words of the address book are readable', 'all words of the letters are readable',
      'all words of the empty card and of the calling cards are readable', 'all words of three rooms and of a refused tick are readable', 'the rating on a front is readable', 'the print of the bookplate is readable', 'the print of the label of a film is readable', 'the words on the cards of the films are easy to read',
    ],
  },
  {
    reason: 'It sets how often the light changes in a motion. On a slow computer, the quality control sets its own value during the test.',
    tests: ['on the lowest level, the light around the furniture changes in fewer frames'],
  },
  {
    reason: 'It checks the budgets of the picture. The lowest level of quality has other ones: the first frame of a motion draws all shadows again.',
    tests: ['the scene stays in its budgets', 'the open can keeps the budgets', 'the drawers of the films keep the budgets', 'the open case keeps the budgets', 'the light table keeps the budgets', 'the duster is one drawing with few triangles', 'the ring with its labels needs no texture', 'a large library with stacks and fronts keeps the budgets'],
  },
  {
    reason: 'It compares two pictures of the room, or it counts the pixels that a motion draws. The picture without a graphics card has other pixels.',
    tests: [
      'the leader of an open film is',
      'each frame of a scroll is the same as a complete new picture', 'the frames of all motions are the same as complete new pictures',
      'the rubber and its crumbs are complete in each frame', 'the frames of the address book are the same as complete new pictures', 'the frames of the letters are the same as complete new pictures',
      'the frames of the old labels and of a cut ribbon are the same as complete new pictures', 'each frame of a can on its ways', 'each frame of an open can', 'each frame of the drawers of the films', 'each frame of an open case', 'each frame of a turn is the same as a complete new picture',
      'a small motion draws only a small part of the picture', 'the pen draws no frame of the room', 'the kept picture notices the pictures that go directly to the graphics card',
      'the feathers look as if each pixel had its own light', 'the light of the lamp and the size of the window draw a new picture',
      'no book shows above the bookcase while the shelves move', 'the frames of the way are complete', 'the way starts with the picture', 'a hidden book has no sign on its', 'the open private note covers the bookplate', 'the open book with its bookplate draws no frame', 'a hidden film has no sign on its tape', 'the open private note covers the label of a film', 'the open can with its label draws no frame',
      'the holes on the card of a season look the same on the moving card',
    ],
  },
  {
    reason: 'It compares the pixels of the books and the furniture.',
    tests: ['no book of a hidden board is in front of the furniture'],
  },
]

export const NOT_IN_CI = GROUPS.flatMap(({ tests }) => tests)
