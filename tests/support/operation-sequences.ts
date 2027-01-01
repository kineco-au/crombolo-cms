/**
 * Story 938: sequences of operations chosen by a seed, some published at once and some in two workspaces, held to the
 * rules pairs are held to; and what fails cut down to the fewest steps that still do.
 */
import { type DialectName, TransferRunRepository } from '@crombolo/data'
import { settleAnswers } from './answers.ts'
import { askedBack, askedFirst } from './operation-asked.ts'
import { DAYS_PASS, daysPass, emptied, keptByWork } from './operation-days.ts'
import { publicFiles } from './operation-files.ts'
import { MIXED_OPERATIONS, mixedSteps, playedMixed } from './operation-mixed.ts'
import { asOnlyAChange, editedInWorkspace } from './operation-one-step.ts'
import {
  goLive,
  PLACES,
  placesOf,
  plain,
  type Run,
  type Step,
  step,
  visited,
  type Waiting,
} from './operation-pairs.ts'
import { EXCEPTED, WAITING } from './operation-pairs-waiting.ts'
import {
  asUndone,
  below,
  breaks,
  children,
  closedText,
  differs,
  type Fault,
  type Item,
  type ItemKind,
  quiet,
  type State,
  stateOf,
  type UndoSaid,
} from './operation-rules.ts'
import {
  changesOf,
  noteBinned,
  reverted,
  type SequenceSite,
  sequenceSite,
  TREES,
  type Tree,
  waitingPublished,
  waitingUndo,
  writesOf,
} from './operation-site.ts'
import { LEAVE_UNDO, PUBLISH_UNDO } from './operation-undo.ts'
import { takenDown, timeComes, type Untils, untils } from './operation-until.ts'
import { notRecorded, OPERATIONS, type Operation, RESTORES } from './operations.ts'
import { secondSite } from './second-site.ts'
import { expectUndamaged } from './undamaged.ts'

export const SEQUENCE_PLACES = ['published', 'one workspace', 'another'] as const
export type SequencePlace = (typeof SEQUENCE_PLACES)[number]

/** One step, naming what it is done to so that it stands when steps before it are taken out. */
export interface Planned {
  /** Its number, which later steps name it by. */
  id: number
  place: SequencePlace
  /** One of `OPERATIONS`; `go live`, which publishes the workspace; `DAYS_PASS`; or one of `operation-undo.ts`. */
  operation: string
  /** An item of the site by its name, or what an earlier step made. */
  on?: string | { madeBy: number; below?: true }
  /** The earlier step an undo in Main undoes. */
  undoes?: number
}

export type Between = readonly [first: DialectName, second: DialectName]
/** A tree of one kind, or the site with languages and types that the second alone judges. */
export type SequenceTree = Tree | 'mixed'
export interface Sequence {
  tree: SequenceTree
  steps: Planned[]
  /** The databases of the first site and the second, where they aren't both the run's (story 1049). */
  between?: Between
  /** Its workspaces are taken by the second site while they are open, where Main is as they found it. */
  ahead?: boolean
  /** Each workspace is published as a change with no workspace (story 1148). */
  once?: boolean
  /** Each workspace that puts pages up has a time they come down at, after the last step (story 1117). */
  until?: boolean
  /** Each workspace is asked for, by a member who may not publish it, before it goes live (story 1138). */
  asked?: boolean
  /** Each workspace has public files in it as it goes live (story 1221). Not in the mixed tree. */
  files?: boolean
}

/** On Postgres, two of three seeds go from one database to the other; on SQLite there is no other. */
export const betweenOf = (seed: number, dialect: DialectName): Between | undefined =>
  dialect === 'sqlite'
    ? undefined
    : ([undefined, ['postgres', 'sqlite'], ['sqlite', 'postgres']] as const)[seed % 3]

/** One seed in five sends its workspaces before they are published. */
export const aheadOf = (seed: number) => seed % 5 === 0

/** One seed in four publishes what its workspaces did as changes with no workspace (story 1148). */
export const onceOf = (seed: number) => seed % 4 === 1

/** One seed in five has the recycle bin's days pass, halfway and at the end (story 1152). */
export const daysOf = (seed: number) => seed % 5 === 3
export function withDays(sequence: Sequence): Sequence {
  const { steps } = sequence
  const days = (id: number): Planned => ({ id, place: 'published', operation: DAYS_PASS })
  const half = Math.ceil(steps.length / 2)
  return {
    ...sequence,
    steps: [...steps.slice(0, half), days(1001), ...steps.slice(half), days(1002)],
  }
}

/** One seed in seven has what its workspaces put up come down at a time (story 1117). */
export const untilOf = (seed: number) => seed % 7 === 2

/** One seed in three has its workspaces requested first (story 1138), but for those that are only changes. */
export const askedOf = (seed: number) => seed % 3 === 0 && !onceOf(seed)

/** One seed in five has public files in its workspaces (story 1221), but for those asked for and mere changes. */
export const filesIn = (seed: number) => seed % 5 === 2 && !onceOf(seed) && !askedOf(seed)

const PLACE = new RegExp(`^(${SEQUENCE_PLACES.join('|')}): (.+)$`)
const MADE = /^(what is below )?what step (\d+) made$/

/** Steps as they are printed and kept: `one workspace: move what step 1 made`. */
export const inWords = (steps: readonly Planned[]): string[] =>
  steps.map(({ place, operation, on, undoes }, n) => {
    const step = (id: number) => steps.findIndex((each) => each.id === id) + 1 || `${n + 1}, gone,`
    const what =
      typeof on === 'object'
        ? ` ${on.below ? 'what is below ' : ''}what step ${step(on.madeBy)} made`
        : on === undefined
          ? ''
          : ` ${on}`
    return `${place}: ${operation}${undoes === undefined ? '' : ` step ${step(undoes)}`}${what}`
  })

export function fromWords(words: readonly string[]): Planned[] {
  return words.map((says, n) => {
    const [, place, rest = ''] = PLACE.exec(says) ?? []
    if (!place) throw new Error(`“${says}” is no step: it begins with where it is done.`)
    const base = { id: n + 1, place: place as SequencePlace }
    if (rest === 'go live' || rest === DAYS_PASS) return { ...base, operation: rest }
    const [, asks, undone] =
      new RegExp(`^(undo|${LEAVE_UNDO}|${PUBLISH_UNDO}) step (\\d+)$`).exec(rest) ?? []
    if (asks) return { ...base, operation: asks, undoes: Number(undone) }
    const [, operation = '', what = ''] = /^(\w+) (.+)$/.exec(rest) ?? []
    if (!OPERATIONS[operation] && !MIXED_OPERATIONS[operation])
      throw new Error(`“${says}” is no step: there is no such operation.`)
    const made = MADE.exec(what)
    const on = made
      ? { madeBy: Number(made[2]), ...(made[1] ? { below: true as const } : {}) }
      : what
    return { ...base, operation, on }
  })
}

/** Numbers from a seed, the same for the same seed. */
export function numbers(seed: number): () => number {
  // splitmix32, so that seeds next to each other have nothing in common.
  let a = seed | 0
  return () => {
    a = (a + 0x9e3779b9) | 0
    let t = a ^ (a >>> 16)
    t = Math.imul(t, 0x21f0aaad)
    t ^= t >>> 15
    t = Math.imul(t, 0x735a2d97)
    return ((t ^ (t >>> 15)) >>> 0) / 4294967296
  }
}

const NAMED: Record<Tree, Readonly<Record<string, ItemKind>>> = {
  pages: Object.fromEntries(
    'Item Below Deep Above Target Spare Within Before Newer Never Down Members'
      .split(' ')
      .map((name) => [name, 'document']),
  ),
  media: Object.fromEntries(
    'Item Below Deep Above Target Spare Within Before Picture'
      .split(' ')
      .map((name) => [name, 'media']),
  ),
  library: {
    Item: 'folder',
    Below: 'folder',
    Above: 'folder',
    Target: 'folder',
    Spare: 'folder',
    Within: 'folder',
    Before: 'folder',
    Deep: 'element',
    Newer: 'element',
    Never: 'element',
    Down: 'element',
  },
}
const PICTURES = ['Deep', 'Picture']

interface Thing {
  on: NonNullable<Planned['on']>
  kind: ItemKind
  /** Where it can be found; Main's is everywhere. */
  place: SequencePlace
}

/** Five to ten steps from a seed: most on what an earlier step was done to, as people work. */
export function sequenceOf(seed: number): Sequence {
  const next = numbers(seed)
  if (seed % 4 === 3) return { tree: 'mixed', steps: mixedSteps(next, SEQUENCE_PLACES) }
  const one = <T>(of: readonly T[]) => of[Math.floor(next() * of.length)] as T
  const tree = one(TREES)
  const things: Thing[] = Object.entries(NAMED[tree]).map(([on, kind]) => ({
    on,
    kind,
    place: 'published',
  }))
  const touched: Thing[] = [one(things.slice(0, 3))]
  const steps: Planned[] = []
  const undone = new Set<number>()
  const recordless = new Set<number>()
  const binned: Thing[] = []
  const length = 5 + Math.floor(next() * 6)
  while (steps.length < length) {
    const id = steps.length + 1
    const place = one([...SEQUENCE_PLACES, 'published', 'one workspace'] as const)
    const inWorkspace = place !== 'published'
    const worked = steps.some((s) => s.place === place)
    if (inWorkspace && worked && next() < 0.15) {
      steps.push({ id, place, operation: 'go live' })
      for (const thing of things) if (thing.place === place) thing.place = 'published'
      continue
    }
    const found = (thing: Thing) => thing.place === 'published' || thing.place === place
    const near = touched.filter(found)
    const thing = near.length > 0 && next() < 0.65 ? one(near) : one(things.filter(found))
    let operation = one(Object.keys(OPERATIONS))
    if (operation === 'undo' && !inWorkspace) {
      const can = steps.filter(
        (s) =>
          !undone.has(s.id) &&
          (s.operation === 'go live' || (s.place === 'published' && !recordless.has(s.id))),
      )
      if (can.length === 0) continue
      const { id: undoes } = can.at(next() < 0.6 ? -1 : Math.floor(next() * can.length)) as Planned
      undone.add(undoes)
      steps.push({ id, place, operation, undoes })
      continue
    }
    let to = thing
    if (RESTORES.has(operation) && binned.length > 0) to = one(binned)
    else if (RESTORES.has(operation) && next() < 0.9) operation = 'bin'
    const held = tree === 'media' && PICTURES.includes(String(to.on))
    if (held && (operation === 'make' || operation === 'import')) continue
    const doing = OPERATIONS[operation] as Operation
    if (doing.not?.(to.kind, inWorkspace ? 'a workspace' : 'published', !worked)) continue
    steps.push({ id, place, operation, on: to.on })
    if (operation !== 'make' && notRecorded(operation, to.kind)) recordless.add(id)
    if (!touched.includes(to)) touched.push(to)
    if (operation === 'bin' && !inWorkspace) binned.push(to)
    if (!doing.makes) continue
    const kind =
      tree !== 'library'
        ? to.kind
        : operation === 'import'
          ? ('folder' as const)
          : ('element' as const)
    const made: Thing = { on: { madeBy: id }, kind, place }
    things.push(made)
    touched.push(made)
    if (tree !== 'library' && operation !== 'copy')
      things.push({ on: { madeBy: id, below: true }, kind, place })
  }
  return { tree, steps }
}

/** What an item has that a workspace and Main may each change; where it is counts as one thing. */
const PARTS = [
  ['name', 'title'],
  ['parent', 'binned'],
  ['at'],
  ['live'],
  ['rule'],
  ['file'],
] as const
/** Main's side of what a workspace changed, as it was when that was first changed; null for no item. */
type Base = Map<string, Partial<Item> | null>

/** What went along with a step on an item, each with Main's side of it from before that step. */
type Along = Map<string, Map<string, Partial<Item> | null | undefined>>

/** Undoes what was done to an item: what went along with it is as its own steps left it. */
function dropBase(base: Base, along: Along, key: string): void {
  base.delete(key)
  for (const [each, was] of along.get(key) ?? [])
    if (was === undefined) base.delete(each)
    else base.set(each, was)
  along.delete(key)
}

/** Keeps Main's side of what a step in a workspace changed, all but where it is for `target`. */
function noteBase(
  base: Base,
  along: Along,
  on: string,
  target: string | undefined,
  before: State,
  after: State,
  main: State,
): void {
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const [was, is, theirs] = [before.get(key), after.get(key), main.get(key)]
    const same = (part: readonly (keyof Item)[]) =>
      part.every((field) => JSON.stringify(was?.[field]) === JSON.stringify(is?.[field]))
    const place = (part: readonly string[]) => part.includes('parent') || part.includes('at')
    const parts = PARTS.filter((part) => (key === target && !place(part)) || !same(part))
    if (parts.length === 0 || base.get(key) === null) continue
    // What was made there is its own: undoing what it was made in leaves it.
    if (key === on) for (const went of along.values()) went.delete(key)
    else if (was || theirs) {
      const went = along.get(on) ?? new Map<string, Partial<Item> | null | undefined>()
      if (!went.has(key)) went.set(key, base.get(key))
      along.set(on, went)
    }
    if (!theirs) base.set(key, null)
    else {
      const taken = Object.fromEntries(
        parts.flatMap((part) => part.map((field) => [field, theirs[field]])),
      )
      // Moved again, it is Main's place now that was seen.
      const again = same(['parent', 'binned'])
        ? {}
        : { parent: theirs.parent, binned: theirs.binned }
      base.set(key, { ...taken, ...base.get(key), ...again })
    }
  }
}

/**
 * What a workspace made and Main has now too is one item (1039): what both have alike is what each
 * began from, and what they have otherwise neither did. One the workspace has deleted since is so
 * once that is undone, as it was `seen` there.
 */
function bothMade(
  { base, back, seen }: { base: Base; back: Base; seen: State },
  here: State,
  before: State,
  main: State,
): void {
  const both = [...base].flatMap(([key, as]) =>
    as === null && !before.has(key) && main.has(key) ? [key] : [],
  )
  for (const key of both) {
    const theirs = main.get(key) as Item
    base.set(key, begunAlike(here.get(key), theirs))
    if (!here.has(key)) back.set(key, begunAlike(seen.get(key), theirs))
  }
}

const begunAlike = (mine: Item | undefined, theirs: Item): Partial<Item> =>
  Object.fromEntries(
    PARTS.flat().flatMap((field) => {
      const alike = JSON.stringify(mine?.[field]) === JSON.stringify(theirs[field])
      return alike ? [[field, theirs[field]]] : field === 'at' ? [] : [[field, 'neither']]
    }),
  ) as Partial<Item>

export interface Played {
  steps: string[]
  faults: Fault[]
}

interface Done {
  made?: string | undefined
  below?: string | undefined
  changed?: Step['undoes']
}

/**
 * Does a sequence, publishes what is left in its workspaces, and says each rule it broke. A second
 * site takes each change of Main's as it is made, unless it is to go without.
 */
export async function played(
  {
    tree,
    steps,
    between,
    ahead = false,
    once = false,
    until = false,
    asked = false,
    files = false,
  }: Sequence,
  { alone = false }: { alone?: boolean } = {},
): Promise<Played> {
  if (tree === 'mixed') return playedMixed(steps, { between, alone, ahead, once, until, asked })
  const s = await sequenceSite(tree, {}, between?.[0])
  const start = await stateOf(s)
  const shared = { faults: [] as Fault[], steps: [] as string[], closed: closedText(start) }
  const byName = new Map([...s.labels].map(([key, name]) => [name, key]))
  const main: Run = { ...shared, s, began: start }
  type Open = Run & {
    base: Base
    along: Along
    /** Main's side of what is deleted there, for when that is undone; and what was last there. */
    back: Base
    seen: Map<string, Item>
    alone: boolean
    imported?: boolean
  }
  const open = new Map<SequencePlace, Open>()
  const down = until ? untils() : undefined
  const done = new Map<number, Done>()
  const nth = new Map<number, number>()
  /** The undos that wait to be published, by the step each undoes. */
  const undos = new Map<number, Waiting & { asked: number }>()
  let lastDone: number | undefined
  const second = alone ? undefined : await besideIt(s, between?.[1])
  const holding = files ? publicFiles(s, () => second?.s) : undefined
  const writes = second ? writesOf(s) : []
  /** What Main did last goes to the second site. */
  const carry = async (change: string | undefined) => {
    if (!second || shared.faults.length > 0) return
    shared.faults.push(...(await second.follow({ changes: change ? [change] : [], writes })))
    shared.steps.push(...second.steps.splice(0))
  }

  const keyOf = (on: Planned['on']) =>
    typeof on === 'string'
      ? byName.get(on)
      : on && (on.below ? done.get(on.madeBy)?.below : done.get(on.madeBy)?.made)

  /** Opens the workspace a place is, as it is first worked in. */
  const opened = async (place: SequencePlace, importing: boolean) => {
    const there = open.get(place)
    if (there) return there
    const own: SequenceSite = {
      ...s,
      madeThere: new Set(),
      removedThere: new Set(),
      wentThere: new Map(),
      sortedThere: new Map(),
      movedThere: new Set(),
      liveThere: new Set(),
      downThere: new Set(),
      outOfBinThere: new Set(),
    }
    const run: Open = {
      ...shared,
      s: own,
      began: await stateOf(s),
      base: new Map(),
      along: new Map(),
      back: new Map(),
      seen: new Map(),
      alone: true,
    }
    if (!importing) Object.assign(run, { workspace: await s.opened(place) })
    open.set(place, run)
    return run
  }

  /** Once Main has changed: what a workspace made there and it now has are one, undone there or not. */
  const gained = async (before: State) => {
    const now = await stateOf(s)
    for (const run of open.values()) {
      const { workspace, s: own } = run
      if (!workspace) continue
      bothMade(run, await stateOf(s, workspace), before, now)
      for (const key of own.madeThere) if (now.has(key)) own.madeThere.delete(key)
    }
  }

  /** Publishes one; what Main does next is no longer that workspace's alone. */
  const live = async (place: SequencePlace): Promise<Step['undoes']> => {
    const run = open.get(place)
    if (!run?.workspace) return undefined
    const now = await stateOf(s)
    // What the workspace has done nothing to is read as Main has it now.
    const began = new Map(now)
    for (const [key, as] of run.base) {
      const item = now.get(key)
      if (as === null) began.delete(key)
      else if (item) began.set(key, { ...item, ...as })
      else if (as.name !== undefined) began.set(key, as as Item)
    }
    run.began = began
    run.mixed = !run.alone
    const before = shared.steps.length
    if (once) await asOnlyAChange(s.h, run.workspace)
    if (holding) shared.faults.push(...(await holding.put(run.workspace)))
    if (ahead && run.alone) await second?.takeOpen(run.workspace)
    const requested = asked ? await askedFirst(s, run.workspace) : undefined
    if (requested) {
      shared.steps.push(requested.says)
      shared.faults.push(...breaks('meant', requested.faults))
    }
    const published = await goLive(run, run.alone, down)
    for (let n = before; n < shared.steps.length; n++)
      shared.steps[n] = `${place}, ${shared.steps[n]}`
    if (!published) {
      if (requested?.asked) await askedBack(s, run.workspace)
      if (once) await editedInWorkspace(s.h, run.workspace)
      if (second && ahead) second.parted = true
      return undefined
    }
    open.delete(place)
    for (const each of open.values()) each.alone = false
    await gained(now)
    writes.length = 0
    holding?.published(run.workspace, published.change)
    await carry(published.change)
    if (holding) shared.faults.push(...holding.wrong(second?.parted ?? false))
    return published
  }

  /** What was put up until a time comes down at it, which is then undone. */
  const comesDown = async (its: Untils) => {
    const [before, recorded] = [await stateOf(s), await changesOf(s)]
    writes.length = 0
    shared.faults.push(...breaks('refused', await timeComes(s, its)))
    const after = await stateOf(s)
    const should = takenDown(before, its)
    shared.steps.push(`the time to unpublish comes: ${its.up.length} put up`)
    shared.faults.push(...breaks('meant', differs(s.labels, should, after)))
    const changes = (await changesOf(s)).filter((each) => !recorded.includes(each)).reverse()
    if (differs(s.labels, before, after).length === 0) return
    if (changes.length === 0)
      shared.faults.push(...breaks('recorded', ['what came down is in no change']))
    if (second && shared.faults.length === 0) {
      shared.faults.push(...(await second.follow({ changes, writes })))
      shared.steps.push(...second.steps.splice(0))
    }
    if (shared.faults.length > 0) return
    const said: UndoSaid = { notBack: [], left: [], drafts: [] }
    for (const change of changes.toReversed()) {
      const undone = await reverted(s, change)
      const waits = await waitingUndo(undone)
      const text = await undone.text()
      // All it was to take down had gone: it did nothing, and there is nothing to undo.
      if (
        undone.status === 409 &&
        (await new TransferRunRepository(s.db).changes(change)).length === 0
      )
        continue
      if (!undone.ok) shared.faults.push(...breaks('refused', [`undoing it was refused: ${text}`]))
      else {
        const its = JSON.parse(text) as UndoSaid
        said.notBack = [...said.notBack, ...its.notBack]
        said.left = [...said.left, ...its.left]
        said.drafts = [...said.drafts, ...its.drafts]
      }
      if (!waits) continue
      const live = await waitingPublished(s, waits)
      if (!live.ok)
        shared.faults.push(
          ...breaks('refused', [`publishing its undo was refused: ${await live.text()}`]),
        )
    }
    shared.faults.push(...asUndone(s.labels, before, await stateOf(s), said))
  }

  /** The bin's days pass on this site, and then on the other, which has days of its own. */
  const passes = async () => {
    const [before, recorded] = [await stateOf(s), await changesOf(s)]
    writes.length = 0
    const stays = await keptByWork(s)
    shared.faults.push(...breaks('refused', await daysPass(s, stays)))
    const after = await stateOf(s)
    shared.steps.push(`Main, ${DAYS_PASS}: ${before.size - after.size} gone from the bin`)
    shared.faults.push(...breaks('meant', differs(s.labels, emptied(before, stays), after)))
    noteBinned(s, before, after)
    for (const each of open.values()) each.alone = false
    await gained(before)
    lastDone = undefined
    const changes = (await changesOf(s)).filter((each) => !recorded.includes(each))
    if (changes.length > 1)
      shared.faults.push(...breaks('recorded', ['what went is in more changes than one']))
    if (!second || shared.faults.length > 0) return
    shared.faults.push(...(await second.follow({ changes, writes })))
    // The other has no such workspace, so its days pass once the work is published.
    if (!second.parted && stays.size === 0 && shared.faults.length === 0) {
      shared.faults.push(...breaks('refused', await daysPass(second.s)))
      shared.faults.push(...(await second.follow({ changes: [], writes: [] })))
    }
    shared.steps.push(...second.steps.splice(0))
  }

  const doStep = async (planned: Planned): Promise<void> => {
    const { id, place, operation, on, undoes } = planned
    const skip = (why: string) => shared.steps.push(`${place}, ${operation}: ${why}`)
    if (operation === DAYS_PASS) return passes()
    if (operation === 'go live') {
      const changed = await live(place)
      if (changed) done.set(id, { changed })
      lastDone = id
      return
    }
    const inWorkspace = place !== 'published'
    const changed = undoes === undefined ? undefined : done.get(undoes)?.changed
    if (undoes !== undefined && !changed?.change) return void skip('there is nothing to undo')
    const waits = undoes === undefined ? undefined : undos.get(undoes)
    if (operation === PUBLISH_UNDO && !waits) return void skip('no undo of it waits')
    const key = undoes === undefined ? keyOf(on) : s.keys.item
    if (!key) return void skip('what it is done to was never made')
    const importing = inWorkspace && operation === 'import'
    if (importing && open.has(place)) return void skip('an import has a workspace of its own (695)')
    if (importing && [...open.values()].some((r) => r.imported))
      return void skip('it goes into the workspace it is in already')
    const run = inWorkspace ? await opened(place, importing) : main
    const mainWas = await stateOf(s)
    const was = run.workspace ? await stateOf(s, run.workspace) : mainWas
    const kind = was.get(key)?.kind ?? mainWas.get(key)?.kind ?? start.get(key)?.kind
    const others = [...open.entries()].filter(([other, r]) => other !== place && r.workspace)
    const theirs = inWorkspace
      ? await Promise.all(others.map(async ([, r]) => stateOf(s, r.workspace)))
      : []
    const from = shared.steps.length
    writes.length = 0
    const asks = undoes === undefined ? operation : 'undo'
    const did = await step(run, {
      operation: asks,
      ...(operation === LEAVE_UNDO ? { undo: 'leave' as const } : {}),
      ...(operation === PUBLISH_UNDO && waits ? { undo: waits } : {}),
      key,
      kind: kind ?? (tree === 'pages' ? 'document' : tree === 'media' ? 'media' : 'element'),
      inWorkspace,
      mayRefuse: /has not changed that page|Undo that first\.$/,
      ...(changed ? { undoes: { ...changed, followed: undoes !== lastDone } } : {}),
    })
    if (did.waiting) undos.set(undoes as number, { ...did.waiting, asked: id })
    else if (undoes !== undefined) undos.delete(undoes)
    if (!inWorkspace && !did.waiting) {
      for (const each of open.values()) each.alone = false
      await gained(mainWas)
    }
    if (!did.waiting) lastDone = id
    for (let n = from; n < shared.steps.length; n++)
      shared.steps[n] = String(shared.steps[n])
        .replace('in the workspace', place)
        .replace(`undo Item`, undoes === undefined ? 'undo Item' : `undo step ${nth.get(undoes)}`)
    if (importing) {
      run.s.staged = s.staged as string
      delete s.staged
      if (run.workspace) (run as Open).imported = true
      else open.delete(place)
    }
    if (inWorkspace) {
      const { base, along, back, seen } = run as Open
      const refused = shared.steps.at(-1)?.includes(': refused')
      if (refused) {
        // It did nothing, which `step` has seen to.
      } else if (operation === 'undo') {
        dropBase(base, along, key)
        for (const [each, as] of back) {
          if (!did.after.has(each)) continue
          base.set(each, as)
          back.delete(each)
        }
      } else {
        // These take the whole item into the workspace; the others only what they change.
        const whole = /^(change|publish|unpublish)$/.test(operation) ? key : undefined
        const now = await stateOf(s)
        noteBase(base, along, key, whole, did.before, did.after, now)
        // Moved again, it takes what is below it along from where Main has that now (story 1065).
        // So it is itself, moved to where it is already.
        if (operation === 'move')
          for (const each of [key, ...below(now, key)]) {
            const [as, theirs] = [base.get(each), now.get(each)]
            if (as?.binned === undefined || !theirs) continue
            const { parent, binned } = theirs
            base.set(each, { ...as, binned, ...(each === key ? { parent } : {}) })
          }
      }
      for (const [each, item] of did.after) seen.set(each, item)
      for (const [n, [other, r]] of others.entries())
        shared.faults.push(
          ...quiet(s.labels, other, theirs[n] as State, await stateOf(s, r.workspace)),
        )
    }
    const under = did.made ? children(did.after, did.made)[0]?.key : undefined
    if (did.made) {
      const says = operation === 'copy' ? 'the copy' : 'what was made'
      if (operation !== 'import') s.label(did.made, `${says} by step ${nth.get(id)}`)
      if (under && operation === 'make') s.label(under, `what step ${nth.get(id)} made under it`)
    }
    if (!inWorkspace) await carry(did.change)
    if (holding && !inWorkspace) {
      if (changed?.change && did.change) holding.undone(changed.change, did.change)
      shared.faults.push(...holding.wrong(second?.parted ?? false))
    }
    done.set(id, {
      made: did.made,
      below: under,
      ...(did.change && !inWorkspace
        ? { changed: { change: did.change, before: did.before, after: did.after } }
        : {}),
    })
    // What a step undoes of an undo asked for earlier is what its publish did.
    if (operation === PUBLISH_UNDO && waits) done.set(waits.asked, done.get(id) as Done)
  }

  /** The operation that something broke at, which is the last one done. */
  let at: string | undefined
  try {
    for (const [n, planned] of steps.entries()) {
      nth.set(planned.id, n + 1)
      await doStep(planned)
      if (shared.faults.length > 0) {
        at = planned.operation
        break
      }
    }
    if (shared.faults.length === 0)
      for (const place of [...open.keys()]) {
        await live(place)
        if (shared.faults.length > 0) break
      }
    if (down && shared.faults.length === 0) await comesDown(down)
    if (shared.faults.length === 0) await visited(main, await stateOf(s))
  } finally {
    await expectUndamaged(s.h).catch((error: Error) => {
      const [, ...says] = error.message.split('\n')
      shared.faults.push(...breaks('damage', says.length > 0 ? says : [error.message]))
    })
    if (second)
      await expectUndamaged(second.s.h).catch((error: Error) => {
        shared.faults.push(...breaks('damage', [`on the other site: ${error.message}`]))
      })
    shared.faults.push(...breaks('server error', await settleAnswers()))
    for (const each of [s, second]) await each?.close().catch(() => {})
  }
  const faults = plain(main, s).map((fault) => (at ? { ...fault, at } : fault))
  return { steps: shared.steps, faults }
}

const OWN_TYPE = {
  'components/content-types/aardvark.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const aardvark = pageType({ name: 'Aardvark', allowAtRoot: true })
`,
  'components/content-types/aardvark.tsx': 'export default () => <main />\n',
}

/** The second site of a tree: the first's items, and a branch of its own in its bin. */
export const besideIt = (s: SequenceSite, dialect?: DialectName) =>
  secondSite(
    s,
    {
      name: s.tree,
      from: s,
      writes: s.beganWith,
      files: OWN_TYPE,
      async before(there) {
        const kind = s.tree === 'pages' ? 'document' : s.tree === 'media' ? 'media' : 'element'
        const top = await there.make(kind, 'Its own', null)
        if (kind !== 'element') await there.make(kind, 'Its own below', top)
        await there.ok('PUT', `/${kind}/${top}/move-to-recycle-bin`)
      },
    },
    s.labels,
    dialect,
  )

const placeOf = (place: SequencePlace) => (place === 'published' ? place : 'a workspace')

/** Whether a sequence holds the two operations of a pair, in its order and places. */
function holds({ tree, steps }: Sequence, id: string): boolean {
  const where = PLACES.find((each) => id.startsWith(`${tree} ${each}: `))
  const pair = /: (?:leaf: )?(\w+), then (\w+)/.exec(id)
  if (!where || !pair) return false
  const [one, two] = placesOf(where)
  const [, first, then] = pair
  return steps.some(
    (a, n) =>
      a.operation === first &&
      placeOf(a.place) === one &&
      steps
        .slice(n + 1)
        .some(
          (b) =>
            b.operation === then &&
            placeOf(b.place) === two &&
            (one !== two || a.place === b.place),
        ),
  )
}

const said = ({ rule, says }: Fault) => `${rule}: ${says}`

/** Whether it has a step after which a story's fault shows. */
const after = ({ tree, steps, ahead }: Sequence, which: RegExp) =>
  steps.some(({ place, operation }) =>
    which.test(
      `${tree} ${place === 'published' ? place : 'in a workspace'}: ${operation}${ahead && place !== 'published' ? ', taken while open' : ''}`,
    ),
  )

/** The story each fault waits for, where a pair in the sequence fails so too; null for a new one. */
export function waitsFor(sequence: Sequence, faults: readonly Fault[]) {
  return faults
    .filter((fault) => !EXCEPTED.some((e) => !e.pairs && e.fault.test(said(fault))))
    .map((fault) => {
      const waits = WAITING.find(
        (w) =>
          w.fault.test(said(fault)) &&
          (!w.at || w.at.test(fault.at ?? '')) &&
          (w.after
            ? [w.after].flat().every((each) => after(sequence, each as RegExp))
            : w.pairs.some((id) => holds(sequence, id))),
      )
      return { fault: said(fault), story: waits?.story ?? null, hides: !!waits && !waits.at }
    })
}

/** What is new in what a sequence broke: nothing beside what waits for a story, but for one known by where it comes. */
export function newIn(sequence: Sequence, faults: readonly Fault[]): string[] {
  const all = waitsFor(sequence, faults)
  if (all.some((each) => each.hides)) return []
  return all.flatMap((each) => (each.story === null ? [each.fault] : []))
}

/** The fewest steps that still fail, each taken out in turn until none can be. */
export async function shortened(
  sequence: Sequence,
  fails: (sequence: Sequence) => Promise<boolean>,
): Promise<Sequence> {
  let { steps } = sequence
  for (let size = Math.ceil(steps.length / 2); size > 0; ) {
    let less = false
    for (let from = steps.length - size; from > -size; from -= size) {
      const without = steps.filter((_, n) => n < from || n >= from + size)
      if (without.length === steps.length || without.length === 0) continue
      if (await fails({ ...sequence, steps: without })) {
        steps = without
        less = true
      }
    }
    if (!less || size > 1) size = size === 1 ? 0 : Math.floor(size / 2)
  }
  return { ...sequence, steps }
}

/** What broke, by its rule and its words but for names, so that one cause is told once. */
export const causeOf = (fault: string) =>
  fault.replace(/“[^”]*”|"[^"]*"|\d+/g, '…').replace(/<[^>]*>/g, 'it')
