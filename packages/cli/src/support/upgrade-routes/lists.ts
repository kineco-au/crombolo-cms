/** A list of routes as a module writes it, beside the routes it made (story 768). */
import { type CodeToken, closingToken, endOfGroup, itemsWithin } from '@crombolo/core'
import { namesUsed, type SiteModule, type Statement } from './module.ts'

export interface ListItem {
  /** Token indexes, the end outside; `...` included. */
  from: number
  to: number
  spread: boolean
  /**
   * `inline`, a route made where it is listed; `declared`, a variable of the module's holding one;
   * `nested`, a variable holding a list; `imported`; or `unread`, one worked out some other way.
   */
  kind: 'inline' | 'declared' | 'nested' | 'imported' | 'unread'
  /** The routes it gives. */
  values: unknown[]
  /** The variable, for `declared` and `nested`. */
  statement?: Statement
  list?: RouteList
  /** What it names, for `imported`: `records.list` is two. */
  path?: string[]
}

export interface RouteList {
  open: number
  items: ListItem[]
}

const textAt = (module: SiteModule, n: number) => (module.tokens[n] as CodeToken | undefined)?.text

/** `a.b.c` as its names, or undefined for anything else. */
export function pathOf(module: SiteModule, from: number, to: number): string[] | undefined {
  const out: string[] = []
  for (let n = from; n < to; n++) {
    const { kind, text } = module.tokens[n] as CodeToken
    if ((n - from) % 2 === 0 ? kind !== 'word' : text !== '.') return undefined
    if (kind === 'word') out.push(text)
  }
  return (to - from) % 2 === 1 ? out : undefined
}

/** The `[` of a list written out, whatever type it is said to be. */
export function literalAt(module: SiteModule, from: number, to: number): number | undefined {
  if (textAt(module, from) !== '[') return undefined
  const close = closingToken(module.tokens, from)
  return close === to - 1 || /^(?:as|satisfies)$/.test(textAt(module, close + 1) ?? '')
    ? from
    : undefined
}

/** Whether a value is one route made there: a call or an object, and nothing chosen between. */
function madeThere(module: SiteModule, from: number, to: number): boolean {
  if (textAt(module, from) === '{') return closingToken(module.tokens, from) === to - 1
  let calls = false
  for (let n = from; n < to; n++) {
    const token = module.tokens[n] as CodeToken
    if (token.kind === 'punct' && /^(?:\?|&&|\|\||\?\?|=>)$/.test(token.text)) return false
    if (token.text === '(' && n > from) calls = true
    n = endOfGroup(module.tokens, n)
  }
  return calls && module.tokens[from]?.kind === 'word'
}

export const variableNamed = (module: SiteModule, name: string): Statement | undefined =>
  module.statements.find(({ kind, names }) => kind === 'variable' && names.includes(name))

/** One item of a list, or a whole list named in place of one, with no routes to it yet. */
export function readItem(
  module: SiteModule,
  [from, to]: readonly [number, number],
  spread: boolean,
  seen: readonly number[] = [],
): ListItem {
  const start = textAt(module, from) === '...' ? from + 1 : from
  const item = { from, to, spread, values: [] }
  const path = pathOf(module, start, to)
  if (!path) return { ...item, kind: !spread && madeThere(module, start, to) ? 'inline' : 'unread' }
  const [name = ''] = path
  const statement = variableNamed(module, name)
  if (!statement)
    return module.statements.some(({ kind, names }) => kind === 'import' && names.includes(name))
      ? { ...item, kind: 'imported', path }
      : { ...item, kind: 'unread' }
  if (path.length > 1 || !statement.value) return { ...item, kind: 'unread' }
  const [first, last] = statement.value
  if (!spread)
    return { ...item, kind: madeThere(module, first, last) ? 'declared' : 'unread', statement }
  const list = literalAt(module, first, last)
  return list === undefined || seen.includes(list)
    ? { ...item, kind: 'unread' }
    : { ...item, kind: 'nested', statement, list: readList(module, list, seen) }
}

/** The items of the list that opens at `open`, with no routes to them yet. */
export const readList = (
  module: SiteModule,
  open: number,
  seen: readonly number[] = [],
): RouteList => ({
  open,
  items: itemsWithin(module.tokens, open).map((range) =>
    readItem(module, range, textAt(module, range[0]) === '...', [...seen, open]),
  ),
})

/** Gives each item the routes it made, or answers false where which made which cannot be told. */
export function giveRoutes(
  list: RouteList,
  values: readonly unknown[],
  valueFor: (path: readonly string[]) => unknown,
): boolean {
  const sizeOf = (item: ListItem): number | undefined => {
    if (!item.spread) return 1
    if (item.kind === 'imported') {
      const value = valueFor(item.path as string[])
      return Array.isArray(value) ? value.length : undefined
    }
    if (item.kind !== 'nested') return undefined
    const sizes = (item.list as RouteList).items.map(sizeOf)
    return sizes.includes(undefined)
      ? undefined
      : sizes.reduce<number>((sum, size) => sum + (size as number), 0)
  }
  const sizes = list.items.map(sizeOf)
  const unknown = sizes.filter((size) => size === undefined).length
  const rest = values.length - sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0)
  if (unknown > 1 || rest < 0 || (unknown === 0 && rest > 0)) return false
  let at = 0
  for (const [n, item] of list.items.entries()) {
    const size = sizes[n] ?? rest
    item.values = values.slice(at, at + size)
    at += size
    if (item.kind === 'nested') {
      if (!giveRoutes(item.list as RouteList, item.values, valueFor)) return false
    } else if (item.kind === 'imported') {
      const value = valueFor(item.path as string[])
      const same = item.spread
        ? Array.isArray(value) && value.every((one, i) => one === item.values[i])
        : value === item.values[0]
      if (!same) item.kind = 'unread'
    }
  }
  return true
}

/** Every item, those of the lists within included. */
export const itemsOf = (list: RouteList): ListItem[] =>
  list.items.flatMap((item) => (item.list ? [item, ...itemsOf(item.list)] : [item]))

/** Whether a name is used outside these tokens, the imports and its own variable's statement. */
export function usedOutside(
  module: SiteModule,
  name: string,
  ranges: ReadonlyArray<readonly [number, number]>,
): boolean {
  const gone = module.statements
    .filter(({ kind, names }) => kind === 'import' || (kind === 'variable' && names.includes(name)))
    .map(({ from, to }) => [from, to] as const)
  const names = new Set([name])
  let at = 0
  for (const [from, to] of [...ranges, ...gone].sort(([a], [b]) => a - b)) {
    if (from > at && namesUsed(module, at, from, names).size > 0) return true
    at = Math.max(at, to)
  }
  return namesUsed(module, at, module.tokens.length, names).size > 0
}
