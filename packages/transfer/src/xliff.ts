/**
 * A translation job as XLIFF 2.0 (story 585), out and back: a `<file>` for each page, a
 * `<unit>` for each text, and rich text's tags as inline codes, which hold what they stand for
 * so a translator's tool can show it, and are read back from the text as it was sent. Pure.
 */
import { childrenNamed, escapeXml, parseXml, type XmlElement, XmlError } from './xml.ts'

export interface XliffUnit {
  label: string
  kind: 'text' | 'html'
  text: string
}

export interface XliffJob {
  id: string
  sourceLanguage: string
  language: string
  items: ReadonlyArray<{ key: string; name: string; units: readonly XliffUnit[] }>
}

export interface XliffReturn {
  /** By item, then by unit, as the job has them: the translated text, or why it was not taken. */
  items: Array<Array<{ text: string } | { problem: string } | undefined>>
}

export class XliffRefused extends Error {}

const NAMESPACE = 'urn:oasis:names:tc:xliff:document:2.0'
const VOID = new Set(
  'area base br col embed hr img input link meta param source track wbr'.split(' '),
)
const HTML_TOKEN = /<!--[\s\S]*?-->|<\/?[A-Za-z][^\s/>]*(?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</g

type Piece =
  | { text: string }
  | { code: number; kind: 'open' | 'close' | 'alone'; markup: string; pair?: number }

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

const fromHtml = (text: string) =>
  text.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (entity, name: string) => {
    if (!name.startsWith('#')) return NAMED[name.toLowerCase()] ?? entity
    const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
  })

// An entity `fromHtml` left as written is still one.
const toHtml = (text: string) =>
  text
    .replace(/&(?![a-z][a-z0-9]*;)/gi, '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll(' ', '&nbsp;')

/** Markup as text and numbered codes; a tag with no partner stands alone. */
function pieces(markup: string): Piece[] {
  const out: Piece[] = []
  const opened: Array<{ name: string; at: number }> = []
  let codes = 0
  for (const [token] of markup.matchAll(HTML_TOKEN)) {
    const tag = /^<(\/?)([A-Za-z][^\s/>]*)/.exec(token)
    if (!tag && !token.startsWith('<!--')) {
      out.push({ text: fromHtml(token) })
      continue
    }
    const name = (tag?.[2] ?? '').toLowerCase()
    const at = out.length
    if (tag?.[1]) {
      const from = opened.findLastIndex((o) => o.name === name)
      const partner = opened[from]
      if (partner) {
        // What was opened inside it and never closed stands alone.
        opened.length = from
        const open = out[partner.at] as Extract<Piece, { code: number }>
        open.kind = 'open'
        out.push({ code: ++codes, kind: 'close', markup: token, pair: open.code })
        continue
      }
    } else if (tag && !VOID.has(name) && !token.endsWith('/>')) opened.push({ name, at })
    out.push({ code: ++codes, kind: 'alone', markup: token })
  }
  return out
}

function inline(unit: XliffUnit): { data: string[]; source: string } {
  if (unit.kind === 'text') return { data: [], source: escapeXml(unit.text) }
  const parts = pieces(unit.text)
  const data: string[] = []
  const closing = new Map(
    parts.flatMap((p) => ('code' in p && p.pair !== undefined ? [[p.pair, p.code] as const] : [])),
  )
  const source = parts
    .map((part) => {
      if ('text' in part) return escapeXml(part.text)
      data.push(`<data id="d${part.code}">${escapeXml(part.markup)}</data>`)
      if (part.kind === 'open')
        return `<pc id="${part.code}" canCopy="no" canDelete="no" dataRefStart="d${part.code}" dataRefEnd="d${closing.get(part.code)}">`
      if (part.kind === 'close') return '</pc>'
      return `<ph id="${part.code}" canCopy="no" canDelete="no" dataRef="d${part.code}"/>`
    })
    .join('')
  return { data, source }
}

const originalOf = (job: string, key: string) => `crombolo:${job}/${key}`

export function writeXliff(job: XliffJob): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<xliff xmlns="${NAMESPACE}" version="2.0" srcLang="${escapeXml(job.sourceLanguage)}" trgLang="${escapeXml(job.language)}">`,
  ]
  for (const [i, item] of job.items.entries()) {
    lines.push(
      `  <file id="f${i + 1}" original="${originalOf(job.id, item.key)}">`,
      `    <notes><note>${escapeXml(item.name)}</note></notes>`,
    )
    for (const [u, unit] of item.units.entries()) {
      const { data, source } = inline(unit)
      lines.push(
        `    <unit id="u${u + 1}" name="${escapeXml(unit.label)}">`,
        ...(data.length > 0 ? [`      <originalData>${data.join('')}</originalData>`] : []),
        `      <segment id="s1"><source xml:space="preserve">${source}</source></segment>`,
        '    </unit>',
      )
    }
    lines.push('  </file>')
  }
  return `${lines.join('\n')}\n</xliff>\n`
}

/** A unit's target, its segments joined as a tool may have split them; undefined with none. */
function targetOf(unit: XmlElement): Array<XmlElement | string> | 'part' | undefined {
  const parts = unit.children.filter(
    (c): c is XmlElement => typeof c !== 'string' && /^(segment|ignorable)$/.test(c.name),
  )
  const out: Array<XmlElement | string> = []
  let translated = 0
  let lacking = 0
  for (const part of parts) {
    const target = childrenNamed(part, 'target')[0]
    if (target) out.push(...target.children)
    else if (part.name === 'ignorable')
      out.push(...(childrenNamed(part, 'source')[0]?.children ?? []))
    if (part.name === 'segment') target ? translated++ : lacking++
  }
  if (translated === 0) return undefined
  return lacking > 0 ? 'part' : out
}

const FORMATTING = 'Its formatting does not match the text that was sent.'

function textOf(unit: XliffUnit, target: Array<XmlElement | string>): string | undefined {
  const codes = new Map<number, Extract<Piece, { code: number }>>()
  const closing = new Map<number, number>()
  if (unit.kind === 'html')
    for (const piece of pieces(unit.text))
      if ('code' in piece) {
        codes.set(piece.code, piece)
        if (piece.pair !== undefined) closing.set(piece.pair, piece.code)
      }
  const used = new Set<number>()
  const open: number[] = []
  let fits = true
  const tag = (id: number | undefined, kind: 'open' | 'close' | 'alone'): string => {
    const code = id === undefined ? undefined : codes.get(id)
    if (!code || code.kind !== kind || used.has(code.code)) {
      fits = false
      return ''
    }
    used.add(code.code)
    if (kind === 'open') open.push(code.code)
    // Tags must close in the order they opened, or the markup would be another's.
    if (kind === 'close' && open.pop() !== code.pair) fits = false
    return code.markup
  }
  const write = (children: Array<XmlElement | string>): string =>
    children
      .map((child) => {
        if (typeof child === 'string') return unit.kind === 'html' ? toHtml(child) : child
        const id = Number(child.attributes.id)
        switch (child.name) {
          case 'pc':
            return tag(id, 'open') + write(child.children) + tag(closing.get(id), 'close')
          case 'ph':
            return tag(id, 'alone')
          case 'sc':
            return tag(id, 'open')
          case 'ec':
            return tag(closing.get(Number(child.attributes.startRef ?? id)), 'close')
          case 'cp':
            return String.fromCodePoint(Number.parseInt(child.attributes.hex ?? '20', 16) || 32)
          case 'mrk':
            return write(child.children)
          case 'sm':
          case 'em':
            return ''
          default:
            fits = false
            return ''
        }
      })
      .join('')
  const text = write(target)
  return fits && used.size === codes.size ? text : undefined
}

/** The jobs a file says it is for, by its files' `original`; refuses one that cannot be read. */
export function xliffJobs(source: string): string[] {
  let root: XmlElement
  try {
    root = parseXml(source)
  } catch (error) {
    if (error instanceof XmlError)
      throw new XliffRefused(`The file could not be read. ${error.message}`)
    throw error
  }
  if (root.name !== 'xliff') throw new XliffRefused('The file is not XLIFF 2.')
  const jobs = childrenNamed(root, 'file').map(
    (f) => /^crombolo:([^/]+)\//.exec(f.attributes.original ?? '')?.[1],
  )
  return [...new Set(jobs.filter((j): j is string => !!j))]
}

/** Reads a job's file back; refuses one that is not this job's. */
export function readXliff(job: XliffJob, source: string): XliffReturn {
  let root: XmlElement
  try {
    root = parseXml(source)
  } catch (error) {
    if (error instanceof XmlError)
      throw new XliffRefused(`The file could not be read. ${error.message}`)
    throw error
  }
  if (root.name !== 'xliff' || !/^2\./.test(root.attributes.version ?? ''))
    throw new XliffRefused('The file is not XLIFF 2.')
  const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase()
  if (!same(root.attributes.trgLang, job.language))
    throw new XliffRefused(
      `The file is in ${root.attributes.trgLang ?? 'no language'}; this job is in ${job.language}.`,
    )
  const files = new Map(childrenNamed(root, 'file').map((f) => [f.attributes.original, f]))
  if (!job.items.some((item) => files.has(originalOf(job.id, item.key))))
    throw new XliffRefused('The file is for another job.')
  return {
    items: job.items.map((item) => {
      const file = files.get(originalOf(job.id, item.key))
      const units = new Map<string, XmlElement>()
      const gather = (element: XmlElement) => {
        for (const unit of childrenNamed(element, 'unit')) units.set(unit.attributes.id ?? '', unit)
        for (const group of childrenNamed(element, 'group')) gather(group)
      }
      if (file) gather(file)
      return item.units.map((unit, i) => {
        const found = units.get(`u${i + 1}`)
        const target = found && targetOf(found)
        if (!target) return undefined
        if (target === 'part') return { problem: 'Only part of it is translated.' }
        const text = textOf(unit, target)
        if (text === undefined) return { problem: FORMATTING }
        return text.trim() ? { text } : undefined
      })
    }),
  }
}
