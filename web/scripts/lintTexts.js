/**
 * Two rules of ESLint for the texts of the app, see `shared/messages/README.md`:
 *
 * - `catalog-only`: a text for the user is in the catalog and not in the code.
 * - `formats-only`: only `src/texts/Formats.ts` writes a date or a number, and compares two texts of an alphabet.
 *
 * `eslint-suppressions.json` has the number of texts that each file still has. ESLint fails when a file gets more, and also when it has
 * fewer: then `pnpm lint:shrink` writes the new number.
 */

/** The names of attributes and properties whose value the user reads or hears. */
const VISIBLE = new Set(['aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'alt', 'label', 'placeholder', 'text', 'title', 'valueText'])
/** The first argument of these functions is a text for the user. */
const SPEAKERS = new Set(['announce'])
const LETTER = /\p{L}/u
/** The place of a value in a template. */
const HOLE = '\ufffc'
/** Two or more words that start with a capital letter, a value, or a number. */
const SENTENCE = new RegExp(`^[\\s"“(]*(?:\\p{Lu}[\\p{L}’']*|${HOLE}['’]?s?|\\d+(?= \\p{Ll}))[\\s,.:;]+.*\\p{Ll}{2}`, 'su')
/** The code of a shader or of a style sheet, and a font with its size or its name. */
const CODE = /[;{}]\s*(?:\n|$)|#include|:not\(| Variable$|\ufffcpx /

const textOf = (node) => (node.type === 'TemplateLiteral' ? node.quasis.map(({ value }) => value.cooked ?? '').join(HOLE) : typeof node.value === 'string' ? node.value : null)

/** The strings that can be the value of an expression, for example both sides of `isOn ? 'On' : 'Off'`. */
function stringsOf(node) {
  switch (node?.type) {
    case 'Literal':
    case 'TemplateLiteral':
      return [node]
    case 'ConditionalExpression':
      return [...stringsOf(node.consequent), ...stringsOf(node.alternate)]
    case 'LogicalExpression':
      return [...(node.operator === '&&' ? [] : stringsOf(node.left)), ...stringsOf(node.right)]
    case 'BinaryExpression':
      return node.operator === '+' ? [...stringsOf(node.left), ...stringsOf(node.right)] : []
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'JSXExpressionContainer':
      return stringsOf(node.expression)
    default:
      return []
  }
}

const nameOf = (key) => (key.type === 'Identifier' || key.type === 'JSXIdentifier' ? key.name : typeof key.value === 'string' ? key.value : null)

/** A text for a developer, or a string that isn't a text. */
function isForDevelopers(node) {
  for (let each = node; each.parent; each = each.parent) {
    const { parent } = each
    if (parent.type === 'NewExpression' && /Error$/.test(parent.callee.name ?? '')) return true
    if (parent.type === 'CallExpression' && parent.callee.type === 'MemberExpression' && parent.callee.object.name === 'console') return true
    if (parent.type === 'JSXAttribute' && !VISIBLE.has(nameOf(parent.name) ?? '')) return true
    if (['ImportDeclaration', 'ExportNamedDeclaration', 'TSLiteralType', 'ImportExpression'].includes(parent.type) && parent.source === each) return true
    if (parent.type === 'TSLiteralType' || parent.type === 'TaggedTemplateExpression') return true
    if (/Statement$|Function|Declaration$/.test(parent.type)) return false
  }
  return false
}

const catalogOnly = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { text: 'Put this text into shared/messages/en-US.json and call t(): "{{text}}"' },
  },
  create(context) {
    const seen = new Set()
    const report = (node, text) => {
      if (seen.has(node)) return
      seen.add(node)
      context.report({ node, messageId: 'text', data: { text: text.trim().replaceAll(HOLE, '…').slice(0, 60) } })
    }
    /** All words count at a place that the user reads. */
    const checkVisible = (value) => {
      for (const node of stringsOf(value)) {
        const text = textOf(node)
        if (text !== null && LETTER.test(text)) report(node, text)
      }
    }
    const checkSentence = (node) => {
      const text = textOf(node)
      if (text !== null && SENTENCE.test(text) && !CODE.test(text) && !isForDevelopers(node)) report(node, text)
    }
    return {
      JSXText: (node) => {
        if (LETTER.test(node.value)) report(node, node.value)
      },
      JSXExpressionContainer: (node) => {
        if (node.parent.type !== 'JSXAttribute') checkVisible(node)
      },
      JSXAttribute: (node) => {
        if (VISIBLE.has(nameOf(node.name) ?? '')) checkVisible(node.value)
      },
      Property: (node) => {
        if (!node.computed && VISIBLE.has(nameOf(node.key) ?? '')) checkVisible(node.value)
      },
      CallExpression: (node) => {
        const name = node.callee.type === 'MemberExpression' ? node.callee.property.name : node.callee.name
        if (SPEAKERS.has(name)) checkVisible(node.arguments[0])
      },
      // After the places above, because one string counts one time.
      'Literal:exit': checkSentence,
      'TemplateLiteral:exit': checkSentence,
    }
  },
}

const LOCALE_METHODS = new Set(['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'toLocaleLowerCase', 'toLocaleUpperCase', 'localeCompare', 'toDateString', 'toTimeString', 'toUTCString'])

const formatsOnly = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      locale: '"{{name}}" depends on the browser. Use `formats()`, `writeDate`, or `writeDay` of src/texts/texts.ts.',
      date: 'The text of a Date is for developers. Use `writeDate` of src/texts/texts.ts.',
    },
  },
  create(context) {
    const { parserServices: services } = context.sourceCode
    const isDate = (node) => {
      if (!services?.program) return false
      const type = services.program.getTypeChecker().getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node))
      return (type.types ?? [type]).some((each) => each.symbol?.name === 'Date')
    }
    return {
      Identifier: (node) => {
        const isMember = node.parent.type === 'MemberExpression' && node.parent.property === node && !node.parent.computed
        const isKey = node.parent.type === 'Property' && node.parent.key === node
        const isType = node.parent.type === 'TSQualifiedName'
        if (node.name === 'Intl' && !isKey && !isType && (!isMember || node.parent.object.name === 'globalThis')) context.report({ node, messageId: 'locale', data: { name: node.name } })
        if (isMember && LOCALE_METHODS.has(node.name)) context.report({ node, messageId: 'locale', data: { name: node.name } })
        if (isMember && node.name === 'toString' && isDate(node.parent.object)) context.report({ node, messageId: 'date' })
      },
      CallExpression: (node) => {
        if (node.callee.name === 'String' && node.arguments[0] && isDate(node.arguments[0])) context.report({ node, messageId: 'date' })
      },
      TemplateLiteral: (node) => {
        for (const value of node.expressions) if (isDate(value)) context.report({ node: value, messageId: 'date' })
      },
    }
  },
}

export const texts = { rules: { 'catalog-only': catalogOnly, 'formats-only': formatsOnly } }
