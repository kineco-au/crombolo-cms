/**
 * Tailwind's classes coloured in a view (story 455): which kind each class is, from the CSS
 * it sets, and where the classes are in a stretch of the view's text: in `class` and
 * `className` values and in `clsx`/`cn` calls, as 452's completion finds them. Pure, so
 * the colouring is tested without a browser; `tsx-editors.js` turns it into decorations.
 */
import { splitVariants } from './tailwind-completion.js'

const COLOR = new Set([
  'color',
  'background-color',
  'border-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-inline-color',
  'border-block-color',
  'outline-color',
  'text-decoration-color',
  'accent-color',
  'caret-color',
  'fill',
  'stroke',
  '--tw-ring-color',
  '--tw-shadow-color',
  '--tw-gradient-from',
  '--tw-gradient-via',
  '--tw-gradient-to',
])

const TYPE =
  /^(font|line-height|letter-spacing|text-align|text-decoration|text-transform|text-indent|text-overflow|text-wrap|white-space|word-break|overflow-wrap|hyphens|-webkit-font-smoothing|font-variant|list-style|vertical-align|--tw-font|--tw-leading|--tw-tracking)/

const LAYOUT =
  /^(display|position|inset|top|right|bottom|left|margin|padding|width|height|min-|max-|gap|row-gap|column-gap|flex|grid|order|place-|align-|justify-|overflow|z-index|float|clear|box-sizing|aspect-ratio|columns|--tw-space|container|visibility|isolation|object-|break-)/

/** The properties a class's CSS sets, custom properties included. Pure. */
export function propertiesOf(css) {
  return [...String(css).matchAll(/(?:^|[;{\s])(-{0,2}[a-z][\w-]*)\s*:/g)].map((m) => m[1])
}

/**
 * A class's kind: the site's own first, then colour, type and layout, by the properties
 * its CSS sets, and every other an effect. Pure.
 */
export function classKind(css, own = false) {
  if (own) return 'own'
  const set = propertiesOf(css)
  if (set.some((p) => COLOR.has(p))) return 'color'
  if (set.some((p) => TYPE.test(p))) return 'type'
  if (set.some((p) => LAYOUT.test(p))) return 'layout'
  return 'effect'
}

const OPENERS =
  /\b(?:className|class)\s*=\s*(["'{])|\b(?:clsx|cn|cx|classnames|classNames|twMerge|twJoin)\s*(\()/g

const CLOSES = { '(': ')', '{': '}', '[': ']' }

/**
 * The strings in an expression from `from`, opened by `opener`: each string's and template
 * string's text, its `${…}` left out, until the expression closes.
 */
function stringsIn(text, from, opener) {
  const spans = []
  const stack = [{ type: 'code', close: CLOSES[opener] }]
  for (let i = from; i < text.length; i++) {
    const top = stack[stack.length - 1]
    const c = text[i]
    if (top.type === 'string') {
      if (c === '\\') i++
      else if (c === top.quote || c === '\n') {
        spans.push({ start: top.start, end: i })
        stack.pop()
      }
      continue
    }
    if (top.type === 'template') {
      if (c === '\\') i++
      else if (c === '`') {
        spans.push({ start: top.start, end: i })
        stack.pop()
      } else if (c === '$' && text[i + 1] === '{') {
        spans.push({ start: top.start, end: i })
        stack.push({ type: 'code', close: '}', resume: true })
        i++
      }
      continue
    }
    if (c === '"' || c === "'") stack.push({ type: 'string', quote: c, start: i + 1 })
    else if (c === '`') stack.push({ type: 'template', start: i + 1 })
    else if (c in CLOSES) stack.push({ type: 'code', close: CLOSES[c] })
    else if (c === top.close) {
      stack.pop()
      if (top.resume) {
        const template = stack[stack.length - 1]
        if (template?.type === 'template') template.start = i + 1
      }
      if (stack.length === 0) return { spans, end: i }
    }
  }
  return { spans, end: text.length }
}

/** Where each class string is that starts between `from` and `to`: its text's offsets. Pure. */
export function classStringsIn(text, from = 0, to = text.length) {
  const out = []
  OPENERS.lastIndex = from
  for (let match = OPENERS.exec(text); match && match.index < to; match = OPENERS.exec(text)) {
    const opener = match[1] ?? match[2]
    const after = match.index + match[0].length
    if (opener === '"' || opener === "'") {
      const end = text.indexOf(opener, after)
      if (end < 0) break
      out.push({ start: after, end })
      OPENERS.lastIndex = end + 1
      continue
    }
    const { spans, end } = stringsIn(text, after, opener)
    out.push(...spans)
    OPENERS.lastIndex = Math.max(after, end)
  }
  return out
}

/**
 * Each class the site's list knows in the class strings of a stretch of text: where it is,
 * where its variants end, its kind, and its colour. An unknown class is left out. Pure.
 */
export function classesIn(index, text, from = 0, to = text.length) {
  const found = []
  for (const span of classStringsIn(text, from, to))
    for (const match of text.slice(span.start, span.end).matchAll(/\S+/g)) {
      const word = match[0]
      const { variants, base } = splitVariants(word)
      const known = index.byName.get(base.replace(/^!/, ''))
      if (!known) continue
      const start = span.start + match.index
      const prefix = variants.reduce((n, v) => n + v.length + 1, 0)
      found.push({
        start,
        end: start + word.length,
        variantsEnd: start + prefix,
        kind: classKind(known.css, known.own === true),
        ...(known.color ? { color: known.color } : {}),
      })
    }
  return found
}
