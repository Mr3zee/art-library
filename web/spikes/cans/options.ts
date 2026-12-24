/** The variants of a can. They come from the address of the page, so one build has all of them. */
const query = new URLSearchParams(location.search)
const number = (name: string, usual: number) => Number(query.get(name) ?? usual)

export const OPTIONS = {
  /** The parts of the front half and of the back half of the round rim. */
  front: number('front', 24),
  back: number('back', 6),
  /** 1: the rim is one strip, and the shader bends the light on its lips. 5: the lips are geometry. */
  profile: number('profile', 1),
  /** `shared`: the program of the books with one more branch. `own`: the same text, but the compiler sees only the can. */
  program: query.get('program') ?? 'shared',
  /** `each`: the drawn mesh casts the shadow. `light`: a prism of 12 sides for each can. `row`: one prism for each group of six. `none`. */
  shadow: query.get('shadow') ?? 'each',
  fins: number('fins', 1) === 1,
  /** The number of stacks of eight lying cans at the left end of each board. */
  stacks: number('stacks', 0),
  /** The two rails on each board. */
  rails: number('rails', 1) === 1,
  /** `middle`: the cans in the middle of the room come first, so they hide the lids of the other ones before the card computes their light. */
  order: query.get('order') ?? 'row',
  /** The back is the last part of the mesh of the boards. */
  backLast: number('backLast', 0) === 1,
  /** The case of a series takes the place of this number of groups of three cans on each board. */
  cases: number('cases', 0),
  /** The cans of an open case in front of the reader. */
  open: number('open', 0),
  /** The bands have a part of a poster. */
  posters: number('posters', 1) === 1,
}
