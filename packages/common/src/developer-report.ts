/**
 * What drew a page (story 799), as it is kept, sent and printed: the report a
 * developer render makes, and how a value a component was given is written in it.
 * docs/rendering.md, "What drew a page".
 */
import type { ReportPost } from './developer-activity.ts'
import type { ReportLogs } from './developer-logs.ts'
import type { MiddlewareStage } from './middleware.ts'
import type { PageTools } from './page-tools.ts'
import type { ReportHead } from './report-head.ts'
import type { ReportProblem, ReportProblems } from './report-problems.ts'
import { namesASecret } from './secret-names.ts'

/** Raised only when a report's parts change their meaning; a new part leaves it. */
export const DEVELOPER_REPORT_VERSION = 1

/** What stands in a report for a value that is not written out. */
export type ReportNote =
  /** Its name reads as a secret's. */
  | { $: 'withheld' }
  | { $: 'text'; start: string; length: number }
  | { $: 'function'; name?: string }
  | { $: 'markup' }
  | { $: 'promise' }
  | { $: 'date'; date: string }
  /** A number JSON has no spelling for. */
  | { $: 'number'; text: string }
  | { $: 'page' | 'block'; name?: string; type?: string; key?: string }
  | { $: 'media'; name?: string; type?: string; key?: string; url?: string }
  /** What a block editor holds. */
  | { $: 'blocks'; count: number }
  | { $: 'object'; name?: string }
  | { $: 'circular' }
  /** Too deep, or past what one report holds. */
  | { $: 'large' }
  /** The rest of a list. */
  | { $: 'more'; count: number }

/** A value as a report holds it. An object's own name beginning with `$` has another put before it. */
export type ReportValue =
  | string
  | number
  | boolean
  | null
  | ReportValue[]
  | ReportNote
  | { [name: string]: ReportValue }

export type ReportComponentKind =
  | 'template'
  | 'layout'
  | 'block'
  | 'form'
  | 'part'
  | 'island'
  | 'extension'
  | 'component'

/** The page or block a component was drawn for. */
export interface ReportSubject {
  kind: 'page' | 'block'
  key: string
  type: string | null
  /** What its type is called. */
  typeName?: string
  /** A page's name. */
  name?: string
}

/** One time a component was drawn. */
export interface ReportDrawing {
  /** Its number: in the page as `<!--c:12-->` before it and `<!--/c:12-->` after, where `placed`. */
  id: number
  placed: boolean
  /** The number of the drawing it is in; null at the root. */
  within: number | null
  /** The number of the drawing whose code wrote it, which need not be the one it is in. */
  by: number | null
  props: { [name: string]: ReportValue }
  of?: ReportSubject
  /** From its call to its answer; null where it had not answered when the render stopped. */
  ms: number | null
  /** It drew nothing. */
  empty: boolean
  /** What it threw. */
  threw?: string
}

/** A component, and every time it was drawn here: more than one where a list repeats it. */
export interface ReportComponent {
  name: string
  kind: ReportComponentKind
  /** Its file, as `components/shared/card.tsx`; null where it could not be told. */
  file: string | null
  /** The extension that draws it. */
  extension?: string
  /** A block whose type has no component. */
  missing?: true
  /** Its file is one the workspace changed. */
  changed?: true
  drawings: ReportDrawing[]
  children: ReportComponent[]
}

/**
 * Where a property's value came from: its own; another language's, or a page's above it, which its
 * template said to fall back to; what the template gives for none; or nowhere.
 */
export type ReportSource = 'own' | 'language' | 'ancestor' | 'default' | 'nothing'

/** A property as its template read it, or as `value()` gives it where none did. */
export interface ReportProperty {
  alias: string
  value: ReportValue
  from: ReportSource
  /** The language the value is in, null for all of them; absent for a default and for nothing. */
  culture?: string | null
  /** The page above that it came from, and its key. */
  page?: string
  pageKey?: string
}

export interface ReportElement {
  type: string | null
  properties: ReportProperty[]
}

/** A dictionary item a render read. */
export interface ReportWord {
  key: string
  value: ReportValue
  /** The language it was read in. */
  wanted: string | null
  /** The language its words are in, another than `wanted` where it fell back; null for no words. */
  culture: string | null
}

/** What a page was given, and what else its render read (story 801). */
export interface ReportData {
  properties: ReportProperty[]
  /** Each block drawn, by its key. */
  blocks: { [key: string]: ReportElement & { settings?: ReportElement } }
  /** The language it was drawn in; null on a site with none. */
  language: string | null
  /** A member of these groups; null signed out. */
  visitor: { groups: string[] } | null
  /** The aliases read of the site's settings. */
  settings: string[]
  dictionary: ReportWord[]
}

/** A middleware of the page's address (story 805), in the order the chain has it. */
export interface ReportMiddleware {
  name: string
  stage: MiddlewareStage
  /** Whether it ran as this page was drawn. One that did not has a matcher that takes the address. */
  ran: boolean
}

/** What a signed-out visitor is sent at the page's address, as it is published (story 805). */
export interface ReportVisitor {
  /** `redirected`: the page sends them on. `notRendered`: it could not be drawn to tell. */
  status: 'shared' | 'notShared' | 'membersOnly' | 'unpublished' | 'redirected' | 'notRendered'
  /** The `Cache-Control` it is sent with; none where the site says nothing. */
  cacheControl?: string
  /** How many seconds a shared copy is used without asking again; null where none are said. */
  keptFor: number | null
  /** The files that make the page each signed-in member's own, as `components/shared/hello.tsx`. */
  memberFiles: string[]
  location?: string
  message?: string
}

/** How the page's address was matched, and what a visitor there is sent (story 805). */
export interface ReportRoute {
  /** The path; null for a page with no address yet. */
  address: string | null
  /** The domain it matched, as the site has it; null where it matched none. */
  domain: string | null
  language: { code: string; name: string } | null
  /** What the page's type is called. */
  typeName: string | null
  /** What drew it; null where its type has none. An extension's has no file. */
  template: { file: string | null; extension?: string } | null
  middleware: ReportMiddleware[]
  /** Why the middleware could not be loaded, which a visitor is answered with an error for. */
  middlewareError?: string
  visitor: ReportVisitor
}

/** A lookup a component made (story 804). */
export interface ReportLookup {
  kind: 'site' | 'query' | 'search'
  /** What of `site()` was called, as `media.get`; a named query, as `news.latest`; or `search`. */
  name: string
  args: ReportValue[]
  /** From its call to its answer; null where it had not answered when the render stopped. */
  ms: number | null
}

/** The lookups one drawing's code made. */
export interface ReportLookups {
  /** The drawing's number; null for the page's `generateMetadata`, which no component calls. */
  by: number | null
  count: number
  /** How much of its own time was waiting on them, those under way at once counted once. */
  ms: number
  /** The slowest first; fewer than `count` where the render made more than a report lists. */
  lookups: ReportLookup[]
}

/** What the render's time went on, beside each drawing's own `ms` (story 804). */
export interface ReportTiming {
  lookups: ReportLookups[]
  /** The page's `generateMetadata`, where its template has one. */
  metadata?: { ms: number | null }
}

export interface DeveloperReport {
  version: typeof DEVELOPER_REPORT_VERSION
  id: string
  /** When the page was drawn, as an ISO date. */
  made: string
  page: { key: string; name: string; type: string; culture: string | null; url: string | null }
  /** The workspace it was drawn in; null in Main. */
  workspace: { key: string; name: string } | null
  /** `outcome`: its code answered with a redirect or a refusal. */
  status: 'drawn' | 'outcome' | 'failed' | 'noTemplate'
  /** `by` is the number of the drawing whose code answered. */
  outcome?: { status: number; location?: string; by?: number }
  error?: { message: string; location?: string }
  /** The whole render. */
  ms: number
  components: ReportComponent[]
  data?: ReportData
  /** What the posts of the page's newest preview did, newest first: added as it is read, never kept. */
  activity?: ReportPost[]
  /** What its code logged, and Crombolo of it (story 803). */
  logs?: ReportLogs
  timing?: ReportTiming
  route?: ReportRoute
  /** What is wrong with its code (story 806). */
  problems?: ReportProblems
  /** What its head says (story 807); absent where no page was drawn. */
  head?: ReportHead
  /** What someone who edits the page is shown of it (story 582), in a preview's report. */
  tools?: PageTools
}

/** A field, or a whole block or page where it names none, that part of a page came from (story 582). */
export interface ReportFieldTarget {
  kind: 'page' | 'element'
  /** The page's or Library item's; null for one that could not be told. */
  key: string | null
  /** Its type's alias. */
  type: string | null
  culture: string | null
  /** The blocks it is in, the outermost first, each with the field that holds it. */
  blocks: Array<{ alias: string; key: string; type: string | null }>
  alias?: string
  /** What the field said, where it is in no block. */
  said?: string
  /** The field is one of the innermost block's settings: the alias of their type. */
  settings?: string | null
}

/** Which field each marked part of a page came from: as `<!--f:12-->` before it and `<!--/f:12-->` after. */
export interface ReportFields {
  targets: ReportFieldTarget[]
  /** The place in `targets` of each mark's, by the mark's number less one. */
  marks: number[]
  /** The same, of what the head says, by its text. */
  head: { [text: string]: number }
}

/** What a render hands back for its report: all but what the server knows. */
export type DrawnReport = Pick<
  DeveloperReport,
  'error' | 'ms' | 'components' | 'data' | 'timing'
> & {
  template?: ReportRoute['template']
  outcomeBy?: number
  fields?: ReportFields
  /** What its components said was missing as they drew. */
  missed?: ReportProblem[]
}

// ------------------------------------------------------------------ markers

const MARKER = /<!--\/?[cf]:\d+-->/g

/** A developer render's page as any other render draws it. */
export const withoutMarkers = (html: string): string => html.replace(MARKER, '')

// ------------------------------------------------------------------ values

const MOST_TEXT = 500
const MOST_ITEMS = 50
const MOST_DEEP = 6
/** What the values of one report come to, roughly, in characters. */
const MOST_VALUES = 400_000

export interface ReportWriterOptions {
  /** What an object of a kind the caller knows is called; undefined for one it does not. */
  describe?: (value: object) => ReportNote | undefined
  most?: number
}

/** Writes the values of one report, withholding by name and keeping to a size over all of them. */
export function reportWriter(options: ReportWriterOptions = {}) {
  let left = options.most ?? MOST_VALUES

  const spend = <T extends ReportValue>(value: T, size: number): T => {
    left -= size
    return value
  }

  const write = (value: unknown, depth: number, seen: readonly object[]): ReportValue => {
    if (left <= 0) return { $: 'large' }
    if (value === null || value === undefined) return spend(null, 4)
    switch (typeof value) {
      case 'string':
        return value.length > MOST_TEXT
          ? spend({ $: 'text', start: value.slice(0, MOST_TEXT), length: value.length }, MOST_TEXT)
          : spend(value, value.length + 2)
      case 'boolean':
        return spend(value, 5)
      case 'number':
        return spend(Number.isFinite(value) ? value : { $: 'number', text: String(value) }, 8)
      case 'bigint':
        return spend({ $: 'number', text: String(value) }, 20)
      case 'symbol':
        return spend({ $: 'object', name: 'Symbol' }, 20)
      case 'function':
        return spend({ $: 'function', ...(value.name ? { name: value.name } : {}) }, 30)
    }
    const object = value as object
    if (seen.includes(object)) return spend({ $: 'circular' }, 16)
    const known = options.describe?.(object)
    if (known) return spend(known, 60)
    if (object instanceof Promise) return spend({ $: 'promise' }, 16)
    if (object instanceof Date)
      return Number.isNaN(object.getTime())
        ? spend({ $: 'object', name: 'Date' }, 20)
        : spend({ $: 'date', date: object.toISOString() }, 30)
    if (depth >= MOST_DEEP) return spend({ $: 'large' }, 12)
    const within = [...seen, object]
    if (Array.isArray(object) || object instanceof Set) {
      const all = Array.isArray(object) ? object : [...object]
      const items = all.slice(0, MOST_ITEMS).map((item) => write(item, depth + 1, within))
      return all.length > MOST_ITEMS
        ? [...items, { $: 'more', count: all.length - MOST_ITEMS }]
        : items
    }
    if (object instanceof Map)
      return named(
        [...object].map(([name, item]) => [String(name), () => item] as const),
        depth,
        within,
      )
    const proto = Object.getPrototypeOf(object)
    if (proto !== Object.prototype && proto !== null)
      return spend({ $: 'object', name: String(proto?.constructor?.name ?? 'Object') }, 30)
    // An accessor is not read: reading may do something.
    const own = Object.entries(Object.getOwnPropertyDescriptors(object)).filter(
      ([, one]) => one.enumerable,
    )
    const label = own.find(([name]) => name === 'name' || name === 'alias')?.[1].value
    const secret = typeof label === 'string' && namesASecret(label)
    return named(
      own.map(([name, one]) => [
        name,
        () => (one.get ? GETTER : one.value),
        secret && name === 'value',
      ]),
      depth,
      within,
    )
  }

  const named = (
    entries: ReadonlyArray<readonly [string, () => unknown, boolean?]>,
    depth: number,
    seen: readonly object[],
  ): { [name: string]: ReportValue } => {
    const written: Array<[string, ReportValue]> = []
    for (const [name, read, secret] of entries.slice(0, MOST_ITEMS)) {
      const value = read()
      if (value === undefined) continue
      left -= name.length + 4
      written.push([
        name.startsWith('$') ? `$${name}` : name,
        value !== null && (secret || namesASecret(name))
          ? { $: 'withheld' }
          : value === GETTER
            ? { $: 'function', name: 'get' }
            : write(value, depth + 1, seen),
      ])
    }
    if (entries.length > MOST_ITEMS)
      written.push(['$more', { $: 'more', count: entries.length - MOST_ITEMS }])
    return Object.fromEntries(written)
  }

  return {
    /** A value, by the name it was given under. */
    value: (name: string, value: unknown): ReportValue =>
      value !== null && value !== undefined && namesASecret(name)
        ? { $: 'withheld' }
        : write(value, 0, []),
    /** A component's props; those that are undefined, and its `key`, are left out. */
    props: (props: Readonly<Record<string, unknown>>): { [name: string]: ReportValue } => {
      const { key: _, ...given } = props
      return named(
        Object.entries(given).map(([name, value]) => [name, () => value] as const),
        0,
        [],
      )
    },
  }
}

const GETTER = Symbol('getter')

export type ReportWriter = ReturnType<typeof reportWriter>

const isNote = (value: object): value is ReportNote =>
  typeof (value as { $?: unknown }).$ === 'string'

/** A value on one line, as a person reads it; not cut. */
export function reportText(value: ReportValue): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (value === null || typeof value !== 'object') return String(value)
  if (Array.isArray(value)) return `[${value.map(reportText).join(', ')}]`
  if (!isNote(value))
    return `{${Object.entries(value)
      .map(([name, one]) =>
        name === '$more' ? reportText(one) : `${name.replace(/^\$/, '')}: ${reportText(one)}`,
      )
      .join(', ')}}`
  switch (value.$) {
    case 'withheld':
      return 'Withheld'
    case 'text':
      return `${JSON.stringify(value.start)}… (${value.length} characters)`
    case 'date':
      return value.date
    case 'number':
      return value.text
    case 'more':
      return `…${value.count} more`
    case 'blocks':
      return `${value.count} ${value.count === 1 ? 'block' : 'blocks'}`
    case 'media':
      if (value.url) return value.url
      return `(media${value.name ? ` ${JSON.stringify(value.name)}` : ''})`
    case 'page':
    case 'block':
      return `(${value.$}${value.name ? ` ${JSON.stringify(value.name)}` : value.type ? ` ${value.type}` : ''})`
    case 'function':
    case 'object':
      return `(${value.$}${value.name ? ` ${value.name}` : ''})`
    default:
      return `(${value.$})`
  }
}
