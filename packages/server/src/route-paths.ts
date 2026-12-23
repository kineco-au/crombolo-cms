/**
 * Which of two routes answers an address both match (story 767): the more exact, fixed words
 * before `:id` and `:id` before `:rest*`, whatever order they are declared in. Pure.
 * docs/rendering.md, "Which route answers".
 */

/** One segment of a path, or, for `rest`, any number of them. */
type Part =
  | { kind: 'word'; text: string }
  /** Words and parameters in one segment, or a parameter with a pattern: `:id.json`, `:id(\\d+)`. */
  | { kind: 'mixed'; text: string; before: string; after: string; pattern: URLPattern }
  | { kind: 'one' }
  | { kind: 'rest' }

export interface RoutePath {
  path: string
  /** Undefined for syntax not read here: it may match anything that starts as it does. */
  parts: Part[] | undefined
  /** What every address it matches starts with. */
  fixed: string
}

const NAME = '[\\p{L}_$][\\p{L}\\p{N}_$]*'
const PLAIN = new RegExp(`^:${NAME}([?*+]?)$`, 'u')
const NAMES = new RegExp(`:${NAME}`, 'gu')

/** Whether a parameter's pattern could match a `/`, so more than one segment. */
const crosses = (pattern: string) =>
  /(^|[^\\])[./]|\\[DWS]|\[\^/.test(pattern.replaceAll('[^/]', ''))

/** A path's segments, split where no pattern's brackets are open. */
function segments(path: string): string[] {
  const out = ['']
  let depth = 0
  for (let at = 0; at < path.length; at++) {
    const char = path[at] as string
    if (char === '\\') {
      out[out.length - 1] += char + (path[++at] ?? '')
      continue
    }
    if (char === '(') depth++
    if (char === ')') depth--
    if (char === '/' && depth === 0) out.push('')
    else out[out.length - 1] += char
  }
  return out.slice(1)
}

function partsOf(path: string): Part[] | undefined {
  if (/[{}]/.test(path)) return undefined
  const parts: Part[] = []
  for (const text of segments(path)) {
    const plain = PLAIN.exec(text)
    if (plain) {
      if (plain[1] === '?') return undefined
      if (plain[1] !== '*') parts.push({ kind: 'one' })
      if (plain[1]) parts.push({ kind: 'rest' })
    } else if (text === '*') parts.push({ kind: 'one' }, { kind: 'rest' })
    else if (!/[:*()\\]/.test(text)) parts.push({ kind: 'word', text })
    else {
      if (/\*|[)][?+]|:[^(]*[?+]$/.test(text.replace(/\([^)]*\)/g, '()'))) return undefined
      const groups = [...text.matchAll(/\(([^)]*)\)/g)].map((group) => group[1] as string)
      if (groups.some(crosses) || text.replace(/\([^)]*\)/g, '').includes('\\')) return undefined
      const first = text.search(/[:(]/)
      parts.push({
        kind: 'mixed',
        text: text.replace(NAMES, ':'),
        before: text.slice(0, first),
        after: /(?:[)]|:[\p{L}_$][\p{L}\p{N}_$]*)([^:()]*)$/u.exec(text)?.[1] ?? '',
        pattern: new URLPattern({ pathname: `/${text}` }),
      })
    }
  }
  return parts
}

export const routePath = (path: string): RoutePath => ({
  path,
  parts: partsOf(path),
  fixed: path.replace(/[:*({\\].*$/s, ''),
})

/** A segment some address could have: a word, or one that stands for any other. */
type Sample = Exclude<Part, { kind: 'rest' }>

const takes = (part: Part, sample: Sample): boolean => {
  if (part.kind === 'one' || part.kind === 'rest') return true
  if (part.kind === 'word') return sample.kind === 'word' && sample.text === part.text
  if (sample.kind === 'mixed') return sample.text === part.text
  return sample.kind === 'word' && part.pattern.test({ pathname: `/${sample.text}` })
}

/** Whether these parts match these segments. */
function matches(parts: readonly Part[], samples: readonly Sample[]): boolean {
  const [part, ...others] = parts
  if (!part) return samples.length === 0
  if (part.kind === 'rest')
    return matches(others, samples) || (samples.length > 0 && matches(parts, samples.slice(1)))
  const [sample, ...left] = samples
  return sample !== undefined && takes(part, sample) && matches(others, left)
}

/** Addresses standing for every one the parts match, a `rest` as up to `most` segments. */
function samplesOf(parts: readonly Part[], most: number): Sample[][] {
  let out: Sample[][] = [[]]
  for (const part of parts)
    out =
      part.kind === 'rest'
        ? out.flatMap((so) =>
            Array.from({ length: most + 1 }, (_, n) => [
              ...so,
              ...Array.from({ length: n }, (): Sample => ({ kind: 'one' })),
            ]),
          )
        : out.map((so) => [...so, part])
  return out
}

/** Whether every address `a` matches, `b` matches too. */
function within(a: RoutePath, b: RoutePath): boolean {
  if (a.path === b.path) return true
  const { parts } = b
  if (!a.parts || !parts) return false
  return samplesOf(a.parts, parts.length + 1).every((samples) => matches(parts, samples))
}

const meets = (a: Part, b: Part): boolean => {
  if (a.kind === 'mixed' && b.kind === 'mixed')
    return (
      (a.before.startsWith(b.before) || b.before.startsWith(a.before)) &&
      (a.after.endsWith(b.after) || b.after.endsWith(a.after))
    )
  if (a.kind === 'word') return takes(b, a)
  if (b.kind === 'word') return takes(a, b)
  return true
}

/** Whether some address could match both. */
function overlap(a: RoutePath, b: RoutePath): boolean {
  if (!a.parts || !b.parts) return a.fixed.startsWith(b.fixed) || b.fixed.startsWith(a.fixed)
  const both = (left: readonly Part[], right: readonly Part[]): boolean => {
    const [one, ...rest] = left
    const [other, ...others] = right
    if (one?.kind === 'rest')
      return both(rest, right) || (other !== undefined && both(left, others))
    if (other?.kind === 'rest')
      return both(left, others) || (one !== undefined && both(rest, right))
    if (!one || !other) return !one && !other
    return meets(one, other) && both(rest, others)
  }
  return both(a.parts, b.parts)
}

/** How two paths stand: no address matches both, they match the same, or which is more exact. */
export function compareRoutePaths(
  a: RoutePath,
  b: RoutePath,
): 'apart' | 'same' | 'first' | 'second' | 'neither' {
  if (!overlap(a, b)) return 'apart'
  const [first, second] = [within(a, b), within(b, a)]
  return first && second ? 'same' : first ? 'first' : second ? 'second' : 'neither'
}

/** In the order they are tried: each before any it is more exact than, otherwise as given. */
export function mostExactFirst<T extends { route: { path: string } }>(entries: readonly T[]): T[] {
  const left = entries.map((entry) => ({ entry, path: routePath(entry.route.path) }))
  const out: T[] = []
  while (left.length > 0) {
    const at = left.findIndex(
      (one) =>
        !left.some((other) => other !== one && compareRoutePaths(other.path, one.path) === 'first'),
    )
    out.push((left.splice(Math.max(at, 0), 1)[0] as (typeof left)[number]).entry)
  }
  return out
}
