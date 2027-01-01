/**
 * Story 1170: a change the other site has undone isn't brought from it. Between two running
 * sites, by what `workspace open --from` and `workspace pull --from` ask of each.
 */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ChangeRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { revertRun } from '@crombolo/transfer'
import {
  bringChanges,
  changesLacked,
  type Lacked,
  LISTED,
  sayLacked,
} from '../packages/cli/src/support/bring-changes.ts'
import { jsonOf, type WorkSite } from '../packages/cli/src/support/work-site.ts'
import { beside, dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, ORIGIN, V1 } from './support/harness.ts'
import { CONFIG } from './support/operation-site.ts'
import { undone } from './support/undone.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(90_000)

const open: OperationsSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
afterAll(dropBesides, 120_000)

const HOME = crypto.randomUUID()

/** A site with the same home page, as the command line reaches it. */
async function site(name: string) {
  const s = await operationsSite({ config: { ...CONFIG, siteName: name } })
  open.push(s)
  await giveAdminsInstallCode(s.h)
  await s.ok('POST', '/document', { ...s.body('document', 'Home'), id: HOME })
  const call: WorkSite['call'] = (method, path, body, headers = {}) => {
    const raw = body instanceof Uint8Array
    return s.h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: {
          cookie: s.h.cookie(),
          ...(raw ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined
          ? {}
          : { body: raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }),
      }),
    )
  }
  const as: WorkSite = {
    kind: 'hosted',
    site: name,
    environment: 'production',
    link: { name, address: `https://${name}`, environment: 'production' },
    where: () => `${name} › production (main)`,
    call,
    json: async (method, path, body) => jsonOf(await call(method, path, body)),
    offers: () => true,
    close: async () => {},
  }
  /** A page made in a workspace of this name and published: its change. */
  const published = async (called: string) => {
    const workspace = await s.opened(called)
    const page = await s.make('document', called, null, workspace)
    await s.publishing(workspace)
    return { ...(await newest()), page }
  }
  const newest = async () => {
    const { items } = await as.json<{ items: Array<{ id: string; key: string }> }>('GET', 'changes')
    return items[0] as { id: string; key: string }
  }
  const undo = (id: string) => undone(s.h, id)
  /** As `crombolo site revert` does, and every undo did before 0.118.0: nothing waits. */
  const undoAtOnce = async (id: string) => {
    const done = await revertRun(s.db, id, { nodeId: 'test' })
    expect(done.runId, JSON.stringify(done.check.outstanding)).toBeDefined()
  }
  /** Whether the page is there, and not in the bin. */
  const has = async (page: string) => {
    const read = await s.h.call(`${V1}/document/${page}`)
    return read.ok && !((await read.json()) as { isTrashed: boolean }).isTrashed
  }
  return { s, as, published, newest, undo, undoAtOnce, has }
}
type Site = Awaited<ReturnType<typeof site>>
const pair = async () => ({
  here: await site('dev.example'),
  there: await beside(() => site('staging.example')),
})
/** Two sites, this one holding what the other was set up with. */
const levelled = async () => {
  const both = await pair()
  await brings(both.here, both.there)
  return both
}

const lines = (lacked: Lacked, from = 'staging.example') => {
  const said: string[] = []
  sayLacked({ say: (line: string) => void said.push(line) } as never, lacked, from)
  return said.join('\n')
}
const named = (lacked: Lacked) => lacked.changes.map((c) => c.name)
const brings = async (here: Site, there: Site) => {
  const lacked = await changesLacked(here.as, there.as)
  const io = { say: () => {} } as never
  const done = await bringChanges(io, here.as, there.as, lacked, { publish: true })
  expect(done).toMatchObject({ conflicts: [], stopped: false })
  return done.applied
}

/** The same where an undo deletes something: that waits until somebody publishes it, and the rest is brought. */
const bringsDeleting = async (here: Site, there: Site) => {
  const io = { say: () => {} } as never
  for (let n = 0; n < 5; n++) {
    const lacked = await changesLacked(here.as, there.as)
    const done = await bringChanges(io, here.as, there.as, lacked, { publish: true })
    if (!done.stopped) return
    expect(done.conflicts.map(({ says }) => says).join()).toContain('is moved to the recycle bin')
    await here.s.publishing(done.workspace as string)
  }
  throw new Error('It never ends.')
}

describe(`a change undone on the other site (${dialectUnderTest}, story 1170)`, () => {
  test('one undone there at once is not brought; one that stands is', async () => {
    const { here, there } = await levelled()
    const made = await there.published('Undone')
    await there.undoAtOnce(made.id)
    const stands = await there.published('Stands')
    const lacked = await changesLacked(here.as, there.as)
    expect(named(lacked)).toEqual(['Stands'])
    expect(lacked.undoneThere).toEqual([])
    expect(await brings(here, there)).toEqual([stands.key])
    expect(await here.has(stands.page)).toBe(true)
    expect(await here.has(made.page)).toBe(false)
    expect(lines(await changesLacked(here.as, there.as))).toBe(
      '  Nothing to bring: this site holds every change there.',
    )
  })

  test('one undone there by a published undo is brought with it, in the order they were made', async () => {
    const { here, there } = await levelled()
    const made = await there.published('Made')
    await there.undo(made.id)
    expect(named(await changesLacked(here.as, there.as))).toEqual(['Made', 'Revert of Made'])
    await bringsDeleting(here, there)
    expect(await here.has(made.page)).toBe(false)
    const after = await changesLacked(here.as, there.as)
    expect(named(after)).toEqual([])
    expect(after.undoneThere).toEqual([])
  })

  test('its undo undone, all three are brought, and what stands there stands here', async () => {
    const { here, there } = await levelled()
    const twice = await there.published('Undone twice')
    const { revertId } = await there.undo(twice.id)
    await there.undo(revertId)
    const lacked = await changesLacked(here.as, there.as)
    expect(named(lacked).slice(0, 2)).toEqual(['Undone twice', 'Revert of Undone twice'])
    expect(lacked.changes).toHaveLength(3)
    await bringsDeleting(here, there)
    expect(await here.has(twice.page)).toBe(true)
    expect(named(await changesLacked(here.as, there.as))).toEqual([])
  })

  test('undone there at once and still here, it is named with how to undo it, and left', async () => {
    const { here, there } = await levelled()
    const [kept, both] = [
      await there.published('Kept here'),
      await there.published('Undone at both'),
    ]
    expect(await brings(here, there)).toEqual([kept.key, both.key])
    const mine = await here.newest()
    await here.undoAtOnce(mine.id)
    await there.undoAtOnce(both.id)
    await there.undoAtOnce(kept.id)
    const lacked = await changesLacked(here.as, there.as)
    expect(named(lacked)).toEqual([])
    expect(lacked.undoneThere).toHaveLength(1)
    const [one] = lacked.undoneThere
    expect(one).toMatchObject({ key: kept.key, name: 'Kept here' })
    const said = lines(lacked)
    expect(said).toContain('reverted on staging.example, still here: "Kept here"')
    expect(said).toContain(`crombolo revert ${one?.here}`)
    expect(said).not.toContain('Undone at both')
    expect(await here.has(kept.page)).toBe(true)
    await here.undo(one?.here as string)
    expect(await here.has(kept.page)).toBe(false)
    expect((await changesLacked(here.as, there.as)).undoneThere).toEqual([])
  })

  test('one that came with a copy of the site is named, with no way to undo it alone', async () => {
    const { here, there } = await levelled()
    const made = await there.published('In the copy')
    const run = await here.published('The copy')
    await here.s.db.q
      .updateTable('content_transfer_run')
      .set({ change_kind: 'replace' })
      .where('id', '=', run.id)
      .execute()
    await new ChangeRepository(here.s.db).heldWith([made.key], run.id)
    await there.undoAtOnce(made.id)
    const lacked = await changesLacked(here.as, there.as)
    expect(lacked.undoneThere).toEqual([{ key: made.key, name: 'In the copy', here: null }])
    expect(lines(lacked)).toContain('reverted on staging.example, still here: "In the copy"')
    expect(lines(lacked)).not.toContain('crombolo revert')
  })

  test('a site with more changes than are listed is said to, and one that holds the oldest listed is not', async () => {
    const { here, there } = await pair()
    await there.published('Old')
    const listing = (total: number): WorkSite => ({
      ...there.as,
      json: async <T>(method: string, path: string, body?: unknown) => {
        const answer = await there.as.json<{ items: unknown[] }>(method, path, body)
        return (path.startsWith('changes?') ? { ...answer, total } : answer) as T
      },
    })
    const further = await changesLacked(here.as, listing(LISTED + 1))
    expect(further.older).toBe(true)
    expect(lines(further)).toContain(`newest ${LISTED} changes`)
    expect((await changesLacked(here.as, there.as)).older).toBe(false)
    expect(
      lines({ changes: [], undoneThere: [], undoneHere: [], waiting: new Map(), older: true }),
    ).not.toContain('holds every')
    await there.published('New')
    await brings(here, there)
    expect((await changesLacked(here.as, listing(LISTED + 1))).older).toBe(false)
  })
})
