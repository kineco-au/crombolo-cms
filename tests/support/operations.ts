/**
 * Story 938: what people do to pages, media and the Library, one list: how each is done, what it
 * needs first, what it is meant to change, and where it isn't tried. Pairs and sequences read it.
 */
import {
  below,
  chain,
  children,
  first,
  type Item,
  type ItemKind,
  ORDERED,
  PUBLISHED,
  type State,
} from './operation-rules.ts'
import { publishedForPage, reverted, type SequenceSite } from './operation-site.ts'
import type { ContentKind } from './workspace-operations.ts'

/** Published at once, by itself; or in a workspace that is open. */
export type Place = 'published' | 'a workspace'

/** What an operation is about to be done to. */
export interface Aim {
  s: SequenceSite
  /** The item, and what it is in; both may be gone. */
  key: string
  kind: ItemKind
  workspace?: string
  /** Main or the workspace as it stands. */
  now: State
  /** Main, where it is done in a workspace. */
  main?: State
  /** The change an undo puts back. */
  change?: string
}

export interface Done {
  answer: Response
  /** What it made, top first, where the operation makes something. */
  made?: string
}

/** The site as the operation should leave it, or why it is refused. */
export type Meant = State | { refused: string } | { may: State }
export const isRefused = (meant: Meant): meant is { refused: string } => 'refused' in meant
/** What it may do as well be refused as do. */
export const mayBe = (meant: Meant): meant is { may: State } => 'may' in meant
const GONE = 'it is gone'
const IN_BIN = 'it is in the bin'
const WITH = 'it was deleted with what it was in'
/** What is in the bin stays as it was deleted (story 1150). */
const inBin = (item: Item, meant: State): Meant => (item.binned ? { refused: IN_BIN } : meant)

export interface Operation {
  /** What the API calls it, for each kind it has. */
  operations: readonly string[]
  says: string
  /** Whether what is done next is done to what it made. */
  makes?: boolean
  /** Why it isn't tried on a kind, in a place. */
  not?(kind: ItemKind, place: Place, first: boolean): string | undefined
  run(aim: Aim): Promise<Done>
  /** `made` is what it made, once done. */
  meant(aim: Aim, after: State, made?: string): Meant
}

const id = (key: string | null) => (key ? { id: key } : null)
const at = (kind: ItemKind) => (kind === 'folder' ? 'element/folder' : kind)

/** A copy of a state to change. */
const changing = (state: State) => new Map(state)
const change = (state: Map<string, Item>, key: string, more: Partial<Item>) =>
  state.set(key, { ...(state.get(key) as Item), ...more })
const last = (state: State, parent: string | null) =>
  Math.max(0, ...children(state, parent).map((i) => i.at)) + 1

/** Saves an item under another name, which is its text too where it has one. */
export async function written(
  s: SequenceSite,
  kind: ItemKind,
  key: string,
  name: string,
  workspace?: string,
): Promise<Response> {
  if (kind === 'folder') return s.send('PUT', `/element/folder/${key}`, { name }, workspace)
  const read = await s.send('GET', `/${kind}/${key}`, undefined, workspace)
  const { values, variants } = s.body(kind, name) as unknown as Record<string, unknown>
  const now = read.ok ? ((await read.json()) as object) : s.body(kind, name)
  const next = { ...now, variants, ...(kind === 'media' ? {} : { values }) }
  return s.send('PUT', `/${kind}/${key}`, next, workspace)
}

/** Sets an item to go live with its workspace; a refusal is told in the answer, not its status. */
export async function broughtBack(
  s: SequenceSite,
  key: string,
  workspace: string,
): Promise<Response> {
  const answer = await s.send('POST', s.bringBack, { page: key }, workspace)
  if (!answer.ok) return answer
  const said = (await answer.json()) as { outcome: string; reasons?: string[] }
  return Response.json(
    { ...said, message: said.reasons?.join(' ') },
    { status: said.outcome === 'done' ? 200 : 409 },
  )
}

/** Where a move or a copy goes: the site's place for it, or the other where it is there already. */
export function goesTo(s: SequenceSite, now: State, key: string): string {
  const { target, spare } = s.keys
  const inTarget = key === target || now.get(key)?.parent === target
  return (inTarget ? spare : target) as string
}

/** The same of one in the bin: a place it was not in. */
function elsewhere(s: SequenceSite, now: State, key: string): string {
  const { target, spare } = s.keys
  const to = goesTo(s, now, key)
  return (s.binnedFrom.get(key) === to ? (to === target ? spare : target) : to) as string
}

function outOfBin(now: State, key: string): Map<string, Item> {
  const next = changing(now)
  for (const each of [key, ...below(now, key)]) change(next, each, { binned: false, live: null })
  return next
}

function without(now: State, key: string): State {
  const next = changing(now)
  for (const each of [key, ...below(now, key)]) next.delete(each)
  return next
}

/** It and all below it in the bin, and out of what is live. */
function binnedAs(now: State, key: string, made: ReadonlySet<string>): State {
  const next = changing(now)
  const branch = below(now, key)
  // What a workspace made has no bin of its own to go to: it goes.
  if (made.has(key)) for (const each of [key, ...branch]) next.delete(each)
  else {
    for (const each of branch) change(next, each, { binned: true, live: null })
    change(next, key, { binned: true, live: null, parent: null })
  }
  return next
}

const NOT_PUBLISHED = 'media and folders are not published'
const MAINS_FOLDERS = 'the Library’s folders are Main’s (390)'
const MAINS_BIN = 'the recycle bin is Main’s (390)'

const text = (kind: ItemKind, name: string) => ({
  name,
  title: PUBLISHED.has(kind) ? name : null,
})

/** The new items of a state under one, matched to what they should be by their text. */
function matched(
  after: State,
  from: State,
  source: string,
  top: string,
  as: (item: Item, copy: Item) => Item,
): Item[] {
  const out: Item[] = []
  const walk = (of: string, copy: string) => {
    const [item, made] = [from.get(of), after.get(copy)]
    if (!item || !made) return
    out.push(as(item, made))
    const [should, are] = [children(from, of), children(after, copy)]
    should.forEach((child) => {
      // Two of one name and text are two copies (1056).
      const same = are.findIndex((a) => a.title === child.title && a.name === child.name)
      const [found] = are.splice(Math.max(same, 0), 1)
      if (found) walk(child.key, found.key)
      else out.push({ ...child, key: `a copy of ${child.name}`, parent: copy, live: null })
    })
  }
  walk(source, top)
  return out
}

const makeIn = (kind: ItemKind): ContentKind =>
  kind === 'folder' || kind === 'element' ? 'element' : (kind as ContentKind)

/**
 * Why what is done to this kind in Main is in no change, and where that is said. All else is held
 * to being in one (story 1015).
 */
export const notRecorded = (operation: string, kind: ItemKind): string | undefined =>
  kind === 'folder' && /^(change|move)$/.test(operation)
    ? 'a Library folder renamed or moved is in no change (docs/changes.md)'
    : undefined

/** Why what was done to it may be in no change; undefined where it has to be in one. */
export function unrecorded(operation: string, kind: ItemKind, item?: Item): string | undefined {
  if (operation === 'delete' && item?.binned) return 'it is in the change that put it in the bin'
  if (operation === 'delete' && item?.kind === 'folder')
    return 'only an empty folder goes without the bin, and there is nothing in it to put back'
  return notRecorded(operation, kind)
}

/**
 * Whether it is done in a workspace that is then published. The rest Main does itself, or its own
 * request publishes: what is in the bin, the Library's folders, and a page taken down or brought back.
 */
export function inItsOwnWorkspace(operation: string, kind: ItemKind, item?: Item): boolean {
  if (operation === 'make') return true
  if (kind === 'folder' || /^(restore|restoreTo|undo|import)$/.test(operation)) return false
  if (/^(publish|unpublish)$/.test(operation)) return kind !== 'document'
  return !(operation === 'delete' && item?.binned)
}

export const RESTORES: ReadonlySet<string> = new Set(['restore', 'restoreTo'])

export const OPERATIONS: Record<string, Operation> = {
  make: {
    operations: ['PostDocument', 'PostMedia', 'PostElement'],
    says: 'make one in it',
    makes: true,
    not: (kind) => (kind === 'element' ? 'nothing is below a Library item' : undefined),
    async run({ s, key, kind, workspace }) {
      const name = s.fresh('Made')
      const answer = await s.send(
        'POST',
        `/${makeIn(kind)}`,
        s.body(makeIn(kind), name, key),
        workspace,
      )
      if (answer.status >= 300) return { answer }
      const made = s.keyOf(answer)
      s.label(made, 'what was made')
      if (kind !== 'folder') {
        const under = await s.make(makeIn(kind), s.fresh('Under it'), made, workspace)
        s.label(under, 'what was made under it')
      }
      return { answer, made }
    },
    meant({ key, kind, now }, after, made) {
      const into = now.get(key)
      if (!into) return { refused: GONE }
      if (into.binned) return { refused: IN_BIN }
      const next = changing(now)
      if (!made) return next
      const kindMade = kind === 'folder' ? 'element' : kind
      const add = (item: Item | undefined, parent: string, word: string) => {
        if (!item) return
        const name = item.name.startsWith(word) ? item.name : `${word}…`
        const own = text(kindMade, name)
        const live = PUBLISHED.has(kindMade) ? own : null
        next.set(item.key, {
          ...item,
          ...own,
          kind: kindMade,
          parent,
          at: kindMade === 'element' ? 0 : last(next, parent),
          binned: false,
          live,
          rule: null,
          file: null,
        })
      }
      add(after.get(made) ?? ({ key: made, name: 'Made' } as Item), key, 'Made')
      if (kind !== 'folder') add(children(after, made)[0], made, 'Under it')
      return next
    },
  },
  change: {
    operations: [
      'PutDocumentById',
      'PatchDocumentByIdPatch',
      'PutMediaById',
      'PutElementById',
      'PutElementFolderById',
    ],
    says: 'change it',
    not: (kind, place) =>
      kind === 'folder' && place === 'a workspace' ? MAINS_FOLDERS : undefined,
    run: async ({ s, key, kind, workspace }) => ({
      answer: await written(s, kind, key, s.fresh('Changed'), workspace),
    }),
    meant({ key, kind, now }, after) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      const is = after.get(key)?.name ?? ''
      const own = text(kind, is.startsWith('Changed') ? is : 'Changed…')
      const next = changing(now)
      change(next, key, { ...own, ...(item.live ? { live: own } : {}) })
      return inBin(item, next)
    },
  },
  publish: {
    operations: [
      'PutDocumentByIdPublish',
      'PutDocumentByIdUpdateAndPublish',
      'PutElementByIdPublish',
      'PutElementByIdUpdateAndPublish',
    ],
    says: 'publish it',
    not: (kind) => (PUBLISHED.has(kind) ? undefined : NOT_PUBLISHED),
    async run({ s, key, workspace }) {
      // In a workspace an item that is down is set to go live with it (793).
      if (workspace) return { answer: await broughtBack(s, key, workspace) }
      return { answer: await publishedForPage(s, 'bring-back', key) }
    },
    meant({ key, kind, now, workspace, main }, after) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      if (item.binned) return { refused: IN_BIN }
      const above = chain(now, key).slice(1)
      const next = changing(now)
      const own = { name: item.name, title: item.title }
      // Taken down in the workspace alone, it is as it was before (793).
      const was = main?.get(key)?.live
      const asItWas = was && JSON.stringify(was) === JSON.stringify(after.get(key)?.live)
      change(next, key, { live: asItWas ? was : own })
      // One that is live already is left as it is (793).
      if (item.live) return workspace ? now : { may: now }
      // Taken down here alone, it is put back as Main has it, beneath one that is down or not (1055).
      if (kind === 'document' && !was && above.some((i) => !i.live))
        return { refused: 'what it is in is not live' }
      return next
    },
  },
  unpublish: {
    operations: ['PutDocumentByIdUnpublish', 'PutElementByIdUnpublish'],
    says: 'take it down',
    not: (kind) => (PUBLISHED.has(kind) ? undefined : NOT_PUBLISHED),
    run: async ({ s, key, kind, workspace }) => ({
      answer: workspace
        ? await s.send('PUT', `/${kind}/${key}/unpublish`, { cultures: null }, workspace)
        : await publishedForPage(s, 'unpublish', key),
    }),
    meant({ s, key, now, workspace }) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      if (workspace && s.madeThere.has(key) && !item.live) return { may: now }
      if (!workspace && !item.live && !item.binned) return { may: now }
      const next = changing(now)
      change(next, key, { live: null })
      // Imported as a draft and set to go live there, it can be a draft again.
      if (workspace && s.madeThere.has(key) && s.liveThere.has(key)) return { may: next }
      if (workspace && s.madeThere.has(key))
        return { refused: 'it goes live with its workspace (793)' }
      return inBin(item, next)
    },
  },
  move: {
    operations: [
      'PutDocumentByIdMove',
      'PutMediaByIdMove',
      'PutElementByIdMove',
      'PutElementFolderByIdMove',
    ],
    says: 'move it',
    not: (kind, place) =>
      kind === 'folder' && place === 'a workspace' ? MAINS_FOLDERS : undefined,
    run: async ({ s, key, kind, workspace, now }) => ({
      answer: await s.send(
        'PUT',
        `/${at(kind)}/${key}/move`,
        { target: id(goesTo(s, now, key)) },
        workspace,
      ),
    }),
    meant({ s, key, now, main = now }) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      const to = goesTo(s, now, key)
      const into = now.get(to)
      if (!into) return { refused: 'where it goes is gone' }
      if (into.binned) return { refused: 'where it goes is in the bin' }
      if (to === key || below(now, key).includes(to)) return { refused: 'it goes into itself' }
      const stays = [item, main.get(key)].every((each) => each?.parent === to && !each.binned)
      const next = changing(now)
      change(next, key, {
        parent: to,
        at: stays ? item.at : ORDERED.has(item.kind) ? last(now, to) : 0,
      })
      return inBin(item, next)
    },
  },
  copy: {
    operations: ['PostDocumentByIdCopy', 'PostElementByIdCopy'],
    says: 'copy it',
    makes: true,
    not: (kind) =>
      kind === 'media' || kind === 'folder' ? 'media and folders are not copied' : undefined,
    async run({ s, key, kind, workspace, now }) {
      const answer = await s.send(
        'POST',
        `/${kind}/${key}/copy`,
        {
          target: id(goesTo(s, now, key)),
          ...(kind === 'document' ? { relateToOriginal: false, includeDescendants: true } : {}),
        },
        workspace,
      )
      if (answer.status >= 300) return { answer }
      const made = s.keyOf(answer)
      s.label(made, 'the copy')
      return { answer, made }
    },
    meant({ s, key, now, main }, after, made) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      const to = goesTo(s, now, key)
      const into = now.get(to)
      if (!into) return { refused: 'where it goes is gone' }
      if (into.binned) return { refused: 'where it goes is in the bin' }
      const next = changing(now)
      if (!made) return next
      // One kept to members by what it is in stays so, unless it goes where it is kept so too (1010).
      const views = [now, ...(main ? [main] : [])]
      // Of one in the recycle bin, what is over where it was counts (docs/permissions.md).
      const above = (state: State, of: string): Item[] => {
        const chained = chain(state, of)
        const top = chained.at(-1)
        const from = top?.binned ? s.binnedFrom.get(top.key) : undefined
        return from ? [...chained, ...above(state, from)] : chained
      }
      const over = (of: string) =>
        views.map((state) => above(state, of).find((i) => i.rule !== null)?.rule ?? null)
      // Each below it too, by where it is and what its own copy is put in.
      const overCopies = new Map([[to, over(to)]])
      const ruleOf = (from: Item, copied: string, parent: string) => {
        const above = overCopies.get(parent) ?? over(to)
        const keeps = over(from.key).find((rule) => rule !== null) ?? null
        const rule = from.rule ?? (above.every((each) => each === keeps) ? null : keeps)
        overCopies.set(copied, rule === null ? above : views.map(() => rule))
        return rule
      }
      for (const copy of matched(after, now, key, made, (from, copied) => {
        // A copy beside one of its name takes a free one.
        const name = copied.name.replace(/ \(\d+\)$/, '') === from.name ? copied.name : from.name
        const own = { name, title: from.title }
        const parent = from.key === key ? to : copied.parent
        return {
          ...copied,
          ...own,
          at: from.key === key && from.kind === 'document' ? last(now, to) : copied.at,
          parent,
          binned: false,
          live: own,
          rule: ruleOf(from, copied.key, parent ?? to),
          file: from.file,
        }
      }))
        next.set(copy.key, copy)
      return next
    },
  },
  sort: {
    operations: [
      'PutDocumentSort',
      'PutDocumentByIdSortChildren',
      'PutDocumentRootSortChildren',
      'PutMediaSort',
      'PutMediaByIdSortChildren',
      'PutMediaRootSortChildren',
    ],
    says: 'put it in another place in the order',
    not: (kind) =>
      kind === 'element' || kind === 'folder' ? 'the Library is listed by name' : undefined,
    run: async ({ s, key, kind, workspace, now }) => ({
      answer: await s.send(
        'PUT',
        `/${kind}/sort`,
        {
          parent: id(now.get(key)?.parent ?? null),
          sorting: otherOrder(now, key).map((each, sortOrder) => ({ id: each, sortOrder })),
        },
        workspace,
      ),
    }),
    meant({ key, now }) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      const next = changing(now)
      otherOrder(now, key).forEach((each, n) => {
        change(next, each, { at: n })
      })
      return inBin(item, next)
    },
  },
  bin: {
    operations: [
      'PutDocumentByIdMoveToRecycleBin',
      'PutMediaByIdMoveToRecycleBin',
      'PutElementByIdMoveToRecycleBin',
      'PutElementFolderByIdMoveToRecycleBin',
    ],
    says: 'bin it',
    not: (kind, place) =>
      kind === 'folder' && place === 'a workspace' ? MAINS_FOLDERS : undefined,
    run: async ({ s, key, kind, workspace }) => ({
      answer: await s.send('PUT', `/${at(kind)}/${key}/move-to-recycle-bin`, undefined, workspace),
    }),
    meant({ s, key, now, workspace, main }) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      if (!item.binned) return binnedAs(now, key, workspace ? s.madeThere : new Set())
      // One there already is refused, but for a Library folder, which is left; what Main alone binned, a workspace is told of.
      if (!workspace) return item.kind === 'folder' ? now : { refused: IN_BIN }
      return main?.get(key)?.binned ? { may: now } : now
    },
  },
  restore: {
    operations: [
      'PutRecycleBinDocumentByIdRestore',
      'PutRecycleBinMediaByIdRestore',
      'PutRecycleBinElementByIdRestore',
      'PutRecycleBinElementFolderByIdRestore',
    ],
    says: 'restore it',
    not: (_, place) => (place === 'a workspace' ? MAINS_BIN : undefined),
    run: async ({ s, key, kind, now }) => {
      const from = s.binnedFrom.get(key)
      return {
        answer: await s.send('PUT', `/recycle-bin/${at(kind)}/${key}/restore`, {
          target: id(from === undefined ? (now.get(key)?.parent ?? null) : from),
        }),
      }
    },
    meant({ s, key, now }) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      if (!item.binned) return { refused: 'it is not in the bin' }
      if (item.parent !== null) return { refused: WITH }
      const to = s.binnedFrom.get(key) ?? null
      const into = to === null ? undefined : now.get(to)
      if (to !== null && !into) return { refused: 'where it was is gone' }
      if (into?.binned) return { refused: 'where it was is in the bin' }
      const next = outOfBin(now, key)
      const at = s.binnedAt.get(key) ?? last(now, to)
      change(next, key, first({ ...item, parent: to, at: ORDERED.has(item.kind) ? at : 0 }))
      change(next, key, { binned: false, live: null })
      return next
    },
  },
  restoreTo: {
    operations: [
      'PutRecycleBinDocumentByIdRestore',
      'PutRecycleBinMediaByIdRestore',
      'PutRecycleBinElementByIdRestore',
      'PutRecycleBinElementFolderByIdRestore',
    ],
    says: 'restore it to another place',
    not: (_, place) => (place === 'a workspace' ? MAINS_BIN : undefined),
    run: async ({ s, key, kind, now }) => ({
      answer: await s.send('PUT', `/recycle-bin/${at(kind)}/${key}/restore`, {
        target: id(elsewhere(s, now, key)),
      }),
    }),
    meant({ s, key, now }) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      if (!item.binned) return { refused: 'it is not in the bin' }
      if (item.parent !== null) return { refused: WITH }
      const to = elsewhere(s, now, key)
      const into = now.get(to)
      if (!into) return { refused: 'where it goes is gone' }
      if (into.binned) return { refused: 'where it goes is in the bin' }
      const next = outOfBin(now, key)
      change(next, key, { parent: to, at: ORDERED.has(item.kind) ? last(now, to) : 0 })
      return next
    },
  },
  delete: {
    operations: [
      'DeleteDocumentById',
      'DeleteRecycleBinDocumentById',
      'DeleteRecycleBinDocument',
      'DeleteMediaById',
      'DeleteRecycleBinMediaById',
      'DeleteRecycleBinMedia',
      'DeleteElementById',
      'DeleteRecycleBinElementById',
      'DeleteRecycleBinElement',
      'DeleteElementFolderById',
      'DeleteRecycleBinElementFolderById',
    ],
    says: 'delete it for good',
    not: (kind, place) =>
      kind === 'folder' && place === 'a workspace' ? MAINS_FOLDERS : undefined,
    run: async ({ s, key, kind, workspace, now }) => ({
      answer: await s.send(
        'DELETE',
        now.get(key)?.binned && !workspace
          ? `/recycle-bin/${at(kind)}/${key}`
          : `/${at(kind)}/${key}`,
        undefined,
        workspace,
      ),
    }),
    meant({ key, kind, now, workspace }) {
      const item = now.get(key)
      if (!item) return { refused: GONE }
      if (workspace && item.binned) return { refused: IN_BIN }
      if (item.binned && item.parent !== null) return { refused: WITH }
      if (kind === 'folder' && !item.binned && below(now, key).length > 0)
        return { refused: 'it is not empty' }
      return without(now, key)
    },
  },
  undo: {
    operations: [],
    says: 'undo what was done to it',
    not: (kind, place) =>
      kind === 'folder' && place === 'a workspace' ? MAINS_FOLDERS : undefined,
    async run({ s, key, workspace, change: undone }) {
      if (workspace)
        return {
          answer: await s.send('DELETE', `${s.workspaces}/${workspace}/changes`, { page: key }),
        }
      return { answer: await reverted(s, undone as string) }
    },
    // What it puts back is worked out from the change itself: `putBack`.
    meant: ({ now }) => now,
  },
  import: {
    operations: [],
    says: 'import into it',
    makes: true,
    not: (kind, place, first) =>
      kind === 'element'
        ? 'nothing is below a Library item'
        : place === 'a workspace' && !first
          ? 'an import is staged in a workspace of its own (695)'
          : undefined,
    run: ({ s, key, kind, workspace }) => s.importInto(kind, key, workspace),
    meant({ s, key, kind, now, workspace }, after) {
      const into = now.get(key)
      if (!into) return { refused: GONE }
      if (into.binned) return { refused: IN_BIN }
      const next = changing(now)
      const brought = s.brings(kind)
      if (brought.some((b) => now.get(b.key)?.binned))
        return { refused: 'what it brings is binned' }
      brought.forEach(({ key: each, name, parent }, n) => {
        const was = now.get(each)
        const own = text(kind === 'folder' && n > 0 ? 'element' : kind, name)
        // Staged, its text is the package's again, for whoever publishes it to see.
        if (was && workspace && after.get(each)?.name === name) change(next, each, own)
        // The Library's folders are made by the publish (616).
        if (was || (workspace && kind === 'folder' && n === 0)) return
        next.set(each, {
          key: each,
          kind: kind === 'folder' && n > 0 ? 'element' : kind,
          ...own,
          parent: workspace && kind === 'folder' ? null : (parent ?? key),
          at: after.get(each)?.at ?? 0,
          binned: false,
          live: after.get(each)?.live ?? null,
          rule: null,
          file: null,
        })
      })
      // What was changed here since it came is not written over.
      const stands = brought.every(({ key: each, name, parent }) => {
        const was = now.get(each)
        return !was || (was.name === name && was.parent === (parent ?? key))
      })
      return stands ? next : { may: next }
    },
  },
}

/** What it is beside, with it moved to the front, or to the end where it is there already. */
function otherOrder(now: State, key: string): string[] {
  const item = now.get(key)
  if (!item) return [key]
  const beside = children(now, item.parent).map((i) => i.key)
  const rest = beside.filter((each) => each !== key)
  return beside[0] === key ? [...rest, key] : [key, ...rest]
}
