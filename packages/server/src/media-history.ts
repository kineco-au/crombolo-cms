/**
 * Story 846: a media item's history, as its History tab, `media history` and the remote
 * protocol read it: each version's files with whether the site still has them, two versions
 * compared, what files kept for earlier versions take, and their removal once no version
 * names one.
 */
import { fileAddress } from '@crombolo/core'
import {
  type Db,
  filesAnswered,
  filesNotNeeded,
  filesShown,
  forgetFiles,
  keptFiles,
} from '@crombolo/data'
import type { MediaFileStore } from './media-files.ts'
import {
  type Changed,
  type Compared,
  type ComparedRow,
  compareVersions,
  type HistoryPage,
  type HistoryShow,
  type HistoryVersion,
  historyRepository,
  type ItemHistory,
  itemHistory,
} from './page-history.ts'
import { schemaLookup } from './seed/values.ts'

const FILE = 'umbracoFile'
/** Read from the file, so they say nothing its row does not. */
const FACTS = new Set(['umbracoWidth', 'umbracoHeight', 'umbracoBytes', 'umbracoExtension'])
const PARTS = [
  ['src', FILE, 'File'],
  ['crops', '@crops', 'Crops'],
  ['focalPoint', '@focalPoint', 'Focal point'],
] as const

export interface VersionFile {
  src: string
  name: string
  /** False for one replaced before versions kept their files. */
  kept: boolean
}

export interface MediaHistoryVersion extends HistoryVersion {
  /** The file it shows in each language; one with a null culture where all share it. */
  files: Array<VersionFile & { culture: string | null }>
}

export interface MediaHistory extends Omit<ItemHistory, 'versions'> {
  versions: MediaHistoryVersion[]
}

interface FileRow {
  eventId: number
  own: boolean
  culture: string | null
  value: unknown
}

interface FileParts {
  src: string | null
  crops: string
  focalPoint: string
}

const fileName = (src: string) => {
  const last = src.split('/').at(-1) ?? src
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

interface CropValue {
  alias?: string
  label?: string
  coordinates?: unknown
}

const cropperOf = (value: unknown) => {
  let read = value
  if (typeof value === 'string')
    try {
      read = JSON.parse(value)
    } catch {
      return {}
    }
  return (read && typeof read === 'object' ? read : {}) as {
    crops?: CropValue[] | null
    focalPoint?: { left?: number; top?: number } | null
  }
}

const setCrops = (value: unknown) => (cropperOf(value).crops ?? []).filter((c) => c?.coordinates)

const partsOf = (value: unknown): FileParts => {
  const focal = cropperOf(value).focalPoint
  return {
    src: fileAddress(value) ?? null,
    crops: JSON.stringify(setCrops(value).map((c) => [c.alias, c.coordinates])),
    focalPoint: focal ? `${focal.left},${focal.top}` : '',
  }
}

/** Every file value an item was given in Main, and in a workspace beside it, oldest first. */
async function fileRows(db: Db, key: string, workspace?: number): Promise<FileRow[]> {
  const rows = await db.q
    .selectFrom('property_value as v')
    .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .leftJoin('language as l', 'l.id', 'v.language_id')
    .select(['v.event_id', 'v.workspace_id', 'l.iso_code', 'v.varchar_value', 'v.text_value'])
    .where('n.unique_id', '=', key)
    .where('p.alias', '=', FILE)
    .where('v.segment', 'is', null)
    .where((eb) =>
      workspace === undefined
        ? eb('v.workspace_id', 'is', null)
        : eb.or([eb('v.workspace_id', 'is', null), eb('v.workspace_id', '=', workspace)]),
    )
    .orderBy('v.event_id')
    .orderBy('v.id')
    .execute()
  return rows.map((row) => ({
    eventId: Number(row.event_id),
    own: row.workspace_id !== null,
    culture: row.iso_code === null ? null : String(row.iso_code),
    value: row.varchar_value ?? row.text_value,
  }))
}

/** Each language's file value as a version reads it, by language. */
function valuesAt(
  rows: readonly FileRow[],
  version: { id: number; own: boolean },
  base: number,
  varies: boolean,
): Map<string | null, unknown> {
  const out = new Map<string | null, unknown>()
  const main = version.own ? base : version.id
  for (const row of rows) if (!row.own && row.eventId <= main) out.set(row.culture, row.value)
  if (version.own)
    for (const row of rows)
      if (row.own && row.eventId <= version.id) out.set(row.culture, row.value)
  // One written before its type's language setting changed reads as the type has it now.
  const right = [...out].filter(([culture]) => (culture !== null) === varies)
  return right.some(([, value]) => fileAddress(value)) ? new Map(right) : out
}

/** Those of these files the site still has. */
async function heldFiles(
  db: Db,
  files: MediaFileStore,
  urls: readonly string[],
  workspace?: number,
): Promise<Set<string>> {
  const answered = [...(await filesAnswered(db, urls, workspace))]
  const held = new Set<string>()
  for (let i = 0; i < answered.length; i += 20)
    await Promise.all(
      answered.slice(i, i + 20).map(async (src) => {
        if (await files.holds(src)) held.add(src)
      }),
    )
  return held
}

/** An item's history, newest first; undefined when there is no such item. */
export async function mediaHistory(
  db: Db,
  files: MediaFileStore,
  key: string,
  asked: HistoryPage = {},
): Promise<MediaHistory | undefined> {
  const history = await itemHistory(db, key, { ...asked, kind: 'media' })
  if (!history) return undefined
  const { workspace, show = 'all' } = asked
  const rows = await fileRows(db, history.page.key, workspace)
  const repo = await historyRepository(db, 'media', workspace)
  const base = Number(
    (workspace === undefined ? null : await repo.workspaceBase(history.page.key)) ??
      Number.MAX_SAFE_INTEGER,
  )
  const varies = (await repo.mediaTypeLanguages({ key: history.page.key })) !== undefined
  const at = (id: string, own: boolean) => valuesAt(rows, { id: Number(id), own }, base, varies)
  const shown = history.versions.map((version) => {
    const own = version.where === 'workspace'
    const values = at(version.id, own)
    // A workspace's first version follows on from Main's; its later ones from its own.
    const before = version.before
      ? at(
          version.before.id,
          own && rows.some((r) => r.own && r.eventId === Number(version.before?.id)),
        )
      : new Map<string | null, unknown>()
    const changes = version.changes.flatMap((change): Changed[] => {
      if (FACTS.has(change.property)) return []
      if (change.property !== FILE) return [change]
      const now = partsOf(values.get(change.culture))
      const was = partsOf(before.get(change.culture))
      return PARTS.filter(([part]) => (now[part] || null) !== (was[part] || null))
        .filter(([part]) => part !== 'crops' || now.crops !== '[]' || (was.crops || '[]') !== '[]')
        .map(([, property, name]) => ({ property, name, culture: change.culture }))
    })
    const some = [...values].filter(
      ([culture]) =>
        show === 'all' ||
        show === 'shared' ||
        culture === null ||
        culture.toLowerCase() === show.toLowerCase(),
    )
    return { ...version, changes, files: some }
  })
  const addresses = shown.flatMap((v) => v.files.flatMap(([, value]) => fileAddress(value) ?? []))
  const held = await heldFiles(db, files, addresses, workspace)
  return {
    ...history,
    versions: shown.map((version) => ({
      ...version,
      files: version.files.flatMap(([culture, value]) => {
        const src = fileAddress(value)
        return src ? [{ culture, src, name: fileName(src), kept: held.has(src) }] : []
      }),
    })),
    removed: history.removed.map((record) => ({
      ...record,
      changes: record.changes
        .filter((c) => !FACTS.has(c.property))
        .map((c) => (c.property === FILE ? { ...c, name: 'File' } : c)),
    })),
  }
}

/** Two versions of an item compared, its file, crops and focal point each on a row. */
export async function compareMedia(
  db: Db,
  files: MediaFileStore,
  key: string,
  from: string | undefined,
  to: string | undefined,
  show: HistoryShow = 'all',
  workspace?: number,
): Promise<Compared | undefined> {
  const compared = await compareVersions(db, key, from, to, show, workspace, 'media')
  if (!compared) return undefined
  const repo = await historyRepository(db, 'media', workspace)
  const draft = await repo.byKey(key)
  const lookup = schemaLookup(db)
  const type = draft && (await lookup.typeByKey('media', draft.contentTypeKey))
  const config = type ? (await lookup.editorsOf('media', type)).get(FILE)?.config : undefined
  const labels = new Map(
    (Array.isArray(config?.crops) ? (config.crops as CropValue[]) : []).map((c) => [
      c.alias,
      c.label || c.alias,
    ]),
  )
  const cropNames = (value: unknown) =>
    setCrops(value)
      .map((c) => labels.get(c.alias) ?? c.alias)
      .join(', ') || null
  const focalWords = (value: unknown) => {
    const focal = cropperOf(value).focalPoint
    return typeof focal?.left === 'number' && typeof focal.top === 'number'
      ? `${Math.round(focal.left * 100)}%, ${Math.round(focal.top * 100)}%`
      : null
  }
  const valuesOf = async (id: string | undefined) => {
    const doc = id === undefined ? draft : (await repo.atVersion(id))?.document
    return (culture: string | null) =>
      doc?.values.find((v) => v.alias === FILE && v.segment === null && v.culture === culture)
        ?.value
  }
  const none = () => undefined
  const then = from === undefined ? none : await valuesOf(from)
  const now = await valuesOf(to)
  const cultures = compared.rows.filter((r) => r.property === FILE && !r.removed)
  const held = await heldFiles(
    db,
    files,
    cultures.flatMap((r) =>
      [then(r.culture), now(r.culture)].flatMap((value) => fileAddress(value) ?? []),
    ),
    workspace,
  )
  const shownFile = (value: unknown): VersionFile | null => {
    const src = fileAddress(value)
    return src ? { src, name: fileName(src), kept: held.has(src) } : null
  }
  const rows = compared.rows.flatMap((row): ComparedRow[] => {
    if (row.removed) return [row]
    if (FACTS.has(row.property)) return []
    if (row.property !== FILE) return [row]
    const [a, b] = [then(row.culture), now(row.culture)]
    const [was, is] = [partsOf(a), partsOf(b)]
    const { culture } = row
    return [
      {
        property: FILE,
        name: 'File',
        culture,
        from: shownFile(a),
        to: shownFile(b),
        same: was.src === is.src,
      },
      {
        property: '@crops',
        name: 'Crops',
        culture,
        from: cropNames(a),
        to: cropNames(b),
        same: was.crops === is.crops,
      },
      {
        property: '@focalPoint',
        name: 'Focal point',
        culture,
        from: focalWords(a),
        to: focalWords(b),
        same: was.focalPoint === is.focalPoint,
      },
    ]
  })
  return { ...compared, rows }
}

const BATCH = 200

/** Each address items answer for beside the one shown, a batch at a time, with who answers. */
async function* keptBatches(db: Db): AsyncGenerator<{ urls: string[]; nodeIds: number[] }> {
  let after = ''
  for (;;) {
    const rows = await keptFiles(db, after, BATCH)
    if (rows.length === 0) return
    const urls = [...new Set(rows.map((row) => row.url))]
    yield { urls, nodeIds: [...new Set(rows.map((row) => row.nodeId))] }
    after = rows.at(-1)?.url ?? ''
  }
}

/** Removes the files no version, language, workspace or item names, a batch at a time. */
export async function removeUnneededMedia(db: Db, files: MediaFileStore): Promise<number> {
  let removed = 0
  for await (const { urls, nodeIds } of keptBatches(db)) {
    const gone = await filesNotNeeded(db, urls, nodeIds)
    for (const src of gone) await files.remove(src)
    if (gone.length > 0) await forgetFiles(db, gone)
    removed += gone.length
  }
  return removed
}

export interface MediaStorage {
  /** The files kept for earlier versions alone. */
  earlier: { files: number; bytes: number }
}

/** What the files only earlier versions show take in the store. */
export async function mediaStorage(db: Db, files: MediaFileStore): Promise<MediaStorage> {
  const earlier = { files: 0, bytes: 0 }
  for await (const { urls } of keptBatches(db)) {
    const shown = await filesShown(db, urls)
    for (const src of urls) {
      if (shown.has(src)) continue
      const size = (await files.open(src))?.size
      if (size === undefined) continue
      earlier.files += 1
      earlier.bytes += size
    }
  }
  return { earlier }
}
