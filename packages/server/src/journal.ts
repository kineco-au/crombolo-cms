/**
 * Work that writes the database and files, noted in the database until its last step is done, and
 * finished by the next server where one stops (story 1097). docs/architecture.md, "Work that writes
 * the database and files", says how a kind of work is put on it.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  assertLocksStand,
  classifyContention,
  type Db,
  type LockId,
  type UnfinishedWork,
  UnfinishedWorkRepository,
  writingIn,
} from '@crombolo/data'
import { writeFileAtomic } from './atomic-write.ts'
import { nextForWork } from './journal-decisions.ts'
import { logger } from './logging.ts'
import { AT_WORK_ELSEWHERE_MS, stillAtWork, type WorkMark, workMark } from './work-mark.ts'

const log = logger('unfinished')

export interface WorkKind<Payload = unknown> {
  kind: string
  /** Held by whoever does or finishes it. */
  lock: LockId
  /** The steps of a piece of it, in order, each of which bears being done twice. */
  steps(payload: Payload): readonly string[]
  /** Whether only the server with the folder it was begun in can finish it. */
  needsPlace?: boolean
  /** What isn't finished, as `crombolo health` says it. */
  words(payload: Payload): string
}

/** What a server can do of a kind of work: a step it has none for waits for one that has. */
export interface WorkHands<Payload = unknown> {
  steps: Partial<Record<string, (payload: Payload, how: { recovered: boolean }) => Promise<void>>>
  /** Puts what it wrote back, where the database never had its part. */
  takeBack?(payload: Payload): Promise<void>
}

/** `waiting`: a step is another's to do, or somebody is at it. */
export type WorkEnd = 'done' | 'taken-back' | 'waiting' | 'failed' | 'gone'

/** Notes work in the transaction that does its part of the database, so that it is there exactly when that is. */
export function noteWork<Payload>(
  tx: Db,
  { kind }: WorkKind<Payload>,
  payload: Payload,
  { place }: { place?: string | undefined } = {},
): Promise<number> {
  if (!writingIn(tx)) throw new Error(`"${kind}" is noted in the transaction of its work.`)
  return new UnfinishedWorkRepository(tx).note({
    kind,
    payload,
    made: true,
    ...(place ? { place } : {}),
  })
}

/**
 * Notes work that has to write its files before the database, or that no lock is held for: before
 * the first file is touched, and committed by itself. `madeWork` says in the transaction that the
 * database has it; until then whoever finds it takes it back.
 */
export function noteWorkFirst<Payload>(
  db: Db,
  { kind, needsPlace }: WorkKind<Payload>,
  payload: Payload,
  options: { place?: string } = {},
): Promise<number> {
  if (writingIn(db)) throw new Error(`"${kind}" is noted before its transaction begins.`)
  if (needsPlace && !options.place) throw new Error(`"${kind}" is noted with the folder it needs.`)
  return new UnfinishedWorkRepository(db).note({
    kind,
    payload,
    made: false,
    mark: workMark(),
    ...(needsPlace ? { place: options.place } : {}),
  })
}

/** The database has its part of work noted first. */
export function madeWork(tx: Db, id: number): Promise<void> {
  if (!writingIn(tx)) throw new Error('Work is made in the transaction that makes it.')
  return new UnfinishedWorkRepository(tx).amend(id, { made: true })
}

/** Whoever marked it is still at it. */
export const atWork = (db: Db, id: number): Promise<void> =>
  new UnfinishedWorkRepository(db).amend(id, { mark: workMark() })

/** Nobody is at it any more: it is finished, or taken back, by whoever finds it next. */
export const leftWork = (db: Db, id: number): Promise<void> =>
  new UnfinishedWorkRepository(db).amend(id, { mark: null })

/**
 * Finishes one piece of work, or takes it back, under its kind's lock and as it is noted then, so
 * that two that try do it once. What fails is said in its row, and is left to be tried again.
 */
export async function finishWork<Payload>(
  db: Db,
  kind: WorkKind<Payload>,
  hands: WorkHands<Payload>,
  id: number,
  how: { place?: string | undefined; recovered?: boolean } = {},
): Promise<WorkEnd> {
  const works = new UnfinishedWorkRepository(db)
  return db.locks.withLock(kind.lock, async () => {
    const work = await works.byId(id)
    if (!work) return 'gone'
    const payload = work.payload as Payload
    const next = nextForWork(work, {
      place: how.place,
      atIt:
        work.mark === undefined
          ? undefined
          : stillAtWork(work.mark as WorkMark, AT_WORK_ELSEWHERE_MS),
    })
    if (next === 'elsewhere' || next === 'busy') return 'waiting'
    const done = [...work.stepsDone]
    try {
      if (next === 'take-back') {
        if (!hands.takeBack) return 'waiting'
        await assertLocksStand()
        await hands.takeBack(payload)
        await works.forget(id)
        log.warning('A server stopped in the middle of its work, which is taken back: {what}', {
          what: kind.words(payload),
        })
        return 'taken-back'
      }
      let waiting = false
      for (const step of kind.steps(payload)) {
        if (done.includes(step)) continue
        const work = hands.steps[step]
        if (!work) {
          waiting = true
          continue
        }
        await assertLocksStand()
        await work(payload, { recovered: how.recovered === true })
        done.push(step)
        if (how.recovered) await works.amend(id, { stepsDone: done, problem: null })
      }
      if (waiting) {
        await works.amend(id, { stepsDone: done, problem: null })
        return 'waiting'
      }
      await works.forget(id)
      if (how.recovered)
        log.warning('What a server left unfinished is done: {what}', { what: kind.words(payload) })
      return 'done'
    } catch (error) {
      const problem = error instanceof Error ? error.message : String(error)
      if (problem !== work.problem)
        log.error('{what} It is tried again every minute: {error}', {
          what: kind.words(payload),
          error: problem,
        })
      // Its lock was lost, or its time was up: the row is whoever has the lock's to write.
      if (classifyContention(error) !== 'heldTooLong')
        await works.amend(id, { stepsDone: done, problem })
      return 'failed'
    }
  })
}

/** What a server does of each kind, and the runner that does it as it starts and each minute. */
export interface Journal {
  /** Adds what this server can do of a kind to what it could already. */
  register<Payload>(kind: WorkKind<Payload>, hands: WorkHands<Payload>): void
  /** Finishes, or takes back, each piece of work that nobody is at; answers how many it did. */
  finishAll(): Promise<number>
}

export function createJournal(db: Db, options: { place?: string | undefined } = {}): Journal {
  const known = new Map<string, { kind: WorkKind; hands: WorkHands }>()
  return {
    register(kind, hands) {
      const had = known.get(kind.kind)?.hands
      known.set(kind.kind, {
        kind: kind as WorkKind,
        hands: {
          ...had,
          ...(hands as WorkHands),
          steps: { ...had?.steps, ...(hands as WorkHands).steps },
        },
      })
    },
    async finishAll() {
      if (db.readOnly) return 0
      let finished = 0
      for (const { id, kind: name } of await new UnfinishedWorkRepository(db).all()) {
        const found = known.get(name)
        if (!found) continue
        const end = await finishWork(db, found.kind, found.hands, id, {
          ...options,
          recovered: true,
        })
        if (end === 'done' || end === 'taken-back') finished++
      }
      return finished
    },
  }
}

/** What the journal holds, as `crombolo health` says it. */
export async function unfinishedSaid(
  db: Db,
  kinds: readonly WorkKind[],
  place?: string,
): Promise<string[]> {
  return (await new UnfinishedWorkRepository(db).all()).map((work) => workSaid(work, kinds, place))
}

/** One piece of work in words: what it is, why it waits, and who finishes it. Pure. */
export function workSaid(
  work: UnfinishedWork,
  kinds: readonly WorkKind[],
  place: string | undefined,
): string {
  const kind = kinds.find((one) => one.kind === work.kind)
  if (!kind)
    return `Work called "${work.kind}" isn’t finished, and this version of Crombolo doesn’t know it. Start a server of the version that began it.`
  const what = kind.words(work.payload)
  const why = work.problem ? ` The last try failed: ${work.problem}` : ''
  if (work.place !== undefined && work.place !== place) {
    const { host } = (work.mark ?? {}) as Partial<WorkMark>
    return `${what} Only the server that began it has the files it needs${host ? `, on ${host}` : ''}. Start that server, and it will finish it.${why}`
  }
  return `${what} The site will finish it within a minute, or when it next starts.${why}`
}

const placeFile = (siteDir: string) => join(siteDir, '.crombolo', 'place')

/** The id of the folder a site runs in, which servers that share the folder share. */
export function placeOf(siteDir: string): string | undefined {
  const file = placeFile(siteDir)
  return (existsSync(file) && readFileSync(file, 'utf8').trim()) || undefined
}

/** Gives the folder its id, as a server first starts in it. */
export function ensurePlace(siteDir: string): string | undefined {
  try {
    if (!placeOf(siteDir)) writeFileAtomic(placeFile(siteDir), `${crypto.randomUUID()}\n`)
  } catch (error) {
    log.warning('The folder {siteDir} could not be given an id: {error}', {
      siteDir,
      error: String(error),
    })
  }
  return placeOf(siteDir)
}
