/**
 * Story 938: every pair of operations: one, then another on the same item, on what it is in or on
 * what is below it: each published at once, in one workspace, and across the two (story 1124).
 */
import { describe, expect, test } from 'bun:test'
import { settleAnswers } from './answers.ts'
import { dialectUnderTest } from './db.ts'
import { carried } from './operation-carried.ts'
import { EXCEPTED, WAITING } from './operation-pairs-waiting.ts'
import {
  type Answered,
  answersNow,
  asMeant,
  asPublished,
  asServed,
  asUndone,
  below,
  breaks,
  chain,
  children,
  closedText,
  differs,
  type Fault,
  type Item,
  type ItemKind,
  type Labels,
  opened,
  PUBLISHED,
  putBack,
  quiet,
  reasonOf,
  type State,
  servedBy,
  stateOf,
  type UndoSaid,
  wholeOrRefused,
} from './operation-rules.ts'
import { KEPT } from './operation-sequences-kept.ts'
import {
  changesOf,
  closeChanges,
  noteBinned,
  publishedAtOnce,
  reverted,
  type SequenceSite,
  sequenceSite,
  type Tree,
  waitingPublished,
  waitingUndo,
} from './operation-site.ts'
import { type Untils, withUntil } from './operation-until.ts'
import {
  type Aim,
  type Done,
  goesTo,
  inItsOwnWorkspace,
  isRefused,
  mayBe,
  notRecorded,
  OPERATIONS,
  type Operation,
  type Place,
  RESTORES,
  unrecorded,
  written,
} from './operations.ts'
import { expectUndamaged } from './undamaged.ts'
import { ACCEPT } from './workspace-operations.ts'

export const PLACES = [
  'published, then published',
  'in one workspace',
  'in a workspace, then published by another',
  'published by another, then in a workspace',
] as const
export type Where = (typeof PLACES)[number]
export const ON = ['it', 'what it is in', 'what is below it'] as const
export type On = (typeof ON)[number]
/** What the first is done to: something with items in it, or something with none. */
export type Subject = 'branch' | 'leaf'
export const SUBJECTS: Readonly<Record<Tree, readonly Subject[]>> = {
  pages: ['branch'],
  media: ['branch', 'leaf'],
  library: ['branch', 'leaf'],
}

export interface Pair {
  tree: Tree
  where: Where
  subject: Subject
  first: string
  then: string
  on: On
}

const op = (name: string) => OPERATIONS[name] as Operation
export const nameOf = ({ subject, first, then, on }: Omit<Pair, 'tree' | 'where'>) =>
  `${subject === 'leaf' ? 'leaf: ' : ''}${first}, then ${then}${on === 'it' ? '' : ` ${on}`}`
export const idOf = (pair: Pair) => `${pair.tree} ${pair.where}: ${nameOf(pair)}`

export const kindOf = (tree: Tree, what: 'branch' | 'leaf'): ItemKind =>
  tree === 'pages'
    ? 'document'
    : tree === 'media'
      ? 'media'
      : what === 'branch'
        ? 'folder'
        : 'element'

export const placesOf = (where: Where): readonly [Place, Place] =>
  where === 'published, then published'
    ? ['published', 'published']
    : where === 'in one workspace'
      ? ['a workspace', 'a workspace']
      : where === 'in a workspace, then published by another'
        ? ['a workspace', 'published']
        : ['published', 'a workspace']

/** Why a pair isn't tried; undefined for one that is. */
export function whyNot({ tree, where, subject, first, then, on }: Pair): string | undefined {
  const kind = kindOf(tree, subject)
  const [one, two] = placesOf(where)
  const across = one !== two
  if (across && on !== 'it') return 'across places both are done to the same item'
  if (subject === 'leaf' && on === 'what is below it') return 'nothing is below it'
  const makes = op(first).makes === true
  const not = op(first).not?.(kind, one, true)
  if (not) return not
  if (tree === 'library' && first === 'make' && on === 'what is below it')
    return 'nothing is below a Library item'
  const target: ItemKind =
    tree !== 'library'
      ? kind
      : on === 'what it is in'
        ? 'folder'
        : on === 'what is below it'
          ? makes
            ? 'element'
            : 'folder'
          : makes && !across && first === 'make'
            ? 'element'
            : kind
  const and = op(then).not?.(target, two, false)
  if (and) return and
  if (tree === 'media' && subject === 'leaf') {
    const into = on === 'it' && [first, then].find((each) => each === 'make' || each === 'import')
    if (into || first === 'make' || first === 'import') return 'a picture holds nothing'
  }
  if (then === 'undo' && two === 'published' && !across && on === 'it' && first !== 'undo') {
    const why = first === 'make' ? undefined : notRecorded(first, kind)
    if (why) return why
  }
  if (tree === 'library' && subject === 'branch' && first === 'import' && one === 'a workspace')
    if (on !== 'what it is in' || across)
      return 'the folders an import brings are made by the publish (616)'
  if (
    /restore|undo/.test(first) &&
    then === 'undo' &&
    on === 'what is below it' &&
    tree === 'library'
  )
    return 'what is below it is in the bin with it, so nothing was done to it'
  if (makes && !across && RESTORES.has(then) && on !== 'what it is in')
    return 'what was just made is not in the bin'
  if (makes && then === 'undo' && on === 'what is below it' && two === 'published')
    return 'it was made by the change that made what it is in'
  return undefined
}

export function pairs(tree: Tree, where: Where): Pair[] {
  const names = Object.keys(OPERATIONS)
  return SUBJECTS[tree].flatMap((subject) =>
    names.flatMap((first) =>
      ON.flatMap((on) => names.map((then) => ({ tree, where, subject, first, then, on }))),
    ),
  )
}

/** One run: the site, what each place is like, and what broke. */
export interface Run {
  s: SequenceSite
  /** The workspace being worked in, once it is open. */
  workspace?: string
  faults: Fault[]
  /** What was done and what came of it, for a failure to show. */
  steps: string[]
  closed: ReadonlySet<string>
  /** Main as the workspace opened. */
  began: State
  /** Whether Main changed since, so that an order the workspace made is among other items. */
  mixed?: boolean
  /** What a refused publish asked about, with Main's as it was then. */
  answered?: Answered
}

const OTHERS = (s: SequenceSite, state: State) =>
  new Map(
    [...state].filter(
      ([key]) => key === s.keys.theirs || s.labels.get(key) === 'what the other workspace made',
    ),
  )

/**
 * Where one put in order in a workspace is once that is undone (1159): as many of Main's come before
 * it as in Main. What the workspace put just before or after it may be on either side.
 */
function placeAmong(next: State, main: State, after: State, was: Item): number {
  const mains = (item: Item) => main.get(item.key)?.parent === was.parent
  const before = (state: State) => {
    const all = children(state, was.parent)
    const here = all.findIndex(({ key }) => key === was.key)
    return { last: all[here - 1], mains: all.slice(0, Math.max(here, 0)).filter(mains).length }
  }
  const rest = children(next, was.parent).filter(({ key }) => key !== was.key)
  const ahead = new Set(
    children(main, was.parent)
      .slice(
        0,
        children(main, was.parent).findIndex(({ key }) => key === was.key),
      )
      .map(({ key }) => key),
  )
  const count = rest.filter((item) => mains(item) && ahead.has(item.key)).length
  const is = before(after)
  let index = 0
  for (let left = count; left > 0; index++) if (mains(rest[index] as Item)) left--
  const follows = rest.findIndex(({ key }) => key === is.last?.key) + 1
  if (is.mains === count && (follows > 0 || !is.last)) index = follows
  const [low, high] = [rest[index - 1]?.at, rest[index]?.at]
  if (low === undefined) return (high ?? 1) - 1
  return high === undefined ? low + 1 : (low + high) / 2
}

/**
 * What an item of a workspace is once its change is undone there: as Main has it, or gone. What the
 * workspace made under it goes where it goes.
 */
function undoneThere(
  s: SequenceSite,
  now: State,
  main: State,
  key: string,
  after: State,
  sorted: boolean,
): State {
  const next = new Map(now)
  const was = main.get(key)
  if (s.madeThere.has(key) && !was) {
    for (const each of [key, ...below(now, key)]) next.delete(each)
    return next
  }
  const under = () => {
    for (const each of below(after, key)) {
      // What was moved into it went with it, and is back in it.
      const moved = chain(after, each).some((i) => s.movedThere.has(i.key) && i.key !== key)
      if (!main.has(each) || (moved && !next.has(each))) next.set(each, after.get(each) as Item)
    }
    // Back in Main's bin, it leaves what was made in it at the top (1021), deleted with it or not (1054).
    if (after.get(key)?.binned)
      for (const each of [...below(now, key), ...(s.wentThere.get(key) ?? [])])
        if (!main.has(each) && after.get(each)?.parent === null)
          for (const one of [each, ...below(after, each)]) next.set(one, after.get(one) as Item)
    return next
  }
  if (!was) {
    const back = after.get(key)
    if (back) next.set(key, back)
    return under()
  }
  const is = now.get(key)
  // One going with what Main has it in goes with it still.
  const into = was.parent === null ? undefined : now.get(was.parent)
  const goesAlong = is
    ? is.binned && is.parent !== null && is.parent === was.parent
    : was.parent !== null && !into
  if (goesAlong) {
    const { name, title, rule } = was
    if (is) next.set(key, { ...is, name, title, rule, live: after.get(key)?.live ?? null })
    return under()
  }
  // Out of Main's bin with what it is in, where the workspace took that out.
  const binned = into ? into.binned : was.binned
  // What was binned in the workspace and moved out again is a draft, and so is what is below it.
  const above = into && s.outOfBinThere.has(into.key) && !into.live && main.get(into.key)?.live
  const at = sorted && !binned ? placeAmong(now, main, after, was) : was.at
  next.set(key, { ...was, at, binned, live: binned || above ? null : was.live })
  // What the workspace moved into it went to the bin with it, and comes back with it.
  if (is?.binned && !binned)
    for (const each of below(now, key)) {
      const own = now.get(each) as Item
      const moved = chain(now, each).some((i) => s.movedThere.has(i.key) && i.key !== key)
      if (moved && main.has(each) && !below(main, key).includes(each))
        next.set(each, { ...own, binned: false, live: after.get(each)?.live ?? null })
    }
  // Back in Main's bin, what the workspace moved into it stands where Main has it (1247).
  if (is && !is.binned && binned)
    for (const each of below(now, key)) {
      const moved = chain(now, each).some((i) => s.movedThere.has(i.key) && i.key !== key)
      const mains = main.get(each)
      if (moved && mains && !below(main, key).includes(each)) {
        const { parent, at, binned, live } = mains
        next.set(each, { ...(now.get(each) as Item), parent, at, binned, live })
      }
    }
  if (!is || is.binned !== binned || (was.live && !is.live))
    for (const each of below(main, key)) {
      const between = chain(main, each).slice(0, -chain(main, key).length)
      if (between.some((i) => s.removedThere.has(i.key))) {
        const still = after.get(each)
        if (still && !next.has(each)) next.set(each, still)
        continue
      }
      const own = now.get(each)
      // What was moved out of it stays where it went.
      if (own && s.movedThere.has(each) && !chain(now, each).some((i) => i.key === key)) continue
      const item = main.get(each) as Item
      // Taken down by itself before what it is in was deleted, it is down still (1246).
      const down = s.downThere.has(each) || (own && !own.live && !after.get(each)?.live)
      // What went with it is back as the workspace had written it.
      const back = own ? undefined : after.get(each)
      const text = own ?? back ?? item
      const written = text.name !== item.name || text.title !== item.title
      const asWritten = item.live && written && { name: text.name, title: text.title }
      const live = s.liveThere.has(each) ? (after.get(each)?.live ?? null) : asWritten || item.live
      next.set(each, {
        ...(own ?? { ...item, ...(back ? { name: back.name, title: back.title } : {}) }),
        // Put in order before what it is in was deleted, it is in that order again (1054).
        ...(own ? {} : { at: s.sortedThere.get(each) ?? item.at }),
        binned,
        live: binned || down ? null : live,
      })
    }
  return under()
}

export interface Step {
  operation: string
  key: string
  kind: ItemKind
  /** In the workspace, or in Main. */
  inWorkspace: boolean
  /** Why an undo there may be refused. */
  mayRefuse?: RegExp
  /** The change an undo puts back, with the site as it found and left it. */
  undoes?: {
    change: string | undefined
    before: State
    after: State
    /** Whether anything was done since. */
    followed?: boolean
  }
  /** An undo asked for earlier, whose change is published now; or `leave`, to ask and not publish. */
  undo?: Waiting | 'leave'
}

/** An undo that waits to be published: its change, and what was said as it was asked for. */
export interface Waiting {
  change: string
  answer: Response
}

/** What a step made, the place as it found and left it, and the change Main has of it. */
interface Did {
  made: string | undefined
  before: State
  after: State
  change: string | undefined
  /** The change an undo made, left to be published. */
  waiting?: Waiting
}

/** What came of publishing the change an undo made, once Main is seen to be as it was until then. */
async function undoGoesLive(run: Run, { change }: Waiting, main: State): Promise<Response> {
  run.faults.push(
    ...quiet(run.s.labels, 'Main, before the undo is published', main, await stateOf(run.s)),
  )
  const answer = await waitingPublished(run.s, change)
  // Refused, it is left out of what comes after, as whoever asked for it would discard it.
  if (!answer.ok) await (await run.s.send('DELETE', `${run.s.workspaces}/${change}`)).text()
  return answer
}

/** Does one operation and holds it to every rule there is before anything is published. */
export async function step(
  run: Run,
  { operation, key, kind, inWorkspace, undoes, mayRefuse, undo }: Step,
): Promise<Did> {
  const { s, faults } = run
  const { labels } = s
  const name = labels.get(key) ?? key
  const doing = op(operation)
  let workspace = inWorkspace ? run.workspace : undefined
  const main = await stateOf(s)
  const others = OTHERS(s, await stateOf(s, s.other))
  const now = workspace ? await stateOf(s, workspace) : main
  const recorded = await changesOf(s)
  const say = (says: string) =>
    run.steps.push(
      `${inWorkspace ? 'in the workspace' : 'published'}, ${operation} ${name}: ${says}`,
    )
  if (operation === 'undo' && !inWorkspace && !undoes?.change) {
    say('nothing was recorded to undo')
    if (undoes && differs(labels, undoes.before, undoes.after).length === 0)
      return { made: undefined, before: now, after: now, change: undefined }
    faults.push({ rule: 'undone', says: 'no change was recorded, so there is nothing to undo' })
    return { made: undefined, before: now, after: now, change: undefined }
  }
  const aim: Aim = {
    s,
    key,
    kind,
    now,
    ...(inWorkspace ? { workspace: workspace ?? 'to be opened', main } : {}),
    ...(undoes?.change ? { change: undoes.change } : {}),
  }
  const earlier = typeof undo === 'object' ? undo : undefined
  const first: Done = earlier
    ? { answer: earlier.answer }
    : !inWorkspace && inItsOwnWorkspace(operation, kind, now.get(key))
      ? await publishedAtOnce(s, (own) => doing.run({ ...aim, workspace: own }))
      : await doing.run(aim)
  const { made } = first
  let { answer } = first
  let publishes = false
  const copy = answer.clone()
  if (operation === 'undo' && !inWorkspace) {
    const change = earlier?.change ?? (await waitingUndo(answer))
    if (change) {
      const waiting = { change, answer: copy.clone() }
      if (!earlier) say('done, and waits')
      if (undo === 'leave') {
        faults.push(...quiet(labels, 'Main, before the undo is published', now, await stateOf(s)))
        return { made: undefined, before: now, after: now, change: undefined, waiting }
      }
      answer = await undoGoesLive(run, waiting, now)
      publishes = true
    }
  }
  if (inWorkspace && operation === 'import' && answer.ok) {
    run.workspace = ((await copy.clone().json()) as { workspace: string }).workspace
    workspace = run.workspace
  }
  const place = () => stateOf(s, workspace)
  const whole = await wholeOrRefused(answer, labels, now, place)
  faults.push(...whole.faults)
  const after = await place()
  if (inWorkspace) {
    if (made)
      for (const each of [made, ...below(after, made)]) if (!main.has(each)) s.madeThere.add(each)
    faults.push(...quiet(labels, 'Main', main, await stateOf(s)))
  }
  faults.push(...quiet(labels, 'another workspace', others, OTHERS(s, await stateOf(s, s.other))))
  await closeChanges(s)
  say(`${publishes ? 'published: ' : ''}${whole.done ? 'done' : `refused: ${whole.reason}`}`)

  // What is in the bin already is not binned by itself (1163).
  const removes = operation === 'delete' || (operation === 'bin' && !now.get(key)?.binned)
  if (workspace && whole.done && removes) s.removedThere.add(key)
  if (workspace && whole.done && operation === 'delete')
    s.wentThere.set(
      key,
      below(now, key).filter((each) => s.madeThere.has(each)),
    )
  if (workspace && whole.done && operation === 'sort')
    for (const each of children(after, after.get(key)?.parent ?? null))
      s.sortedThere.set(each.key, each.at)
  if (workspace && whole.done && operation === 'move') {
    s.movedThere.add(key)
    if (now.get(key)?.binned) s.outOfBinThere.add(key)
  }
  if (workspace && whole.done && operation === 'publish') {
    s.liveThere.add(key)
    s.downThere.delete(key)
  }
  if (workspace && whole.done && operation === 'unpublish' && now.get(key)?.live)
    s.downThere.add(key)
  // One moved or binned there goes back among those put in order there too (1163).
  const sorted =
    s.sortedThere.has(key) ||
    ((s.movedThere.has(key) || s.removedThere.has(key)) &&
      children(main, main.get(key)?.parent ?? null).some((each) => s.sortedThere.has(each.key)))
  if (workspace && whole.done && operation === 'undo') {
    const { movedThere, liveThere, downThere, outOfBinThere, sortedThere } = s
    for (const own of [movedThere, liveThere, downThere, outOfBinThere, sortedThere])
      own.delete(key)
    for (const each of children(after, after.get(key)?.parent ?? null))
      if (s.sortedThere.has(each.key)) s.sortedThere.set(each.key, each.at)
  }
  const finish = async () => {
    if (workspace && whole.done && /^(undo|move)$/.test(operation)) s.removedThere.delete(key)
    if (!inWorkspace) noteBinned(s, now, after)
    const change = (await changesOf(s)).find((each) => !recorded.includes(each))
    const wrote = !inWorkspace && whole.done && differs(labels, now, after).length > 0
    if (wrote && !change && !unrecorded(operation, kind, now.get(key)))
      faults.push({ rule: 'recorded', says: `${operation} is in no change` })
    return { made, before: now, after, change }
  }
  if (operation === 'undo') {
    const should = undoes
      ? putBack(undoes.before, undoes.after, now, s.goneAs)
      : undoneThere(s, now, main, key, after, sorted)
    if (whole.done) {
      const said = undoes
        ? ((await copy.json()) as UndoSaid)
        : { notBack: [], left: [], drafts: [] }
      const [back, is] = undoes ? [should, after] : toCome(should, after, main, s.movedThere)
      // What was changed since it was asked for is asked about at its publish, and the undo chosen.
      if (!(earlier && undoes && movedOn(undoes, now)))
        faults.push(...asUndone(labels, back, is, said))
    } else if (
      undoes
        ? !(
            movedOn(undoes, now) ||
            AN_IMPORT.test(whole.reason) ||
            (NOTHING_LEFT.test(whole.reason) && differs(labels, should, now).length === 0) ||
            (undoes.followed && LATER.test(whole.reason))
          )
        : differs(labels, should, now).length > 0 && !mayRefuse?.test(whole.reason)
    )
      faults.push({ rule: 'refused', says: `undoing it was refused: ${whole.reason}` })
  } else {
    const expected = doing.meant(aim, after, made)
    const either = mayBe(expected)
    const meant = either ? expected.may : expected
    // A workspace still shows what it has moved to the bin, until it is published (docs/workspaces.md).
    const stillThere = inWorkspace && isRefused(meant) && /\bin the bin$/.test(meant.refused)
    if (whole.done && isRefused(meant) && stillThere) return finish()
    if (whole.done && isRefused(meant))
      faults.push(
        ...breaks('meant', [
          `done, though ${meant.refused}: ${differs(labels, now, after).join('; ') || 'nothing changed'}`,
        ]),
      )
    else if (whole.done)
      faults.push(
        ...asMeant(
          labels,
          ...toCome(
            meant as State,
            after,
            inWorkspace ? main : after,
            inWorkspace ? s.movedThere : undefined,
          ),
        ),
      )
    else if (
      !either &&
      !isRefused(meant) &&
      whole.faults.length === 0 &&
      !(RESTORES.has(operation) && RESTORED_ALREADY.test(whole.reason)) &&
      !(operation === 'bin' && DELETED_ALREADY.test(whole.reason))
    )
      faults.push({ rule: 'refused', says: `${operation} was refused: ${whole.reason}` })
  }
  return finish()
}

/** Main has it so already: nothing would be in the change an undo makes. */
const NOTHING_LEFT = /^Nothing it changed is left to revert/
const AN_IMPORT = /crombolo site revert/
/** An open workspace has taken it out of Main's bin, and keeps it (story 1151). */
const RESTORED_ALREADY = /^".*" is restored by .* already/
/** A change that waits deletes the Library folder, so another may not (story 1273). */
const DELETED_ALREADY = /^".*" is deleted by .* already/
/** An undo may wait for a later change of the same things. */
const LATER =
  /^Something changed later touches the same things|^A page it changed was edited since|touched the same content afterwards|(saved|moved) since the import/

/** Both states with what a workspace is to move last where it goes: it is put there at the publish. */
function toCome(
  meant: State,
  after: State,
  main: State,
  own: ReadonlySet<string> = new Set(),
): [State, State] {
  const moved = [...after.values()]
    .filter(
      ({ key, parent }) => main.has(key) && (own.has(key) || main.get(key)?.parent !== parent),
    )
    .map(({ key }) => key)
  const late = (state: State) =>
    new Map(
      [...state].map(([key, item]) => {
        const n = moved.indexOf(key)
        return [key, n < 0 ? item : { ...item, at: 1e9 + n }]
      }),
    )
  return [late(meant), late(after)]
}

/**
 * Whether something a change touched is not as it left it, or where it goes back to is gone or in
 * the bin, so that its undo may be refused.
 */
function movedOn({ before, after }: { before: State; after: State }, now: State): boolean {
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const [was, left, is] = [before, after, now].map((state) => JSON.stringify(state.get(key)))
    if (was === left) continue
    if (left !== is) return true
    // What was put under what it made, or took out of the bin, would go with it, from elsewhere too.
    const goes = !before.has(key) || (before.get(key)?.binned && after.get(key)?.binned === false)
    const along = below(after, key)
    if (goes && below(now, key).some((each) => !along.includes(each))) return true
    const into = before.get(key)?.parent
    if (into && after.has(into) && !after.get(into)?.binned && now.get(into)?.binned !== false)
      return true
  }
  // One that left everything as it was touched something no state shows, which may be changed since.
  const none: Labels = new Map()
  return differs(none, before, after).length === 0 && differs(none, after, now).length > 0
}

/** What visitors get, held to what Main has live and to what only members could open. */
export async function visited(run: Run, main: State): Promise<void> {
  if (run.s.tree !== 'pages') return
  const served = await servedBy(run.s, new Set([...run.s.labels.keys(), ...main.keys()]))
  run.faults.push(
    ...asServed(run.s.labels, main, served),
    ...opened(run.closed, served, run.s.labels),
  )
}

interface Preview {
  findings: Array<{ id: string }>
  conflicts: Array<{ key: string; field: string }>
  toAccept: Array<{ accept: string }>
}

/** A change of Main's, with Main as it found and left it. */
export type Changed = NonNullable<Step['undoes']>

/**
 * Publishes the workspace, going ahead with all it asks about; undefined where it was refused,
 * which it may not be where nothing else changed Main.
 */
export async function goLive(
  run: Run,
  alone: boolean,
  until?: Untils,
): Promise<Changed | undefined> {
  const { s, faults, workspace } = run
  const at = `${s.workspaces}/${workspace}`
  const main = await stateOf(s)
  const here = new Map(await stateOf(s, workspace))
  const others = OTHERS(s, await stateOf(s, s.other))
  const recorded = await changesOf(s)
  const view = async () => (await (await s.send('GET', `${at}/publish`)).json()) as Preview
  let plan = await view()
  const asked = [...plan.findings.map((f) => f.id), ...plan.conflicts.map((c) => c.field)]
  // Answered at a publish that was refused, it isn't asked again while Main has what was chosen over.
  const { still, all } = answersNow(run.answered ?? new Map(), plan.conflicts, main)
  run.answered = all
  for (const { key, field } of plan.conflicts)
    await reasonOf(
      await s.send('POST', `${at}/conflicts`, { page: key, answers: { [field]: 'mine' } }),
    )
  if (plan.conflicts.length > 0) plan = await view()
  const accept = [
    ...ACCEPT,
    ...plan.findings.map((f) => f.id),
    ...plan.toAccept.map((a) => a.accept),
  ]
  const down = await withUntil(s, workspace as string, until)
  const answer = await s.send('POST', `${at}/publish`, { accept, ...down.body })
  const whole = await wholeOrRefused(answer, s.labels, main, () => stateOf(s))
  faults.push(...whole.faults)
  run.steps.push(
    `publish: ${whole.done ? 'done' : `refused: ${whole.reason}`}${asked.length > 0 ? ` (asked: ${asked.join(', ')})` : ''}`,
  )
  await closeChanges(s)
  faults.push(...quiet(s.labels, 'another workspace', others, OTHERS(s, await stateOf(s, s.other))))
  if (!whole.done) {
    // What has lost its place waits for somebody to say where it goes (1021).
    const lost = /Its parent [^:]*: move "/.test(whole.reason)
    if (alone && !lost && whole.faults.length === 0)
      faults.push({ rule: 'refused', says: `publishing was refused: ${whole.reason}` })
    return undefined
  }
  down.done()
  const after = await stateOf(s)
  // The publish makes the folders an import brought, and puts what was in them there (616).
  // One that went, or is in the bin, holds them no more: they are at the top (1021).
  const into = s.staged && main.get(s.staged)?.binned === false ? s.staged : null
  for (const { key, name, parent } of s.staged ? s.brings('folder') : []) {
    const made = after.get(key)
    const mains = main.get(key)
    if (parent) here.set(key, { ...(here.get(key) as Item), parent })
    // A folder Main has by now is Main's, and stays as it is.
    else if (mains) here.set(key, mains)
    else if (made) here.set(key, { ...made, name, parent: into, binned: false })
  }
  faults.push(
    ...asPublished(
      s.labels,
      { began: run.began, here, main },
      after,
      asked.length > 0,
      still,
    ).filter(({ says }) => !run.mixed || !/^in .* the order is /.test(says)),
  )
  await visited(run, after)
  noteBinned(s, main, after)
  const change = (await changesOf(s)).find((each) => !recorded.includes(each))
  return { change, before: main, after }
}

/**
 * Publishes the workspace, then undoes that where nothing else was done; with a second site, that
 * takes the change first.
 */
export async function publish(run: Run, alone: boolean, second?: SequenceSite): Promise<void> {
  const { s, faults } = run
  const published = await goLive(run, alone)
  if (!alone || !published) return
  if (second) faults.push(...(await carried(s, second, published, run.steps)))
  const { change, before: main, after } = published
  if (differs(s.labels, main, after).length === 0) return
  const undone = await reverted(s, change as string)
  const copy = undone.clone()
  const waits = await waitingUndo(undone)
  if (waits) run.steps.push('undo the publish: done, and waits')
  const back = await wholeOrRefused(
    waits ? await undoGoesLive(run, { change: waits, answer: undone }, after) : undone,
    s.labels,
    after,
    () => stateOf(s),
  )
  run.steps.push(
    `${waits ? 'publish the undo' : 'undo the publish'}: ${back.done ? 'done' : `refused: ${back.reason}`}`,
  )
  faults.push(...back.faults)
  if (!back.done) {
    const none =
      NOTHING_LEFT.test(back.reason) &&
      differs(s.labels, putBack(main, after, after), after).length === 0
    if (back.faults.length === 0 && !none)
      faults.push({ rule: 'refused', says: `undoing the publish was refused: ${back.reason}` })
    return
  }
  const said = (await copy.json()) as UndoSaid
  const now = await stateOf(s)
  faults.push(...asUndone(s.labels, putBack(main, after, after), now, said))
  await visited(run, now)
}

/** Whether what a pair publishes is taken on a second site: what one workspace did to one item. */
export const isCarried = ({ where, on }: Pick<Pair, 'where' | 'on'>) =>
  where === 'in one workspace' && on === 'it'

export async function tried(pair: Pair): Promise<{ faults: Fault[]; steps: string[] }> {
  const s = await sequenceSite(pair.tree)
  const other = isCarried(pair) ? await sequenceSite(pair.tree) : undefined
  const sites = other ? [s, other] : [s]
  const { tree, first, then, on, subject } = pair
  const [one, two] = placesOf(pair.where)
  const across = one !== two
  const kind = kindOf(tree, subject)
  const focus = subject === 'leaf' ? s.keys.deep : s.keys.item
  const home = subject === 'leaf' ? s.keys.below : s.keys.above
  const under = s.keys.below
  const start = await stateOf(s)
  const run: Run = { s, faults: [], steps: [], closed: closedText(start), began: start }
  try {
    const makes = op(first).makes === true
    const ofFirst = !across && on === 'it'
    /** What the second will be done to, as far as it is there yet. */
    const second: string | undefined = across
      ? focus
      : on === 'it'
        ? makes
          ? undefined
          : focus
        : on === 'what is below it'
          ? makes
            ? undefined
            : under
          : first === 'make' || first === 'import'
            ? focus
            : first === 'copy' || first === 'move'
              ? goesTo(s, start, focus)
              : home
    const kindAt = (key: string) => start.get(key)?.kind as ItemKind
    const earlier = new Map<string, Step['undoes']>()

    const edited = async (its: ItemKind, key: string, workspace?: string) => {
      const answer = await written(s, its, key, s.fresh('Earlier'), workspace)
      if (!answer.ok) throw new Error(`${key} was not changed: ${await reasonOf(answer)}`)
    }

    /** What an operation needs before the pair begins, made in Main. */
    const prepare = async (operation: string, key: string, place: Place, isFirst: boolean) => {
      const its = kindAt(key)
      if (operation === 'publish' && PUBLISHED.has(its)) {
        for (const each of sites)
          await each.ok('PUT', `/${its}/${key}/unpublish`, { cultures: null })
      }
      if (RESTORES.has(operation) && (isFirst || !(first === 'bin' && key === focus))) {
        const before = await stateOf(s)
        // It is there already, by itself or with what it is in.
        if (before.get(key)?.binned) return
        const path = its === 'folder' ? 'element/folder' : its
        await s.ok('PUT', `/${path}/${key}/move-to-recycle-bin`)
        noteBinned(s, before, await stateOf(s))
      }
      if (operation === 'undo' && place === 'published' && (isFirst || !ofFirst)) {
        const before = await stateOf(s)
        const had = await changesOf(s)
        if (tree === 'library') {
          const path = its === 'folder' ? 'element/folder' : its
          await s.ok('PUT', `/${path}/${key}/move-to-recycle-bin`)
          noteBinned(s, before, await stateOf(s))
        } else await edited(its, key)
        const change = (await changesOf(s)).find((each) => !had.includes(each))
        earlier.set(key, { change, before, after: await stateOf(s) })
      }
      for (const each of sites) await closeChanges(each)
    }
    const needs: Array<Parameters<typeof prepare>> = [[first, focus, one, true]]
    if (second && !(second === focus && then === first && then !== 'undo'))
      needs.push([then, second, two, false])
    // What puts something in the bin is done last: nothing changes it there (story 1150).
    const bins = ([operation, , place]: Parameters<typeof prepare>) =>
      RESTORES.has(operation) ||
      (operation === 'undo' && place === 'published' && tree === 'library')
    const binned = needs.filter(bins)
    for (const need of needs.filter((each) => !bins(each))) await prepare(...need)

    const edits: string[] = []
    if (first === 'undo' && one === 'a workspace') edits.push(focus)
    if (then === 'undo' && two === 'a workspace' && second && (second !== focus || across))
      if (kindAt(second) !== 'folder') edits.push(second)
    if (edits.length === 0) for (const need of binned) await prepare(...need)
    if (one === 'a workspace' || two === 'a workspace') {
      run.began = await stateOf(s)
      if (first !== 'import' || one === 'published') run.workspace = await s.opened('Here')
    }
    if (edits.length > 0) {
      if (run.workspace) for (const each of edits) await edited(kindAt(each), each, run.workspace)
      for (const need of binned) await prepare(...need)
      if (binned.length > 0) run.began = await stateOf(s)
    }

    const did = await step(run, {
      operation: first,
      key: focus,
      kind,
      inWorkspace: one === 'a workspace',
      ...(first === 'undo' && one === 'published' ? { undoes: earlier.get(focus) } : {}),
    })
    // What the workspace does next, it does to Main as it is now.
    if (one === 'published' && two === 'a workspace') run.began = await stateOf(s)
    let key: string | undefined = focus
    if (!across) {
      const { made, after } = did
      if (on === 'it') key = made ?? focus
      else if (on === 'what is below it') key = made ? children(after, made)[0]?.key : under
      else key = second
    }
    if (key) {
      const state = await stateOf(s, two === 'a workspace' ? run.workspace : undefined)
      const its = state.get(key)?.kind ?? start.get(key)?.kind ?? kind
      await step(run, {
        operation: then,
        key,
        kind: its,
        inWorkspace: two === 'a workspace',
        ...(then === 'undo' && two === 'published'
          ? {
              undoes: ofFirst
                ? { change: did.change, before: did.before, after: did.after }
                : earlier.get(key),
            }
          : {}),
      })
    } else run.steps.push(`${then}: there is nothing ${on} to do it to`)
    if (run.workspace) await publish(run, !across, other)
    else await visited(run, await stateOf(s))
  } finally {
    for (const each of sites)
      await expectUndamaged(each.h).catch((error: Error) => {
        const [, ...says] = error.message.split('\n')
        run.faults.push(...breaks('damage', says.length > 0 ? says : [error.message]))
      })
    run.faults.push(...breaks('server error', await settleAnswers()))
    for (const each of sites) await each.close().catch(() => {})
  }
  return { steps: run.steps, faults: plain(run, s) }
}

/** The faults without keys, each once. */
export function plain(run: Pick<Run, 'faults'>, s: SequenceSite): Fault[] {
  const seen = new Set<string>()
  return run.faults.flatMap(({ rule, says }) => {
    let text = says
    for (const [key, label] of s.labels) text = text.replaceAll(key, `<${label}>`)
    text = text.trim()
    const id = `${rule}: ${text}`
    if (seen.has(id)) return []
    seen.add(id)
    return [{ rule, says: text }]
  })
}

/**
 * Holds what broke to the lists: a pair that waits for a story must fail as that story says, and
 * one that no longer does fails here, so that the fix takes it off.
 */
export function settled(id: string, faults: readonly Fault[]): string[] {
  const said = faults
    .map(({ rule, says }) => `${rule}: ${says}`)
    .filter((says) => !EXCEPTED.some((e) => e.fault.test(says) && (!e.pairs || e.pairs.test(id))))
  const waits = WAITING.filter((w) => w.pairs.includes(id))
  return [
    ...said.filter((says) => !waits.some((w) => w.fault.test(says) || w.follows?.test(says))),
    ...waits.flatMap((w) =>
      said.some((says) => w.fault.test(says))
        ? []
        : [`it no longer fails as story ${w.story} says: take it off the list`],
    ),
  ]
}

/** The sequences kept by name, in `operation-sequences.test.ts`. */
export const SEQUENCES = [
  ...['933', '934', '935', '937'].map((story) => `sequence ${story}`),
  ...KEPT.flatMap(({ name, trees }) => trees.map((tree) => `sequence ${name} (${tree})`)),
]

const SAY = Bun.env.CROMBOLO_PAIRS === 'say'
const ONLY = Bun.env.CROMBOLO_PAIRS_ONLY ? new RegExp(Bun.env.CROMBOLO_PAIRS_ONLY) : undefined

/** A file's pairs, a test each. */
export function tryPairs(tree: Tree, where: Where): void {
  describe(`${tree} ${where} (${dialectUnderTest}, story 938)`, () => {
    for (const pair of pairs(tree, where)) {
      const id = idOf(pair)
      if (whyNot(pair) || (ONLY && !ONLY.test(id))) continue
      test(nameOf(pair), async () => {
        const { faults, steps } = await tried(pair)
        if (SAY) console.log(`PAIR ${JSON.stringify({ id, steps, faults })}`)
        const left = settled(id, faults)
        expect(left.length === 0 ? '' : [...steps, ...left].join('\n')).toBe('')
      })
    }
  })
}
