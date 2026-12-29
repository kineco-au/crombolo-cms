/**
 * Story 1049: all that two copies of a site should have alike, read with nothing of a database's
 * own ids in it: items, places, order, languages, what is live, drafts, rules, times, types,
 * the dictionary and the recycle bin.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  DictionaryRepository,
  DocumentRepository,
  LanguageRepository,
  NodeRepository,
  PublicAccessRepository,
  ReadAhead,
} from '@crombolo/data'
import type { ItemKind } from './operation-rules.ts'
import type { OperationsSite } from './workspace-operations.ts'

/** Each thing of a site, `item <key>` or `language da-DK`, with its parts in words. */
export type Whole = ReadonlyMap<string, ReadonlyMap<string, string>>

const KINDS: Record<string, ItemKind> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.ElementContainer]: 'folder',
}
const DEFINITIONS = ['schema', 'components', 'css', 'scripts']

const inWords = (value: unknown): string =>
  value !== null && typeof value === 'object'
    ? JSON.stringify(value, (_, part) =>
        part && typeof part === 'object' && !Array.isArray(part)
          ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
          : part,
      )
    : String(value)

type Valued = ReadonlyArray<{ alias: string; culture?: string | null; value: unknown }>
const setValues = (parts: Map<string, string>, values: Valued, before = '') => {
  for (const { alias, culture, value } of values)
    if (value !== null && value !== undefined && value !== '')
      parts.set(`${before}${alias}${culture ? ` in ${culture}` : ''}`, inWords(value))
}

async function items(s: OperationsSite, out: Map<string, Map<string, string>>) {
  const { db } = s
  const { nodeState } = s.h.server.schema
  const rows = await db.q
    .selectFrom('node')
    .select('unique_id')
    .where('node_object_type', 'in', Object.keys(KINDS))
    .where('workspace_id', 'is', null)
    .execute()
  const found = await new NodeRepository(db).byKeys(rows.map((row) => String(row.unique_id)))
  const keys = new Map(found.map((node) => [node.id, node.key]))
  const pages = new ReadAhead()
  pages.expect('id', [...keys.keys()])
  pages.expect('key', [...keys.values()])
  const main = new DocumentRepository(db, { nodeState }).reading({ pages })
  const types = new Map(
    (
      await db.q
        .selectFrom('content as c')
        .innerJoin('content_type as t', 't.node_id', 'c.content_type_id')
        .select(['c.node_id', 't.alias'])
        .execute()
    ).map((row) => [Number(row.node_id), String(row.alias)]),
  )
  const rules = new Map(
    (await new PublicAccessRepository(db).allRules()).map((rule) => [
      rule.nodeId,
      [...rule.memberGroupNames, ...rule.memberUserNames].sort().join(', '),
    ]),
  )
  const timed = new Set(
    (
      await db.q
        .selectFrom('content_schedule')
        .select('node_id')
        .where('workspace_id', 'is', null)
        .execute()
    ).map((row) => Number(row.node_id)),
  )
  const beside = new Map<string, Array<{ key: string; order: number; id: number; file: boolean }>>()
  for (const node of found) {
    const kind = KINDS[node.objectType ?? ''] as ItemKind
    const parent = keys.get(node.parentId) ?? 'the top'
    const parts = new Map([
      ['kind', kind],
      ['in', parent],
      ['bin', node.trashed ? 'in the bin' : 'out of the bin'],
    ])
    out.set(`item ${node.key}`, parts)
    if (kind === 'folder') {
      parts.set('name', node.text ?? '')
      continue
    }
    const doc = await main.ofKind(kind).load(node)
    if (!doc) throw new Error(`${node.key} can’t be read.`)
    parts.set('type', types.get(node.id) ?? 'none')
    for (const { culture, name } of doc.variants)
      parts.set(culture ? `name in ${culture}` : 'name', name)
    setValues(parts, doc.values)
    const src = (doc.values.find((v) => v.alias === 'umbracoFile')?.value as { src?: string })?.src
    if (src) {
      const file = join(s.root, 'media', ...src.replace(/^\/media\//, '').split('/'))
      parts.set('file', existsSync(file) ? `${Bun.hash(readFileSync(file))}` : 'not there')
    }
    const rule = rules.get(node.id)
    if (rule !== undefined) parts.set('for', rule)
    if (timed.has(node.id))
      for (const at of await main.ofKind(kind).scheduleEntries(node.key))
        parts.set(
          `time${at.culture ? ` in ${at.culture}` : ''}`,
          `up ${at.publishTime ?? 'never'}, down ${at.unpublishTime ?? 'never'}`,
        )
    if (node.trashed || kind === 'element') continue
    const place = `order ${parent === 'the top' ? `${kind} ${parent}` : parent}`
    const all = beside.get(place) ?? []
    all.push({ key: node.key, order: node.sortOrder, id: node.id, file: src !== undefined })
    beside.set(place, all)
  }
  for (const kind of ['document', 'element'] as const)
    for (const { key, name, names, cultures, values } of await main.ofKind(kind).loadPublished()) {
      const parts = out.get(`item ${key}`)
      if (!parts || parts.get('bin') === 'in the bin') continue
      if (cultures.length === 0) parts.set('live name', name)
      for (const culture of cultures) parts.set(`live name in ${culture}`, names[culture] ?? '')
      setValues(parts, values, 'live ')
    }
  // The media library lists folders before files (246).
  for (const [place, all] of beside)
    out.set(
      place,
      new Map([
        [
          'keys',
          all
            .sort((a, b) => Number(a.file) - Number(b.file) || a.order - b.order || a.id - b.id)
            .map(({ key }) => key)
            .join(),
        ],
      ]),
    )
}

function files(root: string, out: Map<string, Map<string, string>>) {
  for (const dir of DEFINITIONS) {
    const at = join(root, dir)
    if (!existsSync(at)) continue
    for (const each of readdirSync(at, { recursive: true, withFileTypes: true }))
      if (each.isFile()) {
        const file = join(each.parentPath, each.name)
        const path = file.slice(root.length + 1)
        out.set(`file ${path}`, new Map([['text', readFileSync(file, 'utf8')]]))
      }
  }
}

/** A site's Main as it stands. */
export async function wholeSite(s: OperationsSite): Promise<Whole> {
  const out = new Map<string, Map<string, string>>()
  await items(s, out)
  const { db } = s
  for (const one of await new LanguageRepository(db).all())
    out.set(
      `language ${one.isoCode}`,
      new Map([
        ['name', one.cultureName],
        ['is', `${one.isDefault ? 'the default' : 'another'}${one.isMandatory ? ', needed' : ''}`],
        ['falls back to', one.fallbackIsoCode ?? 'none'],
      ]),
    )
  for (const { key, name, parentKey, translations } of await new DictionaryRepository(db).all())
    out.set(
      `word ${key}`,
      new Map([
        ['name', name],
        ['in', parentKey ?? 'the top'],
        ...translations.map((t) => [`word in ${t.isoCode}`, t.translation] as const),
      ]),
    )
  for (const kind of ['document', 'media'] as const)
    for (const type of await new ContentTypeRepository(db, { kind }).all())
      out.set(
        `type ${kind} ${type.alias}`,
        new Map([
          ['key', type.key],
          ['name', type.name ?? ''],
          [
            'fields',
            type.properties
              .map((p) => p.alias)
              .sort()
              .join(', '),
          ],
        ]),
      )
  files(s.root, out)
  return out
}

export interface Difference {
  thing: string
  /** What of it differs; `there` where only one site has it. */
  part: string
  first?: string | undefined
  second?: string | undefined
}

/** How two sites differ. An order is of what both have in that place. */
export function apart(first: Whole, second: Whole): Difference[] {
  const out: Difference[] = []
  for (const thing of new Set([...first.keys(), ...second.keys()])) {
    const [one, two] = [first.get(thing), second.get(thing)]
    if (thing.startsWith('order ')) {
      const both = (own: typeof one, other: typeof one) => {
        const there = new Set(other?.get('keys')?.split(','))
        return (own?.get('keys')?.split(',') ?? []).filter((key) => there.has(key)).join()
      }
      const [was, is] = [both(one, two), both(two, one)]
      if (was !== is) out.push({ thing, part: 'order', first: was, second: is })
      continue
    }
    if (!one || !two) {
      const says = (it: typeof one) => (it ? (it.get('bin') ?? 'there') : undefined)
      out.push({ thing, part: 'there', first: says(one), second: says(two) })
      continue
    }
    for (const part of new Set([...one.keys(), ...two.keys()]))
      if (one.get(part) !== two.get(part))
        out.push({ thing, part, first: one.get(part), second: two.get(part) })
  }
  return out
}
