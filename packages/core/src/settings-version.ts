/**
 * The version in a site's `schema/schema.ts` (story 927): Main's own, which a file from elsewhere
 * never sets. docs/schema-as-code.md, "The version is Main's".
 */
export const SITE_SETTINGS_FILE = 'schema/schema.ts'

interface Part {
  name: string
  start: number
  /** Past its comma. */
  end: number
  text: string
}

/** What the settings say of the version: itself, and what it was raised from (story 539). */
const OF_THE_VERSION = ['version', 'upgradedFrom']

/** Past the string or comment that begins at `at`, or `at` where neither does. */
function pastQuoted(text: string, at: number): number {
  const two = text.slice(at, at + 2)
  if (two === '//') {
    const end = text.indexOf('\n', at)
    return end < 0 ? text.length : end
  }
  if (two === '/*') {
    const end = text.indexOf('*/', at + 2)
    return end < 0 ? text.length : end + 2
  }
  const quote = text[at] as string
  if (quote !== "'" && quote !== '"' && quote !== '`') return at
  for (let n = at + 1; n < text.length; n++)
    if (text[n] === '\\') n++
    else if (text[n] === quote) return n + 1
  return text.length
}

/** The properties of the object `siteSettings` is given, in order; undefined where it is given none. */
function partsOf(text: string): Part[] | undefined {
  const open = /\bsiteSettings\s*\(\s*\{/.exec(text)
  if (!open) return undefined
  const parts: Part[] = []
  let depth = 0
  let from: number | undefined
  const close = (end: number) => {
    if (from === undefined) return
    const own = text.slice(from, end)
    const name = /^(['"]?)([\w$]+)\1\s*:/.exec(own)?.[2]
    if (name) parts.push({ name, start: from, end, text: own.replace(/,$/, '') })
    from = undefined
  }
  for (let at = open.index + open[0].length; at < text.length; ) {
    const past = pastQuoted(text, at)
    const quoted = past > at
    const comment = quoted && text[at] === '/'
    if (from === undefined && !comment && /[\w$'"]/.test(text[at] as string)) from = at
    if (quoted) {
      at = past
      continue
    }
    const c = text[at] as string
    if ('{[('.includes(c)) depth++
    else if (c === '}' && depth === 0) {
      close(text.slice(0, at).trimEnd().length)
      return parts
    } else if ('}])'.includes(c)) depth--
    else if (c === ',' && depth === 0) close(at + 1)
    at++
  }
  return undefined
}

/** The version a `schema.ts` says, where it says one. */
export function versionSaid(text: string | null): string | undefined {
  const own = text === null ? undefined : partsOf(text)?.find((part) => part.name === 'version')
  return own && /:\s*(['"`])(.*)\1\s*$/s.exec(own.text)?.[2]
}

/**
 * A `schema.ts` with what `main` says of the version in place of its own; every other line stays.
 * As it is where either says none, or for any other file.
 */
export function atVersionOf<T extends string | null>(
  path: string,
  text: T,
  main: string | null,
): T {
  if (path !== SITE_SETTINGS_FILE || text === null || main === null || text === main) return text
  const own = partsOf(text)
  const theirs = partsOf(main)
  const version = own?.find((part) => part.name === 'version')
  const mains = theirs?.find((part) => part.name === 'version')
  if (!own || !theirs || !version || !mains) return text
  const from = theirs.find((part) => part.name === 'upgradedFrom')
  let out: string = text
  // From the end, so what is before stays where it was found.
  for (const part of own.filter((p) => OF_THE_VERSION.includes(p.name)).reverse()) {
    const before = out.slice(0, part.start)
    const after = out.slice(part.end)
    if (part.name === 'version') {
      const comma = part.end > part.start + part.text.length
      const also = from ? `,\n  ${from.text}` : ''
      out = `${before}${mains.text}${also}${comma ? ',' : ''}${after}`
    } else out = before.trimEnd() + (/^[ \t]*\n/.test(after) ? after.replace(/^[ \t]*/, '') : after)
  }
  return out as T
}

/** Whether two texts of a file say the same, but for the version in a `schema.ts`. */
export const sameButVersion = (path: string, one: string | null, other: string | null): boolean =>
  one === other || (one !== null && other !== null && atVersionOf(path, one, other) === other)
