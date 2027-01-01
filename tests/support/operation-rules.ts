/**
 * Story 938: what operations done one after another are judged by. A site is read as Main, a
 * workspace and a visitor have it, and each rule says in words what breaks it.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  type Db,
  DocumentRepository,
  NodeRepository,
  PublicAccessRepository,
  ReadAhead,
  WorkspaceRepository,
} from '@crombolo/data'
import { ORIGIN } from './harness.ts'
import type { OperationsSite } from './workspace-operations.ts'

export type ItemKind = 'document' | 'media' | 'element' | 'folder'

export interface Text {
  name: string
  title: unknown
}

/** An item where it stands: its latest text, what is live, and who may see it. */
export interface Item extends Text {
  key: string
  kind: ItemKind
  parent: string | null
  /** Its place among those beside it; nothing in the Library, which is listed by name. */
  at: number
  binned: boolean
  live: Text | null
  /** Its own rule on who may see it. */
  rule: string | null
  /** A media item's file, and whether the store has it. */
  file: string | null
}

export type State = ReadonlyMap<string, Item>

export const RULES = [
  'server error',
  'refused',
  'half done',
  'meant',
  'quiet',
  'published',
  'unasked',
  'carried',
  'undone',
  'recorded',
  'opened',
  'served',
  'damage',
] as const
export type Rule = (typeof RULES)[number]
export interface Fault {
  rule: Rule
  says: string
  /** The operation of the sequence it came at. */
  at?: string
}

const KIND_OF: Record<string, ItemKind> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.WorkspaceDocument]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.WorkspaceElement]: 'element',
  [ObjectTypes.ElementContainer]: 'folder',
}
export const PUBLISHED: ReadonlySet<ItemKind> = new Set(['document', 'element'])
export const ORDERED: ReadonlySet<ItemKind> = new Set(['document', 'media'])

const titleOf = (values: ReadonlyArray<{ alias: string; value: unknown }>) =>
  values.find((v) => v.alias === 'title')?.value ?? null

const readings = new WeakMap<Db, Map<string, { written: string; read: unknown }>>()

/** What tells one reading of a site from the next: the rows written so far, and its media files. */
async function writtenTo(s: OperationsSite): Promise<string | undefined> {
  if (s.db.dialect.name !== 'sqlite') return undefined
  const [row] = await s.db.query<{ n: number }>('SELECT total_changes() AS n')
  const media = join(s.root, 'media')
  const files = existsSync(media) ? readdirSync(media, { recursive: true }).map(String) : []
  return `${row?.n} ${files.sort().join()}`
}

/** What `read` gives, read once for as long as nothing is written. */
export async function readOnce<T>(
  s: OperationsSite,
  what: string,
  read: () => Promise<T>,
): Promise<T> {
  const written = await writtenTo(s)
  const kept = readings.get(s.db) ?? new Map<string, { written: string; read: unknown }>()
  readings.set(s.db, kept)
  const last = kept.get(what)
  if (last && last.written === written) return last.read as T
  const now = await read()
  if (written !== undefined) kept.set(what, { written, read: now })
  return now
}

/** Main as it is stored, or a workspace as it will be once published: its moves, orders and removals made. */
export const stateOf = (s: OperationsSite, workspace?: string): Promise<State> =>
  readOnce(s, `state ${workspace}`, () => readState(s, workspace))

/** Put back by an undo, it is before what has taken its number since (story 1059). */
export const first = (item: Item): Item => {
  const order = Math.floor(item.at)
  return { ...item, at: order + (item.at - order) / 1e6 }
}

/** Two in one place are in the order they were made. */
const placed = (order: number | null | undefined, id: number) =>
  order === null || order === undefined ? undefined : order + id / 1e9

async function readState(s: OperationsSite, workspace?: string): Promise<State> {
  const { db } = s
  const nodeState = s.h.server.schema.nodeState
  const id = workspace ? (await new WorkspaceRepository(db).byKey(workspace))?.id : undefined
  if (workspace && id === undefined) throw new Error(`There is no workspace ${workspace}.`)
  const nodes = new NodeRepository(db, { workspace: id })
  const rows = await db.q
    .selectFrom('node')
    .select(['id', 'unique_id'])
    .where('node_object_type', 'in', Object.keys(KIND_OF))
    .where((eb) =>
      eb.or([
        eb('workspace_id', 'is', null),
        ...(id === undefined ? [] : [eb('workspace_id', '=', id)]),
      ]),
    )
    .execute()
  const found = await nodes.byKeys(rows.map((row) => String(row.unique_id)))
  const keys = new Map(found.map((node) => [node.id, node.key]))
  const parents = new Map(found.map((node) => [node.id, node.parentId]))
  const pending = id === undefined ? [] : await new WorkspaceRepository(db).pending(id)
  const touched = new Set(
    id === undefined
      ? []
      : (
          await db.q
            .selectFrom('workspace_document')
            .select('node_id')
            .where('workspace_id', '=', id)
            .execute()
        ).map((row) => Number(row.node_id)),
  )
  const written = new Set(
    id === undefined
      ? []
      : (
          await db.q
            .selectFrom('content_version')
            .select('node_id')
            .where('workspace_id', '=', id)
            .execute()
        ).map((row) => Number(row.node_id)),
  )
  const main = new DocumentRepository(db, { nodeState })
  // Read together, as each is read alone otherwise.
  const pages = new ReadAhead()
  pages.expect(
    'id',
    found.map((node) => node.id),
  )
  pages.expect(
    'key',
    found.map((node) => node.key),
  )
  const here = (id === undefined ? main : main.inWorkspace(id)).reading({ pages })
  const live = new Map<string, Text>()
  for (const kind of ['document', 'element'] as const)
    for (const { key, name, values } of await main.ofKind(kind).loadPublished())
      live.set(key, { name, title: titleOf(values) })
  const rules = new Map(
    (await new PublicAccessRepository(db).allRules()).map((rule) => [
      keys.get(rule.nodeId),
      [...rule.memberGroupNames, ...rule.memberUserNames].sort().join(),
    ]),
  )
  const state = new Map<string, Item>()
  for (const node of found) {
    const kind = KIND_OF[node.objectType ?? ''] as ItemKind
    const repo = kind === 'folder' ? undefined : here.ofKind(kind)
    const doc = await repo?.load(node)
    if (repo && !doc) throw new Error(`${node.key} can’t be read.`)
    const name = doc ? (doc.variants[0]?.name ?? '') : (node.text ?? '')
    const text = { name, title: doc ? titleOf(doc.values) : null }
    const src = (doc?.values.find((v) => v.alias === 'umbracoFile')?.value as { src?: string })?.src
    let served = live.get(node.key) ?? null
    let rule = rules.get(node.key) ?? null
    if (id !== undefined && repo && touched.has(node.id)) {
      if (PUBLISHED.has(kind)) {
        const up = (await repo.workspaceLiveness(node.key))?.live
        // One only touched is as Main has it (793).
        served = up ? (served && !written.has(node.id) ? served : text) : null
      }
      const set = await repo.workspaceAccess(node.key)
      if (set !== undefined)
        rule = set && [...set.memberGroups, ...set.memberUserNames].sort().join()
    }
    state.set(node.key, {
      key: node.key,
      kind,
      ...text,
      parent: keys.get(node.parentId) ?? null,
      at: ORDERED.has(kind) ? (placed(node.sortOrder, node.id) as number) : 0,
      binned: node.trashed,
      live: served,
      rule,
      file: src
        ? `${src} ${existsSync(join(s.root, 'media', ...src.replace(/^\/media\//, '').split('/')))}`
        : null,
    })
  }
  const binsItself = new Set(
    pending.flatMap(({ nodeId, kind }) => (kind === 'trash' ? [keys.get(nodeId)] : [])),
  )
  // Its trees show none of these until it is published, which does them in this order.
  for (const { nodeId, kind, targetParentId, sortOrder, baseParentId } of pending) {
    const key = keys.get(nodeId)
    const item = key === undefined ? undefined : state.get(key)
    if (!item) continue
    const branch = below(state, item.key)
    if (kind === 'delete') for (const each of [item.key, ...branch]) state.delete(each)
    else if (kind === 'trash') {
      for (const each of branch)
        state.set(each, { ...(state.get(each) as Item), binned: true, live: null })
      state.set(item.key, { ...item, parent: null, binned: true, live: null })
    } else if (kind === 'sort') {
      // An order is of what it was in: one Main has moved since keeps its place there (story 1071).
      if (baseParentId === null || parents.get(nodeId) === baseParentId)
        state.set(item.key, { ...item, at: placed(sortOrder, nodeId) ?? item.at })
    } else if (kind === 'move') {
      const parent = keys.get(targetParentId ?? -1) ?? null
      // Where it went is deleted in Main since, or in its bin: it stands where Main has it (story 1247).
      if (parent === null && (targetParentId ?? -1) > 0) continue
      const binned = parent !== null && state.get(parent)?.binned === true
      if (binned && !chain(state, parent).some((each) => binsItself.has(each.key))) continue
      const last = Math.max(-1, ...children(state, parent).map((i) => i.at)) + 1
      // Where Main has it there already, it keeps the place Main gave it (story 1141).
      const next = item.parent === parent && !item.binned ? item.at : last
      const at = ORDERED.has(item.kind) ? (placed(sortOrder, nodeId) ?? next) : 0
      const as = (each: Item) => ({ ...each, binned, live: binned ? null : each.live })
      if (item.binned !== binned)
        for (const each of branch) state.set(each, as(state.get(each) as Item))
      state.set(item.key, { ...as(item), parent, at })
    }
  }
  // What is in the bin serves nothing, whatever it is to be once it is out.
  for (const [key, item] of state)
    if (item.binned && item.live) state.set(key, { ...item, live: null })
  return state
}

/** What is under an item, in its order; null for the top level. */
export const children = (state: State, parent: string | null): Item[] =>
  [...state.values()]
    .filter((item) => item.parent === parent && (parent !== null || !item.binned))
    // The media library lists folders before files (246).
    .sort(
      (a, b) =>
        Number(a.file !== null) - Number(b.file !== null) ||
        a.at - b.at ||
        (a.key < b.key ? -1 : 1),
    )

/** The keys of all that is below an item. */
export function below(state: State, key: string): string[] {
  const out: string[] = []
  const walk = (parent: string) => {
    for (const item of state.values())
      if (item.parent === parent && !out.includes(item.key)) {
        out.push(item.key)
        walk(item.key)
      }
  }
  walk(key)
  return out
}

/** An item and all it is in, nearest first. */
export function chain(state: State, key: string): Item[] {
  const out: Item[] = []
  for (
    let at = state.get(key);
    at && !out.includes(at);
    at = at.parent ? state.get(at.parent) : undefined
  )
    out.push(at)
  return out
}

/** The pages a visitor who has not signed in should be served, with their text. */
export function openIn(state: State): Map<string, Text> {
  const out = new Map<string, Text>()
  for (const item of state.values()) {
    if (item.kind !== 'document' || !item.live) continue
    if (chain(state, item.key).every((each) => each.live && !each.binned && each.rule === null))
      out.set(item.key, item.live)
  }
  return out
}

/** The pages a visitor who has not signed in is served, of those the site has or had. */
export async function servedBy(
  s: OperationsSite,
  keys: Iterable<string>,
): Promise<Map<string, Text>> {
  const out = new Map<string, Text>()
  for (const key of keys) {
    const answer = await s.h.server.fetch(
      new Request(`${ORIGIN}/umbraco/delivery/api/v2/content/item/${key}`),
    )
    if (answer.ok) {
      const { name, properties } = (await answer.json()) as {
        name: string
        properties: { title?: unknown }
      }
      out.set(key, { name, title: properties.title ?? null })
    } else if (![401, 403, 404].includes(answer.status))
      throw new Error(`The delivery API answered ${answer.status}.`)
  }
  return out
}

export type Labels = ReadonlyMap<string, string>
const labelled = (labels: Labels, key: string | null) =>
  key === null
    ? 'the top'
    : (labels.get(key) ?? (key.startsWith('a copy of') ? key : 'something else'))
const words = (text: Text | null) => (text ? `“${text.name}: ${text.title}”` : 'nothing')

/** How an item differs from how it should be, in words. */
function itemDiffers(labels: Labels, was: Item, is: Item): string[] {
  const out: string[] = []
  if (was.name !== is.name || was.title !== is.title)
    out.push(`has ${words(is)}, not ${words(was)}`)
  if (was.binned !== is.binned) out.push(is.binned ? 'is in the bin' : 'is out of the bin')
  if (was.parent !== is.parent)
    out.push(`is in ${labelled(labels, is.parent)}, not ${labelled(labels, was.parent)}`)
  if (JSON.stringify(was.live) !== JSON.stringify(is.live))
    out.push(`serves ${words(is.live)}, not ${words(was.live)}`)
  if (was.rule !== is.rule) out.push(`is for ${is.rule ?? 'anyone'}, not ${was.rule ?? 'anyone'}`)
  if (was.file !== is.file) out.push(`has the file ${is.file}, not ${was.file}`)
  return out
}

/** How a site differs from how it should be: each item, then the order of each place. */
export function differs(labels: Labels, should: State, is: State): string[] {
  const out: string[] = []
  for (const key of new Set([...should.keys(), ...is.keys()])) {
    const [was, now] = [should.get(key), is.get(key)]
    const name = labelled(labels, key)
    if (!was) out.push(`${name} is there${now?.binned ? ', in the bin' : ''}`)
    else if (!now) out.push(`${name} is gone`)
    else out.push(...itemDiffers(labels, was, now).map((says) => `${name} ${says}`))
  }
  const parents = new Set([...should.values()].flatMap((i) => (i.binned ? [] : [i.parent])))
  for (const parent of parents) {
    const order = (state: State, other: State) =>
      children(state, parent)
        .filter((i) => ORDERED.has(i.kind) && other.get(i.key)?.parent === parent)
        .map((i) => labelled(labels, i.key))
        .join(', ')
    const [was, now] = [order(should, is), order(is, should)]
    if (was !== now) out.push(`in ${labelled(labels, parent)} the order is ${now}, not ${was}`)
  }
  return out
}

export const breaks = (rule: Rule, says: readonly string[]): Fault[] =>
  says.map((each) => ({ rule, says: each }))

/** An operation works whole or is refused with its reason: never a server error, nothing half done. */
export async function wholeOrRefused(
  answer: Response,
  labels: Labels,
  before: State,
  after: () => Promise<State>,
): Promise<{ done: boolean; reason: string; faults: Fault[] }> {
  if (answer.status < 300) return { done: true, reason: '', faults: [] }
  const reason = await reasonOf(answer)
  if (answer.status >= 500)
    return { done: false, reason, faults: breaks('server error', [`${answer.status} ${reason}`]) }
  const faults = reason ? [] : breaks('refused', [`${answer.status} with no reason`])
  const left = differs(labels, before, await after())
  faults.push(
    ...breaks(
      'half done',
      left.map((says) => `refused, and ${says}`),
    ),
  )
  return { done: false, reason, faults }
}

/** What a refusal says, whichever of our APIs it came from. */
export async function reasonOf(answer: Response): Promise<string> {
  const text = await answer.text()
  try {
    const { message, detail, title, blockers } = JSON.parse(text) as Record<string, unknown>
    return [
      Array.isArray(blockers) && blockers.length > 0 ? blockers.join(' ') : null,
      detail ?? message ?? title,
    ]
      .filter(Boolean)
      .join(' ')
  } catch {
    return text.trim()
  }
}

/** Nothing changes in Main, or in another workspace, until a workspace is published. */
export const quiet = (labels: Labels, where: string, before: State, after: State): Fault[] =>
  breaks(
    'quiet',
    differs(labels, before, after).map((says) => `${where}: ${says}`),
  )

/** An item that came beside one of its name may take a free one: “Offers (1)”. */
function renamedBeside(should: State, is: State): State {
  const next = new Map(should)
  for (const [key, was] of should) {
    const now = is.get(key)
    if (!now || now.name === was.name || now.name.replace(/ \(\d+\)$/, '') !== was.name) continue
    const beside = [...is.values()].some(
      (i) => i.key !== key && i.parent === now.parent && i.name === was.name,
    )
    const { name } = now
    // What was live may keep its name until it is published again.
    if (beside) next.set(key, { ...was, name, live: was.live && now.live })
  }
  return next
}

/** What the operation is meant to do, and nothing else: text, a file or an item goes only where it says. */
export const asMeant = (labels: Labels, meant: State, after: State): Fault[] =>
  breaks('meant', differs(labels, renamedBeside(meant, after), after))

const textOf = (item: Item | undefined) => item && { name: item.name, title: item.title }
const FIELDS = ['name', 'text', 'parent', 'binned', 'live', 'rule', 'file'] as const
const side = (item: Item | undefined, field: (typeof FIELDS)[number]) =>
  item === undefined
    ? 'gone'
    : field === 'text'
      ? JSON.stringify(item.title)
      : JSON.stringify(item[field])

type Field = (typeof FIELDS)[number]
/** What was asked about and answered, by item and field, with what Main had there. */
export type Answered = ReadonlyMap<string, ReadonlyMap<Field, string>>

const ASKED: Record<string, Field> = { '@name': 'name', '@access': 'rule', 'title||': 'text' }

/** The answers that still count, Main having what was chosen over, with those to be given now. */
export function answersNow(
  before: Answered,
  conflicts: ReadonlyArray<{ key: string; field: string }>,
  main: State,
): { still: Answered; all: Answered } {
  const still = new Map(
    [...before].map(([key, fields]) => [
      key,
      new Map([...fields].filter(([field, was]) => was === side(main.get(key), field))),
    ]),
  )
  const all = new Map([...still].map(([key, fields]) => [key, new Map(fields)]))
  for (const { key, field: asked } of conflicts) {
    const field = ASKED[asked] ?? 'file'
    const fields = all.get(key) ?? new Map<Field, string>()
    all.set(key, fields.set(field, side(main.get(key), field)))
  }
  return { still, all }
}

/**
 * Once published, Main reads as the workspace did, but for what Main changed since and was asked
 * about: `began` is Main as the workspace opened, `here` the workspace and `main` Main as it was
 * published. What both changed differently may go either way, as long as it was asked about.
 */
export function asPublished(
  labels: Labels,
  { began, here, main }: { began: State; here: State; main: State },
  after: State,
  asked: boolean,
  /** Those asked about, and answered, at a publish that was refused. */
  answered: Answered = new Map(),
): Fault[] {
  const faults: Fault[] = []
  const [mineNamed, mainNamed] = [renamedBeside(here, after), renamedBeside(main, after)]
  for (const key of new Set([...began.keys(), ...here.keys(), ...main.keys(), ...after.keys()])) {
    const [base, mine, theirs, now] = [began, mineNamed, mainNamed, after].map((state) =>
      state.get(key),
    )
    const name = labelled(labels, key)
    let both = false
    for (const field of FIELDS) {
      const [b, m, t, n] = [base, mine, theirs, now].map((item) => side(item, field))
      // Where it is, a workspace says only of what it moved or took away.
      const place = field === 'parent' || field === 'binned'
      if (m === t ? n === m : m === b && !place ? n === t : t === b && n === m) continue
      // What is in the bin, or went, serves nothing and is in nothing.
      if ((field === 'live' || field === 'parent') && (!now || now.binned)) continue
      // What goes with what the workspace took away was asked about with it.
      if (
        !mine &&
        theirs &&
        asked &&
        chain(main, key).some((i) => !here.has(i.key) && began.has(i.key))
      )
        if (!now) continue
      if (theirs && now?.binned && asked && chain(main, key).some((i) => here.get(i.key)?.binned))
        continue
      // Taken out of Main's bin, it is a draft (919).
      if (field === 'live' && theirs?.binned && !now?.live) continue
      // Live in one and changed in the other, it is live as it was changed.
      if (field === 'live' && (mine?.live || theirs?.live) && n === JSON.stringify(textOf(now)))
        continue
      if (place && base?.binned && theirs?.binned && n === m) continue
      if (m !== t && m !== b && t !== b) {
        // One taken down in either stays down, and nothing is asked (793).
        if (field !== 'live' && !answered.get(key)?.has(field)) both = true
        if (n === m || n === t) continue
      }
      faults.push({ rule: 'published', says: `${name}: ${field} is ${n}, not ${m === b ? t : m}` })
    }
    if (both && !asked)
      faults.push({ rule: 'unasked', says: `${name} was changed in both, and nothing was asked` })
  }
  const same = differs(labels, here, after).filter((says) => says.startsWith('in '))
  const moved = differs(labels, began, main).length > 0
  if (!moved) faults.push(...breaks('published', same))
  else faults.push(...breaks('published', reordered(labels, { began, here, main }, after)))
  return faults
}

/** What stands in Main's order no more, where the workspace gave none and moved nothing. */
function reordered(
  labels: Labels,
  { began, here, main }: { began: State; here: State; main: State },
  after: State,
): string[] {
  const out: string[] = []
  for (const parent of new Set([...main.values()].flatMap((i) => (i.binned ? [] : [i.parent])))) {
    const given = children(here, parent).some(({ key, at }) => {
      const [was, is] = [began.get(key), main.get(key)]
      if (is?.parent === parent && is.at === at) return false
      return was?.parent !== parent || was.at !== at
    })
    if (given) continue
    const order = (state: State, other: State) =>
      children(state, parent)
        .filter((i) => other.get(i.key)?.parent === parent)
        .map((i) => labelled(labels, i.key))
        .join(', ')
    const [was, now] = [order(main, after), order(after, main)]
    if (was !== now) out.push(`in ${labelled(labels, parent)} the order is ${now}, not ${was}`)
  }
  return out
}

/**
 * An undo puts back what was there before, or names what it can't. What changed since stands;
 * `before` and `after` are the site as the change found and left it.
 */
export function putBack(
  before: State,
  after: State,
  now: State,
  /** What was deleted from the bin, as it was then: a text it was given there comes back with it. */
  gone: State = new Map(),
): State {
  const out = new Map<string, Item>()
  const same = (a: Item, b: Item, fields: ReadonlyArray<keyof Item>) =>
    fields.every((field) => JSON.stringify(a[field]) === JSON.stringify(b[field]))
  const to = (is: Item, from: Item, fields: ReadonlyArray<keyof Item>): Item => ({
    ...is,
    ...Object.fromEntries(fields.map((field) => [field, from[field]])),
  })
  for (const key of new Set([...before.keys(), ...now.keys()])) {
    const [was, left, is] = [before.get(key), after.get(key), now.get(key)]
    if (!was && left && is) {
      // An imported folder stays with what else is put in it, and what the change made goes without.
      const stays = (folder: string | null) =>
        folder !== null &&
        !before.has(folder) &&
        after.get(folder)?.kind === 'folder' &&
        below(now, folder).some((each) => !after.has(each))
      if (stays(key)) {
        out.set(key, is)
        continue
      }
      // What a change made goes to the bin, with what it made below it.
      const top = !left.parent || before.has(left.parent) || stays(left.parent)
      const into = is.parent === null ? undefined : is.parent
      const goesBack = into && after.get(into)?.binned && before.get(into)?.binned === false
      // A Library folder goes back to the bin whole.
      const folder = left.parent ? before.get(left.parent) : undefined
      const whole =
        folder?.kind === 'folder' && folder.binned && !after.get(folder.key)?.binned && !is.binned
      if (is.binned && !goesBack) out.set(key, is)
      else
        out.set(key, { ...is, binned: true, live: null, parent: top && !whole ? null : is.parent })
      continue
    }
    if (!was) {
      if (is) out.set(key, is)
      continue
    }
    // What was deleted for good from the bin comes back with what it was put there with (934).
    if (!left || (!is && left.binned && !was.binned)) {
      const last = left && gone.get(key)
      const given =
        last && last.kind !== 'folder' && (last.name !== left.name || last.title !== left.title)
      out.set(key, first(given ? { ...was, name: last.name, title: last.title } : was))
      continue
    }
    if (!is) continue
    let next = is
    // Live before and after, only its text was changed: taken down or binned since, it stays so.
    const downSince = was.live && left.live && !is.live
    for (const field of ['live', 'rule', 'file', 'at'] as const)
      if (!same(was, left, [field]) && !(field === 'live' && downSince))
        next = to(next, was, [field])
    if (!same(was, left, ['name', 'title'])) next = to(next, was, ['name', 'title'])
    // Where it is goes back whole; one moved elsewhere since stays there, as does one binned by itself.
    const byItself = was.binned && !left.binned && is.binned && is.parent === null
    if (
      !byItself &&
      !same(was, left, ['parent', 'binned']) &&
      (is.binned || was.binned || same(left, is, ['parent', 'binned']))
    )
      next = first(to(next, was, ['parent', 'binned', 'at']))
    // One taken out of a branch in the bin goes back to the bin by itself (935).
    if (was.binned && !left.binned && was.parent !== left.parent) next = { ...next, parent: null }
    out.set(key, next)
  }
  return out
}

/** An undo's own words on what it does not put back. */
export interface UndoSaid {
  notBack: ReadonlyArray<{ name: string }>
  left: readonly string[]
  drafts: ReadonlyArray<{ name?: string; key?: string }>
}

export function asUndone(labels: Labels, should: State, is: State, said: UndoSaid): Fault[] {
  const named = (item: Item | undefined) =>
    item !== undefined &&
    [
      ...said.notBack.map((n) => n.name),
      ...said.left,
      ...said.drafts.map((d) => d.name ?? d.key ?? ''),
    ].some((says) => says.includes(item.name) || says.includes(item.key))
  const found: string[] = []
  const lenient = new Map(should)
  for (const [key, was] of should) {
    const now = is.get(key)
    if (now && (named(was) || named(now))) lenient.set(key, now)
    if (!now && named(was)) lenient.delete(key)
  }
  found.push(...differs(labels, renamedBeside(lenient, is), is))
  return breaks('undone', found)
}

/** Nobody can open what they could not before, unless an operation on who may see it gave it. */
export function opened(
  closed: ReadonlySet<string>,
  served: ReadonlyMap<string, Text>,
  labels: Labels,
): Fault[] {
  return breaks(
    'opened',
    [...served].flatMap(([key, text]) =>
      closed.has(String(text.title))
        ? [`${labelled(labels, key)} serves members’ ${words(text)} to anyone`]
        : [],
    ),
  )
}

/** The titles only members may read. */
export function closedText(state: State): Set<string> {
  const out = new Set<string>()
  for (const item of state.values())
    if (item.kind === 'document' && chain(state, item.key).some((each) => each.rule !== null)) {
      out.add(String(item.title))
      if (item.live) out.add(String(item.live.title))
    }
  return out
}

/** A visitor is served what Main has live, and no more. */
export function asServed(labels: Labels, state: State, served: ReadonlyMap<string, Text>): Fault[] {
  const should = openIn(state)
  const says: string[] = []
  for (const key of new Set([...should.keys(), ...served.keys()])) {
    const [was, now] = [should.get(key) ?? null, served.get(key) ?? null]
    if (JSON.stringify(was) !== JSON.stringify(now))
      says.push(`a visitor to ${labelled(labels, key)} gets ${words(now)}, not ${words(was)}`)
  }
  return breaks('served', says)
}
