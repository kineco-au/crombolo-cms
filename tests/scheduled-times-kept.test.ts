/** Story 962: a time to publish or unpublish is kept until it is done, whatever stops it. */
import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { createDocumentOperations, type DocumentOperations, MEDIA_JOBS } from '@crombolo/content'
import {
  appendSchemaState,
  ContentBusyError,
  ContentTypeRepository,
  currentSchemaState,
  DbDate,
  DocumentRepository,
  JobRepository,
  pauseWrites,
  resumeWrites,
} from '@crombolo/data'
import { createBackgroundJobs } from '@crombolo/server'
import { createContentEventSink } from '../packages/server/src/content-events.ts'
import { CORE_JOB_OWNER } from '../packages/server/src/owner-jobs.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { another, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const HOUR = 3_600_000
const at = new Date(Date.now() + HOUR)
const due = new Date(at.getTime() + 1000)

const QUOTE = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  allowInLibrary: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

type Kind = 'document' | 'element'

/** Pages and Library items with a time each, on a site another server may be started beside. */
async function ready() {
  const s = await site({
    writesMain: '1122',
    sqliteFile: 'site.sqlite',
    files: { 'components/content-types/quote.type.ts': QUOTE },
  })
  const quote = (await new ContentTypeRepository(s.db).byAlias('quote'))?.key
  const make = async (kind: Kind, name: string) => {
    if (kind === 'document') return s.page('note', name)
    const made = await s.ok(
      await s.admin.post(`${V1}/element`, {
        documentType: { id: quote },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      }),
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    await s.ok(
      await s.admin.put(`${V1}/element/${key}/publish`, { publishSchedules: [{ culture: null }] }),
    )
    return key
  }
  const repo = (kind: Kind) =>
    new DocumentRepository(s.db, { kind, nodeState: s.admin.server.schema.nodeState })
  const live = async (kind: Kind, key: string) =>
    (await repo(kind).byKey(key))?.variants[0]?.state === 'Published'
  const times = async (kind: Kind, key: string) => (await repo(kind).schedules(key)).length
  /** One that is live and comes down at the time, or that isn't and goes live then. */
  const timed = async (kind: Kind, name: string, does: 'publishTime' | 'unpublishTime') => {
    const key = await make(kind, name)
    if (does === 'publishTime') await repo(kind).unpublish(key, null)
    await repo(kind).setSchedule(key, [
      { culture: null, publishTime: null, unpublishTime: null, [does]: at },
    ])
    return key
  }
  const run = (h: Harness = s.admin) => h.server.jobs.runScheduledPublishing(due)
  const operations = createDocumentOperations({
    db: s.db,
    repository: { nodeState: s.admin.server.schema.nodeState },
    events: createContentEventSink({}),
  })
  /** The jobs of a server whose publish and unpublish of a page do as `does` says. */
  const jobsWith = (does: Partial<DocumentOperations>) =>
    createBackgroundJobs({
      db: s.db,
      cache: s.admin.server.cache,
      operations: { ...operations, ...does },
      nodeState: s.admin.server.schema.nodeState,
      nodeId: 'beside',
      versionCleanup: {
        enabled: false,
        keepAllVersionsNewerThanDays: 0,
        keepLatestVersionPerDayForDays: 0,
      },
    })
  return { s, make, repo, live, times, timed, run, operations, jobsWith }
}

for (const kind of ['document', 'element'] as const)
  describe(`the times of a ${kind} (${dialectUnderTest}, story 962)`, () => {
    test('kept while editing is paused, and done once it resumes', async () => {
      const { s, live, times, timed, run } = await ready()
      const down = await timed(kind, 'Down', 'unpublishTime')
      const up = await timed(kind, 'Up', 'publishTime')
      await pauseWrites(s.db, { reason: 'a restore', by: 'operator' })
      await run()
      expect([await times(kind, down), await times(kind, up)]).toEqual([1, 1])
      await resumeWrites(s.db)
      const done = await run()
      expect([done.unpublished, done.published]).toEqual([[down], [up]])
      expect([await live(kind, down), await live(kind, up)]).toEqual([false, true])
      expect([await times(kind, down), await times(kind, up)]).toEqual([0, 0])
    }, 90_000)

    test('left by a server behind the database to one that isn’t', async () => {
      const { s, live, times, timed, run } = await ready()
      const down = await timed(kind, 'Down', 'unpublishTime')
      const { version, revision } = await currentSchemaState(s.db)
      const newer = await appendSchemaState(s.db, {
        version,
        revision: `${revision}.1`,
        status: 'current',
      })
      expect(await run()).toMatchObject({ unpublished: [], failed: [] })
      expect(await times(kind, down)).toBe(1)
      await s.db.q.deleteFrom('schema_state').where('id', '=', newer.id).execute()
      expect((await run()).unpublished).toEqual([down])
      expect(await live(kind, down)).toBe(false)
    }, 90_000)

    test('two servers at once do it once', async () => {
      const { s, live, timed, run } = await ready()
      const beside = await another(s.root, join(s.root, 'site.sqlite'))
      const down = await timed(kind, 'Down', 'unpublishTime')
      const runs = await Promise.all([run(), run(beside)])
      expect(runs.flatMap((r) => r.unpublished)).toEqual([down])
      expect(runs.flatMap((r) => r.failed)).toEqual([])
      expect(await live(kind, down)).toBe(false)
    }, 90_000)

    test('one refused for good is given up, as before', async () => {
      const { s, times, timed, run } = await ready()
      const up = await timed(kind, 'Up', 'publishTime')
      await s.ok(await s.admin.put(`${V1}/${kind}/${up}/move-to-recycle-bin`, {}))
      const refused = await run()
      expect(refused.published).toEqual([])
      expect(refused.failed.map((f) => f.key)).toEqual([up])
      expect(await times(kind, up)).toBe(0)
    }, 90_000)
  })

describe(`a scheduled time that can't be met now (${dialectUnderTest}, story 962)`, () => {
  test('a page that is busy keeps its time, and the rest are done', async () => {
    const { live, times, timed, run, jobsWith, operations } = await ready()
    const busy = await timed('document', 'Busy', 'unpublishTime')
    const broken = await timed('document', 'Broken', 'unpublishTime')
    const other = await timed('document', 'Other', 'unpublishTime')
    const item = await timed('element', 'Item', 'unpublishTime')
    const done = await jobsWith({
      unpublish: async (actor, key, ...rest) => {
        if (key === busy) throw new ContentBusyError('lockTimeout')
        if (key === broken) throw new Error('The connection was closed.')
        return operations.unpublish(actor, key, ...rest)
      },
    }).runScheduledPublishing(due)
    expect(done.unpublished).toEqual([other, item])
    expect([await times('document', busy), await times('document', broken)]).toEqual([1, 1])
    expect((await run()).unpublished).toEqual([busy, broken])
    expect(await live('document', busy)).toBe(false)
  }, 90_000)

  test('a page that can’t go live yet isn’t taken down before it has', async () => {
    const { live, times, make, repo, run, jobsWith } = await ready()
    const key = await make('document', 'Both')
    await repo('document').unpublish(key, null)
    await repo('document').setSchedule(key, [
      { culture: null, publishTime: new Date(at.getTime() - 1000), unpublishTime: at },
    ])
    await jobsWith({
      publish: async () => {
        throw new ContentBusyError('lockTimeout')
      },
    }).runScheduledPublishing(due)
    expect(await times('document', key)).toBe(2)
    const done = await run()
    expect([done.published, done.unpublished]).toEqual([[key], [key]])
    expect(await live('document', key)).toBe(false)
  }, 90_000)

  test('a server stopped as it takes a page down leaves the time to another', async () => {
    const { live, times, timed, run, jobsWith } = await ready()
    const down = await timed('document', 'Down', 'unpublishTime')
    await new Promise<void>((stopped) => {
      void jobsWith({
        unpublish: () => {
          stopped()
          return new Promise(() => {})
        },
      }).runScheduledPublishing(due)
    })
    expect(await times('document', down)).toBe(1)
    expect((await run()).unpublished).toEqual([down])
    expect(await live('document', down)).toBe(false)
  }, 90_000)
})

test(`a server behind the database leaves the background jobs (${dialectUnderTest}, story 962)`, async () => {
  const { s } = await ready()
  const { backgroundJobs } = s.admin.server
  const by = { name: 'editor', userKey: null }
  const id = await backgroundJobs
    .jobsFor(CORE_JOB_OWNER, 'editor')
    .enqueue(MEDIA_JOBS.emptyBin, { by })
  const { version, revision } = await currentSchemaState(s.db)
  const state = { version, revision: `${revision}.1`, status: 'current' as const }
  const newer = await appendSchemaState(s.db, state)
  expect(await backgroundJobs.runDue()).toBe(0)
  const jobs = new JobRepository(s.db)
  expect(await jobs.get(id)).toMatchObject({ state: 'queued', attempts: 0 })
  await s.db.q.deleteFrom('schema_state').where('id', '=', newer.id).execute()
  await backgroundJobs.runDue()
  expect(await jobs.get(id)).toMatchObject({ state: 'succeeded' })
}, 90_000)

test(`a workspace whose publish takes long is claimed once (${dialectUnderTest}, story 962)`, async () => {
  const { s } = await ready()
  const beside = await another(s.root, join(s.root, 'site.sqlite'))
  const memo = await s.page('note', 'Memo')
  const key = await s.workspace('Sale', [[memo, 'Memo new']])
  await s.ok(
    await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/publish`, { at: at.toISOString() }),
  )
  // Its publish waits here, on a claim that would be another's by now, and a minute is a moment.
  const { locks } = s.db
  const { withLock } = locks
  const { setInterval: every } = globalThis
  let go = () => {}
  const held = new Promise<void>((resolve) => {
    go = resolve
  })
  let arrive = () => {}
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve
  })
  try {
    globalThis.setInterval = ((work: () => void, ms: number) =>
      every(work, ms === 60_000 ? 20 : ms)) as never
    locks.withLock = async (id, work) => {
      arrive()
      await held
      return withLock.call(locks, id, work) as never
    }
    const publishing = s.admin.server.runScheduledWorkspaces(due)
    await arrived
    await s.db.q
      .updateTable('workspace')
      .set({ go_live_claimed_at: DbDate.toDb(new Date(Date.now() - HOUR)) })
      .where('go_live_claim', 'is not', null)
      .execute()
    await Bun.sleep(300)
    const other = await beside.server.runScheduledWorkspaces(due)
    locks.withLock = withLock
    go()
    expect(other.published).toEqual([])
    expect((await publishing).published).toEqual([key])
  } finally {
    globalThis.setInterval = every
    locks.withLock = withLock
    go()
  }
  expect((await s.inMain(memo)).body).toBe('Memo new')
}, 90_000)
