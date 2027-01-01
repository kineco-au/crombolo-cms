/**
 * A new workspace is filled in several transactions, so one whose server stops part of the way is
 * noted in the journal from the moment it is opened, and taken away by the next server that looks
 * (story 1257). docs/architecture.md, "Work that writes the database and files".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  type Db,
  Locks,
  UnfinishedWorkRepository,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
  workHappened,
  writingIn,
} from '@crombolo/data'
import { atWork, type WorkHands, type WorkKind } from './journal.ts'
import { workMark } from './work-mark.ts'

interface PartFilled {
  workspace: string
  name: string
  by: string
}

export const FILLING: WorkKind<PartFilled> = {
  kind: 'filling-workspace',
  // Before the content tree's, which discarding it takes.
  lock: Locks.MediaTree,
  steps: () => [],
  words: ({ name }) =>
    `The workspace "${name}" holds only a part of what was going into it, and is taken away.`,
}

const takenAway = async (db: Db, { workspace, by }: PartFilled) => {
  const workspaces = new WorkspaceRepository(db)
  const found = await workspaces.byKey(workspace)
  if (found?.state !== 'open') return
  await new WorkspaceFileRepository(db).discard(found.id)
  await workspaces.discard(found.id, by, { quiet: true })
}

export const fillingHands = (db: Db): WorkHands<PartFilled> => ({
  steps: {},
  takeBack: (payload) => takenAway(db, payload),
})

/** How often a server says it is still at it, for those on other machines. */
const AT_IT_MS = 30_000

interface Filling {
  by: string
  /** `quiet`: opened only to see what filling it does, and discarded by whoever asked. */
  opened: Array<{ note: number; what: PartFilled; quiet: boolean }>
  over: boolean
}

const filling = new AsyncLocalStorage<Filling>()

/** Opens a workspace that the work around it fills, noting it on the same transaction. */
export async function openToFill(
  db: Db,
  open: (on: WorkspaceRepository) => Promise<Workspace>,
  { quiet = false }: { quiet?: boolean } = {},
): Promise<Workspace> {
  const now = filling.getStore()
  // Inside a transaction of the caller's it is there whole or not at all.
  if (!now || now.over || writingIn(db)) return open(new WorkspaceRepository(db))
  const { opened, ...one } = await db.transaction(async (tx) => {
    const opened = await open(new WorkspaceRepository(tx))
    const what = { workspace: opened.key, name: opened.name, by: now.by }
    const note = await new UnfinishedWorkRepository(tx).note({
      kind: FILLING.kind,
      payload: what,
      made: false,
      mark: workMark(),
    })
    return { opened, note, what }
  })
  now.opened.push({ ...one, quiet })
  return opened
}

/**
 * Runs work that opens workspaces and fills them: all of each is there once it answers, and none
 * of it where it fails or its server stops. With `leaves`, one filled whole within it stays where
 * the rest fails.
 */
export async function fillingWorkspaces<T>(
  db: Db,
  by: string,
  work: () => Promise<T>,
  { leaves = false }: { leaves?: boolean } = {},
): Promise<T> {
  if (writingIn(db)) return work()
  const outer = filling.getStore()
  const own: Filling = { by, opened: [], over: false }
  const works = new UnfinishedWorkRepository(db)
  const saying = setInterval(() => {
    for (const { note } of own.opened) void atWork(db, note).catch(() => {})
  }, AT_IT_MS)
  try {
    const done = await filling.run(own, work)
    if (outer && !outer.over) outer.opened.push(...own.opened)
    else if (own.opened.length > 0) await filled(db, own.opened)
    return done
  } catch (error) {
    for (const { note, what } of own.opened) {
      if (!leaves) await takenAway(db, what)
      await works.forget(note)
    }
    throw error
  } finally {
    own.over = true
    clearInterval(saying)
  }
}

/** The last write of the work: they are whole, unless one was taken away meanwhile. */
const filled = (db: Db, opened: Filling['opened']) =>
  db.transaction(async (tx) => {
    let last: string | undefined
    for (const { note, what, quiet } of opened) {
      const own = await new UnfinishedWorkRepository(tx).forget(note)
      const state = (await new WorkspaceRepository(tx).byKey(what.workspace))?.state
      if (!own && state !== 'open' && state !== 'merged')
        throw new Error(
          `This server was silent for so long that "${what.name}" was taken away. Try again.`,
        )
      if (state === 'open' && !quiet) last = what.workspace
    }
    if (last) await workHappened(tx, { workspace: last })
  })
