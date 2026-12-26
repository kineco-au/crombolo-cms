/**
 * The dictionary a workspace holds (story 392): a file in its copy,
 * `content/dictionary.jsonl`, one item per line with its key, parent and translations,
 * in name order, so a merge goes three ways by line and an item both sides changed is a
 * conflict. Read and written here as the dictionary port, as the back office asks of it
 * in a workspace; until it is first changed there, it is Main's. docs/workspaces.md.
 */

import type {
  DictionaryItemModel,
  DictionaryPort,
  DictionaryWriteStatus,
} from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import {
  type Db,
  DictionaryRepository,
  type DictionaryWriteResult,
  WorkspaceFileRepository,
} from '@crombolo/data'
import { FileMergeRefused } from '../file-merge-refused.ts'
import { anythingScheduled, filesInTheWay } from '../scheduled-in-main.ts'
import { readDictionaryLines, WORKSPACE_DICTIONARY } from './workspace-dictionary-read.ts'

export {
  readDictionaryLines,
  WORKSPACE_DICTIONARY,
  workspaceDictionary,
} from './workspace-dictionary-read.ts'

/** The dictionary as the file holds it: a line per item, by name. Pure. */
export function writeDictionaryLines(items: readonly DictionaryItemModel[]): string {
  return [...items]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) =>
      JSON.stringify({
        key: normaliseUuid(item.key),
        name: item.name,
        parentKey: item.parentKey ? normaliseUuid(item.parentKey) : null,
        translations: [...item.translations].sort((a, b) => a.isoCode.localeCompare(b.isoCode)),
      }),
    )
    .map((line) => `${line}\n`)
    .join('')
}

/** Main's dictionary, as a workspace's file holds it. */
export async function sharedDictionaryLines(db: Db): Promise<string> {
  const items = await new DictionaryRepository(db).all()
  return writeDictionaryLines(
    items.map((i) => ({
      key: i.key,
      name: i.name,
      parentKey: i.parentKey ?? null,
      translations: i.translations.map((t) => ({ isoCode: t.isoCode, translation: t.translation })),
    })),
  )
}

function workspaceFile(db: Db, workspaceId: number) {
  const store = new WorkspaceFileRepository(db)
  const load = async () => {
    const text = (await store.files(workspaceId, WORKSPACE_DICTIONARY)).get(WORKSPACE_DICTIONARY)
    return readDictionaryLines(text ?? (await sharedDictionaryLines(db)))
  }
  const save = async (items: DictionaryItemModel[]) => {
    const known = (await store.files(workspaceId, WORKSPACE_DICTIONARY)).has(WORKSPACE_DICTIONARY)
    const text = writeDictionaryLines(items)
    if (known) await store.write(workspaceId, WORKSPACE_DICTIONARY, text)
    else
      await store.rebase(workspaceId, WORKSPACE_DICTIONARY, await sharedDictionaryLines(db), text)
  }
  return { load, save }
}

/** Sets items' words in one language in a workspace (story 585), answering the keys it holds. */
export async function translateWorkspaceDictionary(
  db: Db,
  workspaceId: number,
  language: string,
  words: ReadonlyMap<string, string>,
): Promise<Set<string>> {
  const { load, save } = workspaceFile(db, workspaceId)
  const placed = new Set<string>()
  const items = (await load()).map((item) => {
    const key = normaliseUuid(item.key)
    const translation = words.get(key)
    if (translation === undefined) return item
    placed.add(key)
    const others = item.translations.filter(
      (t) => t.isoCode.toLowerCase() !== language.toLowerCase(),
    )
    return { ...item, translations: [...others, { isoCode: language, translation }] }
  })
  if (placed.size > 0) await save(items)
  return placed
}

/** The dictionary port, in a workspace: its file, read and written. */
export function workspaceDictionaryPort(db: Db, workspaceId: number): DictionaryPort {
  const { load, save } = workspaceFile(db, workspaceId)
  const same = (a: string | null, b: string | null) =>
    (a ? normaliseUuid(a) : null) === (b ? normaliseUuid(b) : null)
  const descendants = (items: DictionaryItemModel[], key: string): Set<string> => {
    const out = new Set<string>([normaliseUuid(key)])
    let grew = true
    while (grew) {
      grew = false
      for (const i of items)
        if (i.parentKey && out.has(normaliseUuid(i.parentKey)) && !out.has(normaliseUuid(i.key))) {
          out.add(normaliseUuid(i.key))
          grew = true
        }
    }
    return out
  }
  return {
    async all(filter) {
      const items = await load()
      return filter
        ? items.filter((i) => i.name.toLowerCase().includes(filter.toLowerCase()))
        : items
    },
    async get(key) {
      return (await load()).find((i) => same(i.key, key))
    },
    async items(keys) {
      const items = await load()
      return items.filter((i) => keys.some((k) => same(i.key, k)))
    },
    async children(parentKey) {
      const items = await load()
      return items
        .filter((i) => same(i.parentKey, parentKey))
        .map((i) => ({
          key: i.key,
          name: i.name,
          parentKey: i.parentKey,
          hasChildren: items.some((c) => same(c.parentKey, i.key)),
        }))
    },
    async ancestry(key) {
      const items = await load()
      const chain: DictionaryItemModel[] = []
      let at = items.find((i) => same(i.key, key))
      while (at) {
        chain.unshift(at)
        const parent: string | null = at.parentKey
        at = parent ? items.find((i) => same(i.key, parent)) : undefined
      }
      return chain
    },
    async create(item): Promise<DictionaryWriteStatus> {
      const items = await load()
      if (items.some((i) => same(i.key, item.key))) return 'DuplicateItemKey'
      if (items.some((i) => i.name.toLowerCase() === item.name.toLowerCase())) return 'DuplicateKey'
      if (item.parentKey && !items.some((i) => same(i.key, item.parentKey))) return 'ParentNotFound'
      await save([...items, item])
      return 'Success'
    },
    async update(key, change): Promise<DictionaryWriteStatus> {
      const items = await load()
      const at = items.findIndex((i) => same(i.key, key))
      if (at < 0) return 'NotFound'
      if (items.some((i, n) => n !== at && i.name.toLowerCase() === change.name.toLowerCase()))
        return 'DuplicateKey'
      items[at] = { ...(items[at] as DictionaryItemModel), ...change }
      await save(items)
      return 'Success'
    },
    async move(key, parentKey): Promise<DictionaryWriteStatus> {
      const items = await load()
      const at = items.findIndex((i) => same(i.key, key))
      if (at < 0) return 'NotFound'
      if (parentKey && !items.some((i) => same(i.key, parentKey))) return 'ParentNotFound'
      if (parentKey && descendants(items, key).has(normaliseUuid(parentKey))) return 'InvalidParent'
      items[at] = { ...(items[at] as DictionaryItemModel), parentKey }
      await save(items)
      return 'Success'
    },
    async delete(key): Promise<DictionaryWriteStatus> {
      const items = await load()
      if (!items.some((i) => same(i.key, key))) return 'NotFound'
      const gone = descendants(items, key)
      await save(items.filter((i) => !gone.has(normaliseUuid(i.key))))
      return 'Success'
    },
    async export() {
      return undefined
    },
    async import() {
      return {
        ok: false,
        status: 'Invalid',
        reason: 'A dictionary file is imported in Main, for now.',
      }
    },
  }
}

/** Each item's parent as the lines have it, by key. */
const parentsOf = (items: readonly DictionaryItemModel[]) =>
  new Map(items.map((i) => [normaliseUuid(i.key), i.parentKey ? normaliseUuid(i.parentKey) : null]))

/** How many items are above one; undefined where they come round to it. */
function depthOf(parents: ReadonlyMap<string, string | null>, key: string): number | undefined {
  const above = new Set([key])
  let at = parents.get(key)
  while (at) {
    if (above.has(at)) return undefined
    above.add(at)
    at = parents.get(at)
  }
  return above.size
}

/** Why Main's dictionary could not be these lines (story 892): two of a name, or an item's place. Pure. */
export function dictionaryRefusals(text: string): string[] {
  const items = readDictionaryLines(text)
  const parents = parentsOf(items)
  const out: string[] = []
  const names = new Set<string>()
  for (const { key, name, parentKey } of items) {
    if (names.has(name))
      out.push(`The dictionary would have two items named "${name}". Rename one of them first.`)
    names.add(name)
    if (parentKey && !parents.has(normaliseUuid(parentKey)))
      out.push(
        `The dictionary item "${name}" is under one that was deleted. Move it somewhere else first.`,
      )
    else if (depthOf(parents, normaliseUuid(key)) === undefined)
      out.push(
        `The dictionary item "${name}" would be under itself, as items were moved here and in Main. Move it somewhere else first.`,
      )
  }
  return out
}

/** Why Main's dictionary did not take an item. */
const NOT_TAKEN: Partial<Record<DictionaryWriteResult, string>> = {
  InvalidLanguage: 'has words in a language the site does not have. Save it again without them',
}

/**
 * Makes Main's dictionary the merged one (story 392), on the merge's transaction. What is to
 * move or change its name lets go of its place and name first, so items may trade them
 * (story 892). Throws where any of it is refused.
 */
export async function applyDictionaryLines(tx: Db, text: string): Promise<void> {
  const [refused] = dictionaryRefusals(text)
  if (refused) throw new FileMergeRefused(refused)
  const repo = new DictionaryRepository(tx)
  const wanted = readDictionaryLines(text)
  const parents = parentsOf(wanted)
  const now = await repo.all()
  const byKey = new Map(now.map((i) => [normaliseUuid(i.key), i]))
  const taken = async (name: string, answer: Promise<DictionaryWriteResult>) => {
    const status = await answer
    if (status !== 'Success')
      throw new FileMergeRefused(
        `The dictionary item "${name}" ${NOT_TAKEN[status] ?? `could not be written (${status})`}.`,
      )
  }
  const names = new Set(now.map((i) => i.name))
  for (const item of wanted) {
    const here = byKey.get(normaliseUuid(item.key))
    if (!here) continue
    if (here.parentKey && here.parentKey !== parents.get(here.key))
      await taken(here.name, repo.move(here.key, null))
    if (here.name !== item.name && names.has(item.name))
      await taken(
        here.name,
        repo.update(here.key, { name: here.key, translations: here.translations }),
      )
  }
  const gone = new Set(now.map((i) => normaliseUuid(i.key)).filter((key) => !parents.has(key)))
  // One goes with those under it.
  for (const { key, name, parentKey } of now)
    if (gone.has(key) && !(parentKey && gone.has(parentKey))) await taken(name, repo.delete(key))
  const depth = new Map([...parents.keys()].map((key) => [key, depthOf(parents, key) ?? 0]))
  const at = (item: DictionaryItemModel) => depth.get(normaliseUuid(item.key)) ?? 0
  const sorted = (translations: DictionaryItemModel['translations']) =>
    JSON.stringify([...translations].sort((a, b) => a.isoCode.localeCompare(b.isoCode)))
  const ordered = [...wanted].sort((a, b) => at(a) - at(b))
  // Names given up above are taken only by items written after, whichever came first.
  for (const item of ordered) {
    const here = byKey.get(normaliseUuid(item.key))
    if (
      here &&
      (here.name !== item.name || sorted(here.translations) !== sorted(item.translations))
    )
      await taken(
        item.name,
        repo.update(here.key, { name: item.name, translations: item.translations }),
      )
  }
  for (const item of ordered) {
    const here = byKey.get(normaliseUuid(item.key))
    if (!here)
      await taken(item.name, repo.create({ ...item, translations: [...item.translations] }))
    else if (item.parentKey && here.parentKey !== parents.get(here.key))
      await taken(item.name, repo.move(here.key, item.parentKey))
  }
}

/**
 * Story 789: writes Main's dictionary in `tx`, which is to be undone where it is in the way of
 * a scheduled workspace and nobody said to go ahead.
 */
export async function heldDictionary<T>(tx: Db, write: () => Promise<T>): Promise<T> {
  if (!(await anythingScheduled(tx))) return write()
  const before = await sharedDictionaryLines(tx)
  const done = await write()
  await filesInTheWay(tx, [
    { path: WORKSPACE_DICTIONARY, before, after: await sharedDictionaryLines(tx) },
  ])
  return done
}

/**
 * Main's dictionary port, each write by someone recorded as their change (story 392):
 * the dictionary as the file holds it, before and after.
 */
export function recordingDictionaryPort(
  db: Db,
  port: DictionaryPort,
  record: (by: string, before: string, after: string, tx?: Db) => Promise<void>,
  /** Story 789: the port on a transaction, and what follows a write made through it. */
  on: { tx(tx: Db): DictionaryPort; changed(): void },
): DictionaryPort {
  /** Made in one transaction while anything is scheduled, undone where it is in the way. */
  const heldTo = async (
    by: string | undefined,
    write: (port: DictionaryPort) => Promise<DictionaryWriteStatus>,
  ) => {
    const status = await db.transaction(async (tx) => {
      const before = await sharedDictionaryLines(tx)
      const status = await write(on.tx(tx))
      if (status !== 'Success') return status
      const after = await sharedDictionaryLines(tx)
      await filesInTheWay(tx, [{ path: WORKSPACE_DICTIONARY, before, after }])
      if (by && after !== before) await record(by, before, after, tx)
      return status
    })
    if (status === 'Success') on.changed()
    return status
  }
  const recorded = async (
    by: string | undefined,
    write: (port: DictionaryPort) => Promise<DictionaryWriteStatus>,
  ) => {
    if (await anythingScheduled(db)) return heldTo(by, write)
    const before = by ? await sharedDictionaryLines(db) : ''
    const status = await write(port)
    if (status === 'Success' && by) {
      const after = await sharedDictionaryLines(db)
      if (after !== before) await record(by, before, after)
    }
    return status
  }
  return {
    ...port,
    create: (item, by) => recorded(by, (own) => own.create(item)),
    update: (key, change, by) => recorded(by, (own) => own.update(key, change)),
    move: (key, parentKey, by) => recorded(by, (own) => own.move(key, parentKey)),
    delete: (key, by) => recorded(by, (own) => own.delete(key)),
  }
}

/** One item three ways: its name, its place and each language's words (story 585). Pure. */
function mergeItem(base: string, mine: string, theirs: string): string | undefined {
  const parts = (text: string) => {
    const item = JSON.parse(text) as DictionaryItemModel
    return new Map<string, string | null>([
      ['name', item.name],
      ['parent', item.parentKey ?? null],
      ...item.translations.map((t) => [`in ${t.isoCode}`, t.translation] as const),
    ])
  }
  const [b, m, t] = [parts(base), parts(mine), parts(theirs)]
  const kept = new Map<string, string | null>()
  for (const part of new Set([...b.keys(), ...m.keys(), ...t.keys()])) {
    const [was, ours, other] = [b.get(part), m.get(part), t.get(part)]
    if (ours !== other && ours !== was && other !== was) return undefined
    const value = ours === was ? other : ours
    if (value !== undefined) kept.set(part, value)
  }
  return JSON.stringify({
    key: (JSON.parse(mine) as DictionaryItemModel).key,
    name: kept.get('name'),
    parentKey: kept.get('parent') ?? null,
    translations: [...kept]
      .filter(([part]) => part.startsWith('in '))
      .map(([part, translation]) => ({ isoCode: part.slice(3), translation })),
  })
}

/**
 * Three ways by item key (story 392): each item as one side changed it, and null where
 * both changed the same words, name or place of one differently. Pure.
 */
export function mergeDictionaryLines(
  base: string | null,
  mine: string | null,
  theirs: string | null,
): { text: string } | null {
  const byKey = (text: string | null) =>
    new Map(readDictionaryLines(text ?? '').map((i) => [normaliseUuid(i.key), JSON.stringify(i)]))
  const b = byKey(base)
  const m = byKey(mine)
  const t = byKey(theirs)
  const out: DictionaryItemModel[] = []
  for (const key of new Set([...b.keys(), ...m.keys(), ...t.keys()])) {
    const was = b.get(key)
    const ours = m.get(key)
    const other = t.get(key)
    let kept: string | undefined
    if (ours === other) kept = ours
    else if (ours === was) kept = other
    else if (other === was) kept = ours
    else {
      kept = was && ours && other ? mergeItem(was, ours, other) : undefined
      if (!kept) return null
    }
    if (kept) out.push(JSON.parse(kept) as DictionaryItemModel)
  }
  return { text: writeDictionaryLines(out) }
}
