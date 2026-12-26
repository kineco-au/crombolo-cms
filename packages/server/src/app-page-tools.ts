/**
 * Page tools for a page an app draws (story 827): what the script in it says of the page, taken as
 * words to look up and nothing more, and what it is told to look for: the words and pictures of the
 * page's fields, by number. docs/delivery-api.md, "Click to edit in an app".
 */
import { namesASecret, type PageTools } from '@crombolo/common'
import { normaliseUuid } from '@crombolo/core'
import { decodeEntities } from '@crombolo/data'
import {
  type FieldsSaid,
  type NamedField,
  type PublishedCache,
  type PublishedContent,
  SEO_ALIASES,
} from '@crombolo/render'

export interface HeadTag {
  tag: string
  attributes: Record<string, string>
  text: string
}

/** What the app says of the page it shows, and the page the preview window was opened for. */
export interface AppPage {
  path: string
  /** The page's own id, where the app gives it. */
  item: string | null
  names: NamedField[]
  head: HeadTag[]
  opened: { key: string; culture: string | null }
}

/** Something to look for in the page: its number, its words or picture, and where its field is. */
export interface AppPart {
  id: number
  text?: string
  picture?: string
  /** The page or Library item, then each block it is in, the outermost first. */
  at: string[]
}

export interface AppParts {
  parts: AppPart[]
  /** The number of each block, and of each other page and Library item, with its place. */
  wholes: Array<Pick<AppPart, 'id' | 'at'>>
  /** The same for each field the app named, in the order it named them; null for none. */
  named: Array<Pick<AppPart, 'id' | 'at'> | null>
}

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i
const ALIAS = /^[\w.-]{1,255}$/
const HEAD_TAGS = new Set(['title', 'meta', 'link', 'script'])
const HEAD_ATTRIBUTES = ['name', 'property', 'content', 'rel', 'href', 'hreflang', 'type']

const MOST_NAMES = 500
const MOST_HEAD = 100
const MOST_SAID = 20_000
/** The largest message an app's page is read from. */
const MOST_APP_PAGE = 1_000_000

const textOf = (value: unknown, most = MOST_SAID): string | undefined =>
  typeof value === 'string' ? value.slice(0, most) : undefined
const keyOf = (value: unknown): string | null =>
  typeof value === 'string' && UUID.test(value) ? normaliseUuid(value) : null
const listOf = (value: unknown, most: number): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.slice(0, most).map((one) => (typeof one === 'object' && one !== null ? { ...one } : {}))
    : []

/** The body the back office sends on, as far as it is one. Pure. */
export function appPageFrom(body: string): AppPage | undefined {
  if (body.length > MOST_APP_PAGE) return undefined
  let said: Record<string, unknown>
  try {
    said = Object(JSON.parse(body))
  } catch {
    return undefined
  }
  const key = keyOf(said.id)
  const path = textOf(said.path, 2000)
  if (!key || !path?.startsWith('/')) return undefined
  return {
    path,
    item: keyOf(said.item),
    // Each keeps its place, which the answer goes by.
    names: listOf(said.names, MOST_NAMES).map(({ item, field }) => ({
      item: keyOf(item) ?? (item === undefined || item === null ? null : ''),
      field: typeof field === 'string' && ALIAS.test(field) ? field : null,
    })),
    head: listOf(said.head, MOST_HEAD).flatMap(({ tag, attributes, text }) => {
      if (typeof tag !== 'string' || !HEAD_TAGS.has(tag)) return []
      const given = (attributes ?? {}) as Record<string, unknown>
      return {
        tag,
        attributes: Object.fromEntries(
          HEAD_ATTRIBUTES.flatMap((name) => {
            const value = Object.hasOwn(given, name) ? textOf(given[name]) : undefined
            return value === undefined ? [] : [[name, value]]
          }),
        ),
        text: textOf(text) ?? '',
      }
    }),
    opened: { key, culture: textOf(said.culture, 20) || null },
  }
}

const escaped = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

/** The head the app said, as markup for `reportHead`, which reads it and nobody else does. Pure. */
export const headHtml = (head: readonly HeadTag[]): string =>
  `<html><head>${head
    .map(({ tag, attributes, text }) => {
      const given = Object.entries(attributes)
        .map(([name, value]) => ` ${name}="${escaped(value)}"`)
        .join('')
      if (tag === 'meta' || tag === 'link') return `<${tag}${given}>`
      // A script's text is not decoded; in JSON a `<` may be written so.
      const inside = tag === 'script' ? text.replaceAll('<', '\\u003c') : escaped(text)
      return `<${tag}${given}>${inside}</${tag}>`
    })
    .join('')}</head></html>`

/** What the head says in words, for the fields it came from. Pure. */
export const headWords = (head: readonly HeadTag[]): string[] =>
  head.flatMap(({ tag, attributes, text }) =>
    tag === 'title' ? [text] : tag === 'meta' && attributes.content ? [attributes.content] : [],
  )

const pathOf = (url: string) => {
  const path = url.replace(/^(?:https?:)?\/\/[^/]*/i, '').split(/[?#]/)[0] || '/'
  let plain = path
  try {
    plain = decodeURI(path)
  } catch {}
  return plain.toLowerCase().replace(/(?<=.)\/+$/, '')
}

/** The page an app shows, with its language: by the item it names, its address, or the page opened. */
export async function pageShown(
  cache: PublishedCache,
  host: string,
  { path, item, opened }: AppPage,
): Promise<{ key: string; culture: string | null } | undefined> {
  const at = pathOf(path)
  const here = async (key: string) => {
    const all = (await cache.urls(key)).filter(({ url }) => pathOf(url) === at)
    const found = all.find(({ culture }) => culture === opened.culture) ?? all[0]
    return found && { key, culture: found.culture }
  }
  if (item && (await cache.byKey(item, opened.culture)))
    return (await here(item)) ?? { key: item, culture: opened.culture }
  const asOpened = await here(opened.key)
  if (asOpened) return asOpened
  const found = await cache.resolve(host, path)
  if (found) return { key: found.content.key, culture: found.culture }
  // On a site with a hostname for each language, none of which is the app's.
  const other = (await cache.contentIn(opened.culture)).find(({ url }) => pathOf(url) === at)
  return other && { key: other.key, culture: opened.culture }
}

/** The pages one may show something of: the site's settings, those above it, then those below. */
export async function pagesRound(
  cache: PublishedCache,
  page: PublishedContent,
  culture: string | null,
): Promise<PublishedContent[]> {
  const navigation = await cache.navigation(culture)
  const above = navigation.ancestors(page)
  const settings = await cache.settings((above.at(-1) ?? page).key, culture)
  const below = (await cache.contentIn(culture))
    .filter(({ path }) => path.startsWith(`${page.path},`))
    .sort((a, b) => a.level - b.level)
  return [...(settings ? [settings] : []), ...above, ...below]
}

/** What the script looks for is no longer than this, and a field of more is found by its block. */
const MOST_WORDS = 5000
const MOST_PARTS = 5000

const BLOCK_LEVEL =
  /<\/?(?:address|article|aside|blockquote|br|caption|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)\b[^>]*>/gi

const inOneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Markup's words, in the pieces an app draws them in. Pure. */
export const piecesOf = (html: string): string[] =>
  html
    .replace(/\s+/g, ' ')
    .replace(BLOCK_LEVEL, '\n')
    .replace(/<[^>]*(?:>|$)/g, '')
    .split('\n')
    .map((piece) => inOneLine(decodeEntities(piece)))
    .filter((piece) => piece !== '')

/** A figure of a few digits is on a page for many reasons. */
const tellsAField = (text: string) =>
  text.length <= MOST_WORDS && (/\p{L}/u.test(text) || text.length > 3)

const NEVER_DRAWN: ReadonlySet<string> = new Set(Object.values(SEO_ALIASES))

/** What the app is told: of what this person may open alone, as `tools` has it, and no field's name. */
export function appParts(
  { said, wholes, named }: Pick<FieldsSaid, 'said' | 'wholes' | 'named'>,
  tools: Pick<PageTools, 'targets' | 'marks'>,
): AppParts {
  const at = (mark: number): string[] | undefined => {
    const target = tools.targets[tools.marks[mark] ?? -1]
    return (
      target && [target.key, ...target.blocks.map(({ key }) => key)].map((key) => key.toLowerCase())
    )
  }
  const placed = (id: number) => {
    const place = at(id)
    return place ? { id, at: place } : null
  }
  const parts: AppPart[] = []
  for (const { as, words, alias, mark } of said) {
    const place = at(mark)
    if (!place || NEVER_DRAWN.has(alias) || namesASecret(alias)) continue
    const pieces =
      as === 'picture'
        ? [{ picture: words }]
        : (as === 'markup'
            ? piecesOf(words)
            : /^\s*</.test(words)
              ? []
              : [...new Set([inOneLine(words), ...words.split('\n').map(inOneLine)])]
          )
            .filter(tellsAField)
            .map((text) => ({ text }))
    for (const piece of pieces) parts.push({ id: mark, ...piece, at: place })
  }
  return {
    parts: parts.slice(0, MOST_PARTS),
    wholes: [...wholes.values()].flatMap((mark) => placed(mark) ?? []),
    named: named.map((mark) => (mark === undefined ? null : placed(mark))),
  }
}
