import type { Term } from './term.ts'

const DRAWING: readonly Term[] = [
  { name: 'Draw call', also: ['draw calls', 'calls'], text: 'One order to the graphics card to draw something. Fewer orders make the room faster, so a report gives their number.' },
  { name: 'Triangle', also: ['triangles'], text: 'The smallest piece of a 3D form. Each thing of the room is made of triangles, and more triangles give rounder edges and more work.' },
  { name: 'Frame', also: ['frames', 'picture of a motion'], text: 'One picture of a motion. A smooth motion has 60 frames in a second.' },
  { name: 'Budget', also: ['budgets', 'limit of a frame', 'performance budget'], text: 'The most work that one frame can take. The book room has 210 draw calls and 860,000 triangles, and the film room 215 and 800,000. A change that needs more has to get cheaper, or the coordinator raises the budget on purpose.' },
  { name: 'Budgets step', also: ['budget check', 'budgets check'], text: 'The check that counts the draw calls and triangles of the motions and compares them with the budgets. It is one part of the complete check.' },
  { name: 'Lamp frame', also: ['frame of the lamp'], text: 'The frame in which the lamp goes on or off. All shadows are drawn again in it, so it has the most work, and it is the first one to reach a limit of the budget.', shownIn: ['books-lamp', 'films-lamp'], picture: { of: 'books-lamp', state: 'Lit or out' } },
  { name: 'Plain shadow', also: ['simple shadow', 'shadow form'], text: 'A simple form that throws the shadow of a detailed thing. The shadow looks the same, and the lamp frame has less work.' },
  { name: 'Motion that stutters', also: ['jank', 'dropped frame', 'slow frame'], text: 'A motion with a frame that came too late, so you see a small stop.' },
]

const CHECKS: readonly Term[] = [
  { name: 'Quick check', also: ['fast check'], text: 'The short check that a builder runs before a report: names, types, style, the tests without a browser, and the documents. It takes a few minutes and shows no room.' },
  { name: 'Complete check', also: ['full check', 'merge check', 'complete verification'], text: 'All checks after new work comes together, with the tests of the rooms in the browsers. Only the coordinator runs it, and the computer is busy meanwhile.' },
  { name: 'Nightly run', also: ['nightly check', 'nightly tier'], text: 'The longest check, when nobody else uses the computer. It runs all tests in three browsers, also the slow ones and the ones that measure the speed.' },
  { name: 'End-to-end stories', also: ['e2e', 'user stories', 'stories'], text: 'Tests that use a real, empty library as a new reader does: make an account, add a book, and read it again.' },
  { name: 'Unit test', also: ['unit tests'], text: 'A small test of one part of the code. It needs no browser and takes less than a second.' },
  { name: 'Test slot', also: ['slot', 'test slots'], text: 'A place in the queue of this computer. A heavy test waits for a free slot, so the tests don\'t disturb each other.' },
  { name: 'Collision check', also: ['collisions', 'solid check', 'things go through each other'], text: 'The check that looks at each step of a motion for two solid things in the same place. It accepts an overlap of 0.5 mm, its tolerance.' },
  { name: 'Tolerance', also: ['0.5 mm'], text: 'The small difference that a check accepts. The collision check has 0.5 mm, and the look rule has 100 points of the picture.' },
  { name: 'Red and green', also: ['red', 'green'], text: 'Red: a check found a fault. Green: it found none.' },
]

const ENGINES: readonly Term[] = [
  { name: 'Browser engine', also: ['engine', 'engines', 'the three engines'], text: 'The part of a browser that draws the page. The tests use three of them: Chromium, Firefox, and WebKit.' },
  { name: 'Chromium', also: ['Chrome', 'Edge'], text: 'The engine of Chrome and Edge. A test in Chromium stands for these two browsers.' },
  { name: 'Firefox', also: ['Gecko'], text: 'The engine of Firefox. Most room tests run in it, because it is one of your two browsers.' },
  { name: 'WebKit', also: ['Safari'], text: 'The engine of Safari. A test in WebKit stands for Safari, but the tests can\'t measure the speed of Safari itself.' },
]

const VERSIONS: readonly Term[] = [
  { name: 'Commit', also: ['commits'], text: 'One saved step of the work, with a short code as its name, for example "8d3bd53f". The pictures on this page name the commit that they show.' },
  { name: 'Branch', also: ['branches'], text: 'A separate line of work. A builder changes things there, and the product stays as it is until the branch is merged.' },
  { name: 'Merged', also: ['merge', 'landed', 'lands'], text: 'The work of a branch is now part of the main version. "Landed" is the same.' },
  { name: 'Local main', also: ['main', 'main version'], text: 'The main version on this computer. It can have work that isn\'t on GitHub yet.' },
  { name: 'Pushed', also: ['push to GitHub', 'on GitHub'], text: 'The commits are sent to GitHub. It needs your approval on this computer.' },
  { name: 'Worktree', also: ['worktrees'], text: 'A second folder with the files of one branch. Each builder has one, so two builders don\'t change the same files.' },
]

const PEOPLE: readonly Term[] = [
  { name: 'Coordinator', text: 'The agent that you talk to. It gives the work to the other agents, checks it, and merges it.' },
  { name: 'Builder', also: ['builders'], text: 'An agent that makes a new thing.' },
  { name: 'Fixer', also: ['fixers'], text: 'An agent that repairs the findings of the elements in its zone.' },
  { name: 'Critic', also: ['critics', 'independent critic'], text: 'An agent that looks for faults and didn\'t make the thing. Since December 27, 2026, you judge the pictures yourself.' },
  { name: 'Zone', also: ['zones'], text: 'A group of elements that one fixer cares for, for example "Travel case". On this page, a room has its elements in these groups.' },
]

const CATALOG: readonly Term[] = [
  { name: 'Element', also: ['elements', 'world element'], text: 'One thing of the rooms with its own place on this page. A part of a thing, for example a knob, has an entry in this dictionary only.' },
  { name: 'Catalog of elements', also: ['the catalog', 'catalog page'], text: 'This page. The card catalog with its drawers is a thing in the rooms.' },
  { name: 'Visual audit', also: ['audit'], text: 'The look at each element, one by one, until you accept it.' },
  { name: 'Audit row', also: ['row of the audit', 'state of an element'], text: 'The line of one element in the visual audit. It has its state, its findings, and what changed.' },
  { name: 'Finding', also: ['findings', 'fault'], text: 'One line that says what is wrong with an element. A finding with "To ask:" is a question for you.' },
  { name: 'Shared fault', also: ['the same in many elements'], text: 'A finding that many elements have for the same reason, for example one material. One change can repair all of them.' },
  { name: 'Not checked', text: 'A state of the audit: nobody looked at all pictures of the element from near yet.' },
  { name: 'Findings open', also: ['open findings'], text: 'A state of the audit: the element has findings, and nobody fixed them yet.' },
  { name: 'Fixed, to check again', also: ['to check again'], text: 'A state of the audit: all findings are fixed, and somebody has to look again.' },
  { name: 'Passed', text: 'A state of the audit: nobody found a fault anymore.' },
  { name: 'Sent back by the stakeholder', also: ['sent back'], text: 'A state of the audit: you looked at the element and want a change. Your words are the finding.' },
  { name: 'Stakeholder', text: 'You. You decide how the product is and looks.' },
  { name: 'Review mark', also: ['mark', 'Mark as reviewed', 'Reviewed'], text: 'Your own mark on an element: you looked at these pictures. It doesn\'t change the state of the audit.' },
  { name: 'Needs re-review', also: ['re-review'], text: 'Your mark is older than a change: the element looks different now, or it has a new state or motion. A line below the mark names the change.' },
  { name: 'Look rule', text: 'The rule for "Needs re-review". The element, its ground, its shadow, and the things around it count. The gray wall far behind a thing in the air and very small differences don\'t.' },
  { name: 'Stamp of the pictures', also: ['picture stamp'], text: 'The commit and the time of the pictures of an element. It changes only when the element looks different.' },
  { name: 'Shoot', also: ['new shoot'], text: 'The making of all pictures for this page, by the product itself. It needs the computer for a long time.' },
  { name: 'Stand', also: ['photo stand', 'staging'], text: 'The place where an element gets its pictures. It is the real room with its light, without the other things, and with a gray ground.', shownIn: ['books-lever'], picture: { of: 'books-lever', state: 'At rest' } },
  { name: 'Motion strip', also: ['steps of a motion', 'frame strip'], text: 'The picture with up to ten steps of a motion beside each other. You see the complete motion at one look.' },
  { name: 'Near view', also: ['near', 'near picture'], text: 'The enlarged picture of the finest part of an element. Each state on this page has one, if it helps.', shownIn: ['books-lever'], picture: { of: 'books-lever', state: 'At rest', view: 'near' } },
  { name: 'Room view', also: ['library view', 'the usual view'], text: 'The room as you see it at first: the shelves, the wall, and the wishlist. The front desk isn\'t in it.' },
]

const DECISIONS: readonly Term[] = [
  { name: 'P-number', also: ['product decision', 'P-numbers'], text: 'The number of a decision about the product, for example P-229. You make these decisions, and nobody changes one without you.' },
  { name: 'T-number', also: ['technical decision', 'T-numbers'], text: 'The number of a decision about how the product is made. The agents make these decisions.' },
  { name: 'Q-number', also: ['open question', 'Q-numbers'], text: 'The number of a question that waits for your answer, for example Q-116.' },
  { name: 'D-number', also: ['debt', 'technical debt', 'D-numbers'], text: 'The number of a known weak point that somebody has to repair later.' },
  { name: 'Planned', also: ['decided', 'not built'], text: 'You decided it, and it isn\'t in the rooms yet. An entry with this word has no picture of its own.' },
]

/** The words of the reports about the work. */
export const WORK: readonly Term[] = [...DRAWING, ...CHECKS, ...ENGINES, ...VERSIONS, ...PEOPLE, ...CATALOG, ...DECISIONS]
