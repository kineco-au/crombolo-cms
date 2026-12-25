/**
 * What a page's head says (story 807), read from the page as it was sent, by the parser and not by
 * what a component meant to write. docs/rendering.md, "What a page's head says".
 */
import {
  type ReportHead,
  type ReportHeadEntry,
  type ReportHeadMissing,
  reportWriter,
} from '@crombolo/common'
import { type Db, decodeEntities, LanguageRepository } from '@crombolo/data'
import type { LanguageVersion } from '@crombolo/render'
import { jsonStopAt } from './json-stop.ts'

/** What a head may hold: at anything else a browser starts the body, whatever the page's tags say. */
const IN_HEAD = new Set(
  'html head title meta link script style base noscript noframes template'.split(' '),
)
/** Those whose text is not the page's own. */
const HOLDS_TEXT = new Set(['title', 'script', 'style', 'noscript', 'noframes'])

/** The sharing sites' own names: Open Graph's, with its types', and Twitter's. */
const SHARING = /^(?:og|twitter|fb|article|book|profile|music|video|product):/i

const MARKER = /^(\/?)c:(\d+)$/

const plain = (text: string) => decodeEntities(text).trim()
const words = (text: string) => text.toLowerCase().split(/\s+/)

/** The types of what structured data describes, each once. */
function typesOf(data: unknown): string {
  const things = (Array.isArray(data) ? data : [data]).flatMap((one) =>
    Array.isArray(one?.['@graph']) ? one['@graph'] : [one],
  )
  const types = things
    .flatMap((one) => one?.['@type'] ?? [])
    .filter((one) => typeof one === 'string')
  return [...new Set(types)].join(', ')
}

/** Whether a link is to a language's version: by its tag, by `en` for the only English one, or by its address. */
const linksTo = (
  link: { language: string; href: string },
  version: LanguageVersion,
  versions: readonly LanguageVersion[],
): boolean => {
  const { language, href } = link
  const culture = version.culture.toLowerCase()
  if (language === culture) return true
  if (language === 'x-default') return false
  const [broad] = culture.split('-')
  const alone = versions.filter((one) => one.culture.toLowerCase().split('-')[0] === broad).length
  const covers = culture.startsWith(`${language}-`) || language.startsWith(`${culture}-`)
  return (covers && alone === 1) || sameAddress(href, version.url)
}

const sameAddress = (href: string, url: string): boolean =>
  URL.canParse(href, url) && new URL(href, url).href === new URL(url).href

/** `versions` are the page's languages with their addresses, as `<SeoHead>` offers them. */
export async function readHead(
  html: string,
  versions: readonly LanguageVersion[] = [],
): Promise<ReportHead> {
  const writer = reportWriter()
  const entries: ReportHeadEntry[] = []
  const broken: ReportHeadMissing[] = []
  const links: Array<{ language: string; href: string }> = []
  /** The drawings whose comments are round this place. */
  const drawings: number[] = []
  let over = false
  let templates = 0
  /** The element whose text is being read, and what is done with it. */
  let reading: { text: string; done?: (text: string) => void } | undefined

  const by = () => drawings.at(-1) ?? null
  const add = (
    kind: ReportHeadEntry['kind'],
    value: string,
    wroteBy: number | null,
    name?: string,
  ) => {
    if (value === '') return
    entries.push({
      kind,
      ...(name ? { name } : {}),
      value: writer.value(name ?? kind, value),
      by: wroteBy,
    })
  }
  const finish = () => {
    const was = reading
    reading = undefined
    was?.done?.(was.text)
  }
  const structured = (text: string, from: number | null) => {
    let data: unknown
    try {
      data = JSON.parse(text)
    } catch {
      const stops = jsonStopAt(text) ?? { line: 1, column: 1 }
      broken.push({ kind: 'structuredData', ...stops, by: from })
      return
    }
    entries.push({ kind: 'structuredData', value: writer.value('types', typesOf(data)), by: from })
  }

  const element = (tag: HTMLRewriterTypes.Element) => {
    if (over) return
    const name = tag.tagName.toLowerCase()
    if (templates === 0 && !IN_HEAD.has(name)) {
      over = true
      return
    }
    if (name === 'template') {
      templates++
      tag.onEndTag(() => {
        templates--
      })
      return
    }
    const from = by()
    const said = (attribute: string) => plain(tag.getAttribute(attribute) ?? '')
    if (HOLDS_TEXT.has(name)) {
      const type = said('type').split(';')[0]?.trim().toLowerCase()
      const done =
        templates > 0
          ? undefined
          : name === 'title'
            ? (text: string) => add('title', plain(text).replace(/\s+/g, ' '), from)
            : name === 'script' && type === 'application/ld+json'
              ? (text: string) => structured(text, from)
              : undefined
      reading = { text: '', ...(done ? { done } : {}) }
      tag.onEndTag(finish)
      return
    }
    if (templates > 0) return
    if (name === 'meta') {
      const called = said('property') || said('name')
      if (said('name').toLowerCase() === 'description') add('description', said('content'), from)
      else if (SHARING.test(called)) add('sharing', said('content'), from, called)
    } else if (name === 'link') {
      const rel = words(said('rel'))
      const href = said('href')
      const language = said('hreflang')
      if (rel.includes('canonical')) add('canonical', href, from)
      const type = said('type').toLowerCase()
      // A feed in a language is not the page in it.
      if (!rel.includes('alternate') || !language || !href || (type && type !== 'text/html')) return
      add('language', href, from, language)
      links.push({ language: language.toLowerCase(), href })
    }
  }

  await new HTMLRewriter()
    .on('*', { element })
    .onDocument({
      comments({ text }) {
        const [, closing, number] = MARKER.exec(text) ?? []
        if (over || number === undefined) return
        const id = Number(number)
        if (!closing) drawings.push(id)
        else if (drawings.includes(id)) drawings.length = drawings.lastIndexOf(id)
      },
      text({ text }) {
        if (over) return
        if (reading) reading.text += text
        else if (templates === 0 && text.trim() !== '') over = true
      },
    })
    .transform(new Response(html))
    .text()
  finish()

  const has = (kind: ReportHeadEntry['kind']) => entries.some((one) => one.kind === kind)
  const missing: ReportHeadMissing[] = [
    ...(['title', 'description', 'canonical'] as const).flatMap((kind) =>
      has(kind) ? [] : [{ kind }],
    ),
    ...versions
      .filter((version) => !links.some((link) => linksTo(link, version, versions)))
      .map(({ culture }) => ({ kind: 'language' as const, culture })),
    ...broken,
  ]
  return { missing, entries }
}

/** The same, each language missing by the name the site gives it. */
export async function reportHead(
  db: Db,
  html: string,
  versions: readonly LanguageVersion[],
): Promise<ReportHead> {
  const head = await readHead(html, versions)
  if (!head.missing.some(({ kind }) => kind === 'language')) return head
  const names = new Map(
    (await new LanguageRepository(db).all()).map((one) => [
      one.isoCode.toLowerCase(),
      one.cultureName,
    ]),
  )
  for (const one of head.missing)
    if (one.kind === 'language') {
      const name = names.get(one.culture.toLowerCase())
      if (name) one.name = name
    }
  return head
}
