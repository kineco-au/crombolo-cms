/**
 * Story 544: the settings a change carries, each as a file of keyed lines written from the
 * site's rows. What stays with each site is never written: e-mail, the sitemap, indexing
 * and robots.txt, every sealed secret, and the media members uploaded. docs/changes.md,
 * "Settings in a change".
 */
import type { MediaPolicy, NewMediaRead, NewMediaWrite, SynonymGroup } from '@crombolo/core'
import { normaliseUuid, parseMediaPolicy } from '@crombolo/core'
import {
  appendCacheInstruction,
  type Db,
  ExtensionSettingRepository,
  extensionOfSettingsFile,
  isExtensionSettingsFile,
  type MediaAccessEntry,
  MediaAccessRepository,
  type RedirectInput,
  RedirectRepository,
  readKeyValue,
  SETTINGS_EXTENSIONS_PREFIX,
  SETTINGS_MEDIA_ACCESS_FILE,
  SETTINGS_SEO_FILE,
  SETTINGS_SYNONYMS_FILE,
  SearchSynonymRepository,
  SITE_REDIRECTS_FILE,
  sameIso,
  searchSettingsChanged,
  synonymWord,
  tableOfRowsFile,
  writeKeyValue,
} from '@crombolo/data/store'
import type { BundleMediaAccess } from '@crombolo/transfer'
import type { DatabaseFileKind } from './database-files.ts'
import {
  type KeyedItem,
  keyedChanges,
  mergeKeyedLines,
  readKeyedLines,
  writeKeyedLines,
} from './keyed-lines.ts'

/** Where the site keeps its search and sharing settings (seo.ts). */
const SEO_KEY = 'Crombolo.Seo.Settings'

/** The search and sharing settings a change carries; the rest are each site's own. */
export const CARRIED_SEO_FIELDS = [
  'siteName',
  'titleSuffix',
  'defaultImage',
  'notFoundPage',
  'holdingPage',
] as const

const textOrNull = (items: KeyedItem[]) => (items.length > 0 ? writeKeyedLines(items) : null)

async function seoOverrides(db: Db): Promise<Record<string, unknown>> {
  const raw = await readKeyValue(db, SEO_KEY)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export const seoFile: DatabaseFileKind = {
  matches: (path) => path === SETTINGS_SEO_FILE,
  paths: async () => [SETTINGS_SEO_FILE],
  async shared(db) {
    const saved = await seoOverrides(db)
    return textOrNull(
      CARRIED_SEO_FIELDS.flatMap((field) =>
        saved[field] === undefined || saved[field] === null
          ? []
          : [{ key: field, value: saved[field] }],
      ),
    )
  },
  async apply(tx, _path, after, before) {
    const { put, gone } = keyedChanges(before, after)
    const carried = new Set<string>(CARRIED_SEO_FIELDS)
    if (![...put, ...gone].some((item) => carried.has(item.key))) return
    const saved = await seoOverrides(tx)
    for (const item of gone) if (carried.has(item.key)) delete saved[item.key]
    for (const item of put) if (carried.has(item.key)) saved[item.key] = item.value
    await writeKeyValue(tx, SEO_KEY, JSON.stringify(saved))
    await searchSettingsChanged(tx)
  },
  merge: mergeKeyedLines,
}

/** A value an extension keeps sealed, which never leaves its site. */
const isSealed = (value: unknown) =>
  Boolean(value && typeof value === 'object' && 'sealed' in (value as object))

/** The file an extension's settings travel in. Pure. */
export const extensionSettingsFile = (bundleId: string) =>
  `${SETTINGS_EXTENSIONS_PREFIX}${bundleId}.jsonl`

export const extensionSettingsFiles: DatabaseFileKind = {
  matches: isExtensionSettingsFile,
  async paths(db) {
    const all = await new ExtensionSettingRepository(db).all().catch(() => new Map())
    return [...all.keys()].map(extensionSettingsFile)
  },
  async shared(db, path) {
    const id = extensionOfSettingsFile(path)
    if (!id) return null
    const values = await new ExtensionSettingRepository(db).of(id).catch(() => ({}))
    return textOrNull(
      Object.entries(values).flatMap(([key, value]) =>
        isSealed(value) ? [] : [{ key, value: value as unknown }],
      ),
    )
  },
  async apply(tx, path, after, before) {
    const id = extensionOfSettingsFile(path)
    if (!id) return
    const store = new ExtensionSettingRepository(tx)
    const held = await store.of(id)
    const { put, gone } = keyedChanges(before, after)
    for (const item of gone)
      if (!isSealed(held[item.key])) await store.set(id, item.key, undefined, null)
    for (const item of put)
      if (!isSealed(held[item.key]) && !isSealed(item.value))
        await store.set(id, item.key, item.value, null)
  },
  // Every server starts it again with them, this one too (story 825).
  async applied(db, path) {
    const id = extensionOfSettingsFile(path)
    if (id) await appendCacheInstruction(db, { kind: 'extensions', payload: { id } })
  },
  merge: mergeKeyedLines,
}

/** An extension's settings as a file of them would leave them: what is secret stays as it is kept. */
export function settingsWith(
  held: Readonly<Record<string, unknown>>,
  text: string | null,
): Record<string, unknown> {
  const secret = Object.entries(held).filter(([, value]) => isSealed(value))
  const written = keyedChanges(null, text).put.map(({ key, value }) => [key, value] as const)
  return { ...Object.fromEntries(written), ...Object.fromEntries(secret) }
}

/** A folder's or item's rule, as the media access file holds it. */
interface RuleLine {
  key: string
  publicRead: boolean
  groups: Array<{ name: string; read: boolean; write: boolean }>
  members: Array<{ key: string; read: boolean; write: boolean }>
  newRead: NewMediaRead | null
  newWrite: NewMediaWrite | null
  memberTypes: string[]
  memberMaxBytes: number | null
}

const RULE = 'rule:'
const ITEM = 'item:'

/** A rule as the site has it, or as a site file says it. */
type RuleSaid = Pick<
  MediaAccessEntry,
  'publicRead' | 'groups' | 'members' | 'newRead' | 'newWrite'
> & {
  memberTypes?: readonly string[]
  memberMaxBytes?: number | null
}

/** A rule as its line, in one order whoever wrote it. Pure. */
const ruleLine = (nodeKey: string, rule: RuleSaid): KeyedItem => {
  const line: RuleLine = {
    key: `${RULE}${normaliseUuid(nodeKey)}`,
    publicRead: rule.publicRead,
    groups: rule.groups
      .map((g) => ({ name: g.name, read: g.read, write: g.write }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    members: (rule.members ?? [])
      .map((m) => ({ key: normaliseUuid(m.key), read: m.read, write: m.write }))
      .sort((a, b) => (a.key < b.key ? -1 : 1)),
    newRead: rule.newRead,
    newWrite: rule.newWrite,
    memberTypes: [...(rule.memberTypes ?? [])].sort(),
    memberMaxBytes: rule.memberMaxBytes ?? null,
  }
  return line as unknown as KeyedItem
}

/**
 * The media access file `here` with what a site file says of its items, as an import straight to
 * Main leaves them: what it doesn't say stays, but for what opens an item to everyone. Pure.
 */
export function withMediaAccessOf(
  here: string | null,
  nodes: ReadonlyArray<{ key: string; mediaAccess?: BundleMediaAccess }>,
): string | null {
  const lines = readKeyedLines(here)
  for (const { key: nodeKey, mediaAccess } of nodes) {
    if (!mediaAccess) continue
    const rule = `${RULE}${normaliseUuid(nodeKey)}`
    const item = `${ITEM}${normaliseUuid(nodeKey)}`
    if (mediaAccess.rule) lines.set(rule, ruleLine(nodeKey, mediaAccess.rule))
    else if (lines.get(rule)?.publicRead === true) lines.delete(rule)
    const own = lines.get(item)
    const kept = (policy: unknown) => {
      const was = parseMediaPolicy(policy)
      return was === 'public' ? 'inherit' : was
    }
    const read = mediaAccess.readPolicy ?? kept(own?.read)
    const write = mediaAccess.writePolicy ?? kept(own?.write)
    if (read === 'inherit' && write === 'inherit') lines.delete(item)
    else lines.set(item, { key: item, read, write })
  }
  return textOrNull([...lines.values()])
}

/** The policies a media access file sets for items, by their keys. Pure. */
export function mediaPoliciesIn(
  text: string | null,
): Map<string, { readPolicy: MediaPolicy; writePolicy: MediaPolicy }> {
  return new Map(
    [...readKeyedLines(text).values()].flatMap((line) =>
      line.key.startsWith(ITEM)
        ? [
            [
              normaliseUuid(line.key.slice(ITEM.length)),
              {
                readPolicy: parseMediaPolicy(line.read),
                writePolicy: parseMediaPolicy(line.write),
              },
            ] as const,
          ]
        : [],
    ),
  )
}

/** Whose groups a change to the media access file sets, with the groups it names of each. Pure. */
export function mediaGroupsSet(
  before: string | null,
  after: string | null,
): Array<{ key: string; groups: string[] }> {
  return keyedChanges(before, after).put.flatMap((line) =>
    line.key.startsWith(RULE)
      ? [
          {
            key: normaliseUuid(line.key.slice(RULE.length)),
            groups: ((line as unknown as RuleLine).groups ?? []).map((group) => group.name),
          },
        ]
      : [],
  )
}

export const mediaAccessFile: DatabaseFileKind = {
  matches: (path) => path === SETTINGS_MEDIA_ACCESS_FILE,
  paths: async () => [SETTINGS_MEDIA_ACCESS_FILE],
  async shared(db) {
    const repo = new MediaAccessRepository(db)
    const items: KeyedItem[] = []
    for (const rule of await repo.entries()) items.push(ruleLine(rule.nodeKey, rule))
    for (const item of await repo.carriedItemPolicies())
      items.push({
        key: `${ITEM}${normaliseUuid(item.nodeKey)}`,
        read: item.readPolicy,
        write: item.writePolicy,
      })
    return textOrNull(items)
  },
  async apply(tx, _path, after, before) {
    const repo = new MediaAccessRepository(tx)
    const { put, gone } = keyedChanges(before, after)
    for (const item of gone) {
      if (item.key.startsWith(RULE)) await repo.remove(item.key.slice(RULE.length))
      else if (item.key.startsWith(ITEM)) {
        const key = item.key.slice(ITEM.length)
        const held = await repo.itemAccess(key)
        if (held && !held.creatorMemberKey)
          await repo.setItemAccess(key, { readPolicy: 'inherit', writePolicy: 'inherit' })
      }
    }
    for (const item of put) {
      if (item.key.startsWith(RULE)) {
        const line = item as unknown as RuleLine
        await repo.save({
          nodeKey: item.key.slice(RULE.length),
          publicRead: line.publicRead === true,
          groups: Array.isArray(line.groups) ? line.groups : [],
          members: Array.isArray(line.members) ? line.members : [],
          newRead: line.newRead ?? null,
          newWrite: line.newWrite ?? null,
          memberTypes: Array.isArray(line.memberTypes) ? line.memberTypes : [],
          memberMaxBytes: typeof line.memberMaxBytes === 'number' ? line.memberMaxBytes : null,
        })
      } else if (item.key.startsWith(ITEM)) {
        const key = item.key.slice(ITEM.length)
        const held = await repo.itemAccess(key)
        // Media a member uploaded keeps what was set for it where it lives.
        if (!held || held.creatorMemberKey) continue
        await repo.setItemAccess(key, {
          readPolicy: parseMediaPolicy(item.read) as MediaPolicy,
          writePolicy: parseMediaPolicy(item.write) as MediaPolicy,
        })
      }
    }
  },
  async applied(db) {
    await appendCacheInstruction(db, { kind: 'content', payload: { media: true } })
  },
  merge: mergeKeyedLines,
}

/** A hand-made redirect, as the file holds it. */
const redirectLine = (row: { key: string } & Omit<RedirectInput, 'source'>): KeyedItem => ({
  key: normaliseUuid(row.key),
  matchKind: row.matchKind,
  pattern: row.pattern,
  rootKey: row.rootKey,
  culture: row.culture,
  targetKind: row.targetKind,
  target: row.target,
  statusCode: row.statusCode,
  sortOrder: row.sortOrder,
})

/** The hand-made redirects a file holds, as rows to store. Pure. */
export const redirectOf = (item: KeyedItem): RedirectInput => ({
  source: 'manual',
  matchKind: item.matchKind as RedirectInput['matchKind'],
  pattern: String(item.pattern ?? ''),
  rootKey: (item.rootKey as string | null) ?? null,
  culture: (item.culture as string | null) ?? null,
  targetKind: item.targetKind as RedirectInput['targetKind'],
  target: String(item.target ?? ''),
  statusCode: Number(item.statusCode ?? 301),
  sortOrder: Number(item.sortOrder ?? 0),
})

/** Main's hand-made redirects, as the file holds them. */
export async function sharedRedirectLines(db: Db): Promise<string | null> {
  const rows = (await new RedirectRepository(db).all()).filter((row) => row.source === 'manual')
  return textOrNull(rows.map(redirectLine))
}

export const redirectsFile: DatabaseFileKind = {
  matches: (path) => path === SITE_REDIRECTS_FILE,
  paths: async () => [SITE_REDIRECTS_FILE],
  shared: (db) => sharedRedirectLines(db),
  async apply(tx, _path, after, before) {
    const repo = new RedirectRepository(tx)
    const { put, gone } = keyedChanges(before, after)
    for (const item of gone) {
      const held = await repo.byKey(item.key)
      if (held?.source === 'manual') await repo.delete(item.key)
    }
    for (const item of put) await repo.putManual(item.key, redirectOf(item))
  },
  async applied(db) {
    await appendCacheInstruction(db, { kind: 'content', payload: { redirects: true } })
  },
  merge: mergeKeyedLines,
}

const synonymLine = (group: SynonymGroup): KeyedItem => ({
  key: normaliseUuid(group.id),
  words: [...group.words],
  culture: group.culture,
})

/** A group as the file holds it. Pure. */
const synonymOf = (item: KeyedItem): SynonymGroup => ({
  id: normaliseUuid(item.key),
  words: Array.isArray(item.words) ? item.words.map(String) : [],
  culture: typeof item.culture === 'string' ? item.culture : null,
})

/** The groups a file holds. Pure. */
export const readSynonyms = (text: string | null): SynonymGroup[] =>
  [...readKeyedLines(text).values()].map(synonymOf)

/** The file these groups make, or null for none. Pure. */
export const writeSynonyms = (groups: readonly SynonymGroup[]): string | null =>
  textOrNull(groups.map(synonymLine))

/** Takes the words of the groups `won` out of the others; one left with a word alone goes. Pure. */
function oneGroupEach(groups: readonly SynonymGroup[], won: ReadonlySet<string>): SynonymGroup[] {
  const taken = new Set<string>()
  const kept: SynonymGroup[] = []
  for (const group of [...groups].sort((a, b) => Number(won.has(b.id)) - Number(won.has(a.id)))) {
    const words = group.words.filter((word) => !taken.has(synonymWord(word)))
    if (words.length < 2) continue
    for (const word of words) taken.add(synonymWord(word))
    kept.push({ ...group, words })
  }
  return kept
}

/**
 * Three ways by group. A word that two sides put in different groups is a conflict, as a
 * group both changed is; with `prefer`, mine keeps it.
 */
export function mergeSynonyms(
  base: string | null,
  mine: string | null,
  theirs: string | null,
  options: { prefer?: 'mine' } = {},
): { text: string } | null {
  const merged = mergeKeyedLines(base, mine, theirs, options)
  if (!merged) return null
  const groups = readSynonyms(merged.text)
  const put = new Set(keyedChanges(base, mine).put.map((item) => normaliseUuid(item.key)))
  const settled = writeSynonyms(oneGroupEach(groups, put)) ?? ''
  if (settled === merged.text) return merged
  return options.prefer === 'mine' ? { text: settled } : null
}

const NAMED = 5

/**
 * Story 910: the synonyms a publish leaves in Main for a language it will not have, by language,
 * in words. Those that were so before it are not said again. Pure.
 */
export function synonymsLeft(
  before: { synonyms: string | null; languages: readonly string[] },
  after: { synonyms: string | null; languages: readonly string[] },
): Array<{ isoCode: string; says: string }> {
  const left = (at: typeof before) =>
    readSynonyms(at.synonyms).filter(
      (group) => group.culture && !at.languages.some((iso) => sameIso(iso, group.culture ?? '')),
    )
  const known = new Set(left(before).map((group) => JSON.stringify(synonymLine(group))))
  const byLanguage = new Map<string, SynonymGroup[]>()
  for (const group of left(after)) {
    if (known.has(JSON.stringify(synonymLine(group)))) continue
    const isoCode = group.culture as string
    byLanguage.set(isoCode, [...(byLanguage.get(isoCode) ?? []), group])
  }
  return [...byLanguage].map(([isoCode, groups]) => {
    const named = groups.slice(0, NAMED).map((group) => group.words.join(', '))
    const more = groups.length - named.length
    return {
      isoCode,
      says: `Synonyms are left for ${isoCode}, a language Main won’t have: ${named.join('; ')}${more > 0 ? `, and ${more} more` : ''}.`,
    }
  })
}

export const synonymsFile: DatabaseFileKind = {
  matches: (path) => path === SETTINGS_SYNONYMS_FILE,
  paths: async () => [SETTINGS_SYNONYMS_FILE],
  shared: async (db) => writeSynonyms(await new SearchSynonymRepository(db).all()),
  async apply(tx, _path, after, before) {
    const repo = new SearchSynonymRepository(tx)
    const { put, gone } = keyedChanges(before, after)
    const removed = new Set(gone.map((item) => normaliseUuid(item.key)))
    const changed = new Map(put.map((item) => [normaliseUuid(item.key), synonymOf(item)]))
    const held = await repo.all()
    const wanted = oneGroupEach(
      [
        ...held.filter((group) => !removed.has(group.id) && !changed.has(group.id)),
        ...changed.values(),
      ],
      new Set(changed.keys()),
    )
    const keep = new Map(wanted.map((group) => [group.id, JSON.stringify(synonymLine(group))]))
    for (const group of held) if (!keep.has(group.id)) await repo.remove(group.id)
    const was = new Map(held.map((group) => [group.id, JSON.stringify(synonymLine(group))]))
    for (const group of wanted) if (keep.get(group.id) !== was.get(group.id)) await repo.put(group)
  },
  merge: mergeSynonyms,
}

/** A settings file as people know it. Pure. */
export function settingsLabel(path: string): string {
  if (path === SETTINGS_SEO_FILE) return 'Search and sharing'
  if (path === SETTINGS_MEDIA_ACCESS_FILE) return 'Media access'
  if (path === SITE_REDIRECTS_FILE) return 'Redirects'
  if (path === SETTINGS_SYNONYMS_FILE) return 'Synonyms'
  const table = tableOfRowsFile(path)
  if (table)
    return table.owner === 'site'
      ? `The ${table.table} table`
      : `The ${table.owner} extension's ${table.table} table`
  const id = extensionOfSettingsFile(path)
  return id ? `The ${id} extension's settings` : path
}

/** Every settings kind, in the order a change applies them. */
export const SETTINGS_FILES: readonly DatabaseFileKind[] = [
  seoFile,
  extensionSettingsFiles,
  mediaAccessFile,
  redirectsFile,
  synonymsFile,
]
