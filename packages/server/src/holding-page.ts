/**
 * Story 636: the page a server on an older release answers while it stands aside for an
 * upgrade. A site's own, chosen per hostname or language as its not-found page is, collected
 * while the database is still as this server knows it: rendered, then everything it refers to
 * on this site fetched through the server itself and held in memory. Once holding, the server
 * answers from that copy alone. docs/packaging-and-upgrades.md, "A breaking change on
 * several servers".
 */
import type { NotFoundRule } from './config.ts'
import { BUILT_IN_HOLDING_PAGE } from './holding-page-built-in.ts'
import { chooseNotFoundRule } from './seo.ts'

/** Past this a page's files are left out, and past the total, further pages. */
export const HOLDING_PAGE_LIMIT = 20 * 1024 * 1024
export const HOLDING_TOTAL_LIMIT = 100 * 1024 * 1024
/** How long a server may take over its pages, well within what an upgrade waits. */
export const HOLDING_PAGE_MS = 60_000
/** Matches the built-in page's own refresh. */
const RETRY_AFTER_SECONDS = 60

export interface HeldFile {
  type: string
  bytes: Uint8Array
}

export interface HeldPage {
  rule: NotFoundRule
  /** The address it was rendered at, and the hostname its files were fetched on. */
  url: string
  html: string
  /** Its files by path on its hostname. */
  files: Map<string, HeldFile>
  bytes: number
  /** What it refers to that was not taken, and why. */
  left: Array<{ url: string; why: string }>
}

export interface HoldingCopy {
  pages: HeldPage[]
  /** The hostnames and languages bound when it was collected, to choose a page by. */
  domains: Array<{ domainName: string; isoCode: string }>
  bytes: number
  /** Why the built-in page answers, when no page of the site's does. */
  fallback: string | null
}

export interface CollectOptions {
  rules: readonly NotFoundRule[]
  domains: Array<{ domainName: string; isoCode: string }>
  /** A rule's page's address, as visitors on the hostname reach it; undefined when it has none. */
  urlOf(rule: NotFoundRule): Promise<string | undefined>
  /** The server answering a request, as a visitor's would be answered. */
  fetch(request: Request): Promise<Response>
  /** The hostname a rule with none is fetched on. */
  defaultHost: string
  pageLimit?: number
  totalLimit?: number
}

const HTML_REFS =
  /<(?:link|script|img|source|video|audio|input)\b[^>]*?\s(?:href|src|poster)\s*=\s*("([^"]*)"|'([^']*)')/gi
const SRCSET = /\ssrcset\s*=\s*("([^"]*)"|'([^']*)')/gi
const CSS_REFS = /url\(\s*(['"]?)([^'")]+)\1\s*\)|@import\s+(['"])([^'"]+)\3/gi
const INLINE_CSS = /<style\b[^>]*>([\s\S]*?)<\/style>|\sstyle\s*=\s*"([^"]*)"/gi

/** The addresses a page's markup refers to for itself to show: not its links to other pages. Pure. */
export function referencesInHtml(html: string): string[] {
  const found = new Set<string>()
  for (const match of html.matchAll(HTML_REFS)) found.add(match[2] ?? match[3] ?? '')
  for (const match of html.matchAll(SRCSET))
    for (const part of (match[2] ?? match[3] ?? '').split(','))
      found.add(part.trim().split(/\s+/)[0] ?? '')
  for (const match of html.matchAll(INLINE_CSS))
    for (const ref of referencesInCss(match[1] ?? match[2] ?? '')) found.add(ref)
  return [...found].filter(Boolean)
}

/** The addresses a stylesheet refers to: its imports, fonts and images. Pure. */
export function referencesInCss(css: string): string[] {
  const found = new Set<string>()
  for (const match of css.matchAll(CSS_REFS)) found.add((match[2] ?? match[4] ?? '').trim())
  return [...found].filter((ref) => ref && !ref.startsWith('data:') && !ref.startsWith('#'))
}

/** A reference as a path on the page's own hostname, or undefined for another site's. Pure. */
function ownPath(ref: string, base: URL): string | undefined {
  if (ref.startsWith('data:') || ref.startsWith('#') || ref.startsWith('mailto:')) return undefined
  let url: URL
  try {
    url = new URL(ref, base)
  } catch {
    return undefined
  }
  if (url.host !== base.host) return undefined
  return url.pathname + url.search
}

/** Every holding page the rules name, with what each uses, within the limits. */
export async function collectHoldingPages(options: CollectOptions): Promise<HoldingCopy> {
  const pageLimit = options.pageLimit ?? HOLDING_PAGE_LIMIT
  const totalLimit = options.totalLimit ?? HOLDING_TOTAL_LIMIT
  const pages: HeldPage[] = []
  let total = 0
  const problems: string[] = []
  for (const rule of options.rules) {
    const address = await options.urlOf(rule)
    if (!address) {
      problems.push(`the page ${rule.document} is not published`)
      continue
    }
    const host = rule.host ?? hostFor(rule.culture, options.domains) ?? options.defaultHost
    const base = new URL(address, `http://${host}`)
    const answer = await options.fetch(new Request(base, { headers: { accept: 'text/html' } }))
    if (answer.status !== 200) {
      problems.push(`${base.pathname} answered ${answer.status}`)
      continue
    }
    const html = await answer.text()
    const page: HeldPage = {
      rule,
      url: base.href,
      html,
      files: new Map(),
      bytes: html.length,
      left: [],
    }
    const queue = referencesInHtml(html).map((ref) => ({ ref, from: base }))
    const seen = new Set<string>()
    while (queue.length > 0) {
      const { ref, from } = queue.shift() as { ref: string; from: URL }
      const path = ownPath(ref, from)
      if (!path) {
        if (/^(https?:)?\/\//i.test(ref)) page.left.push({ url: ref, why: 'on another site' })
        continue
      }
      if (seen.has(path)) continue
      seen.add(path)
      const fileUrl = new URL(path, base)
      const got = await options.fetch(new Request(fileUrl))
      if (got.status !== 200 || got.headers.get('cache-control')?.includes('private')) {
        page.left.push({
          url: path,
          why: got.status === 200 ? 'not public' : `answered ${got.status}`,
        })
        continue
      }
      const bytes = new Uint8Array(await got.arrayBuffer())
      if (page.bytes + bytes.length > pageLimit || total + page.bytes + bytes.length > totalLimit) {
        page.left.push({ url: path, why: 'past the size limit' })
        continue
      }
      const type = got.headers.get('content-type') ?? 'application/octet-stream'
      page.files.set(path, { type, bytes })
      page.bytes += bytes.length
      if (type.includes('css'))
        for (const inner of referencesInCss(new TextDecoder().decode(bytes)))
          queue.push({ ref: inner, from: fileUrl })
    }
    total += page.bytes
    pages.push(page)
  }
  const fallback =
    pages.length > 0
      ? null
      : options.rules.length === 0
        ? 'no holding page is chosen'
        : problems.join('; ')
  return { pages, domains: options.domains, bytes: total, fallback }
}

/** A hostname bound to a language, to fetch a page chosen for that language on. Pure. */
function hostFor(
  culture: string | undefined,
  domains: ReadonlyArray<{ domainName: string; isoCode: string }>,
): string | undefined {
  if (!culture) return undefined
  const bound = domains.find(
    (d) => d.isoCode.toLowerCase() === culture.toLowerCase() && !d.domainName.startsWith('/'),
  )
  return bound?.domainName.split('/')[0]
}

/** The language a request is in, by the longest hostname or path a language is bound to. Pure. */
export function cultureOfRequest(
  domains: ReadonlyArray<{ domainName: string; isoCode: string }>,
  host: string,
  pathname: string,
): string | null {
  const bare = host.toLowerCase().replace(/:\d+$/, '')
  const asked = `${bare}${pathname.toLowerCase()}`
  let best: { length: number; culture: string } | undefined
  for (const domain of domains) {
    const name = domain.domainName.toLowerCase().replace(/\/+$/, '')
    const candidate = name.startsWith('/') ? `${bare}${name}` : name
    const matches =
      asked === candidate || asked.startsWith(`${candidate}/`) || asked === `${candidate}/`
    if (matches && (!best || candidate.length > best.length))
      best = { length: candidate.length, culture: domain.isoCode }
  }
  return best?.culture ?? null
}

/** The answer to any request while holding: a held file at its address, else the page. Pure. */
export function holdingResponse(copy: HoldingCopy | undefined, request: Request): Response {
  const url = new URL(request.url)
  const host = request.headers.get('host') ?? url.host
  const pages = copy?.pages ?? []
  const culture = copy ? cultureOfRequest(copy.domains, host, url.pathname) : null
  const rule = chooseNotFoundRule(
    pages.map((p) => p.rule),
    host,
    culture,
  )
  const page = pages.find((p) => p.rule === rule)
  const file = page?.files.get(url.pathname + url.search) ?? page?.files.get(url.pathname)
  if (file)
    return new Response(file.bytes as Uint8Array<ArrayBuffer>, {
      headers: { 'content-type': file.type, 'cache-control': 'no-store' },
    })
  return new Response(page?.html ?? BUILT_IN_HOLDING_PAGE, {
    status: 503,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'retry-after': String(RETRY_AFTER_SECONDS),
    },
  })
}
