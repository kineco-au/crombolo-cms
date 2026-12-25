/**
 * The runner of the jobs a site's host carries out (story 824): one server asks at a time, a job
 * goes on where another server left it, a host that is silent is no failure until the limit, and
 * what ended a job is the last word on it. Crombolo's own part is stood in for here;
 * `host-installs.test.ts` runs it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  type Db,
  ExtensionJobRepository,
  type ExtensionJobRow,
  type ExtensionJobStart,
} from '@crombolo/data'
import { giveUpJob, hostText, jobsIn } from '@crombolo/server'
import {
  createExtensionJobs,
  type ExtensionJobsOptions,
  type JobParts,
} from '../packages/server/src/extension-jobs.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { type FakeHost, fakeHost } from './support/extension-host.ts'

const open: Db[] = []
const runners: { close(): Promise<void> }[] = []
afterEach(async () => {
  while (runners.length > 0) await runners.pop()?.close()
  while (open.length > 0) await open.pop()?.close()
})

const job = (change: Partial<ExtensionJobStart> = {}): ExtensionJobStart => ({
  key: crypto.randomUUID(),
  kind: 'install',
  extensionId: 'shop',
  packageName: '@acme/shop',
  title: 'Shop',
  version: '2.0.0',
  fromVersion: null,
  agreed: { integrity: 'sha512-agreed', settings: { sealed: 'kept while it runs' } },
  askedByKey: null,
  askedByName: 'Maya Lind',
  askedByEmail: 'maya@example.com',
  askedAt: new Date(),
  ...change,
})

/** Crombolo's part, counted: the grant held to the job, as the real one is. */
function parts(more: Partial<JobParts> = {}) {
  const did = { before: 0, granted: 0, here: 0 }
  return {
    did,
    parts: {
      before: async () => {
        did.before++
      },
      after: async (_job, hold) => {
        if (!(await hold.change({ state: 'finishing' }))) return { lost: true }
        did.granted++
        return { end: 'done', message: null }
      },
      here: async () => {
        did.here++
        return true
      },
      ...more,
    } satisfies JobParts,
  }
}

async function site(
  host: FakeHost,
  options: Partial<ExtensionJobsOptions> = {},
  db?: Db,
): Promise<{
  db: Db
  runner: ReturnType<typeof createExtensionJobs>
  jobs: ExtensionJobRepository
  changes: () => number
}> {
  const on = db ?? (await migratedDb())
  if (!db) open.push(on)
  let changes = 0
  const runner = createExtensionJobs({
    db: on,
    host,
    parts: parts().parts,
    tell: async () => {},
    changed: () => {
      changes++
    },
    callMs: 100,
    pollMs: 1,
    silentMs: 30,
    ...options,
  })
  runners.push(runner)
  return { db: on, runner, jobs: new ExtensionJobRepository(on), changes: () => changes }
}

/** Looks until the job ends, or is where it is wanted. */
async function until(
  look: { runner: { tick(): Promise<void> }; jobs: ExtensionJobRepository },
  key: string,
  done: (row: ExtensionJobRow) => boolean = (row) => row.endedAt !== null,
): Promise<ExtensionJobRow> {
  for (let i = 0; i < 200; i++) {
    const row = await look.jobs.byKey(key)
    if (row && done(row)) return row
    await look.runner.tick()
    await Bun.sleep(3)
  }
  throw new Error(`The job is still ${(await look.jobs.byKey(key))?.state}.`)
}

const never = () => new Promise<never>(() => {})

describe(`a job a host carries out (${dialectUnderTest})`, () => {
  test('is asked for once, watched, finished and told of', async () => {
    const host = fakeHost()
    const lines = ['Copying files to 3 servers', 'Copying files to 3 servers', undefined]
    host.stands = () => {
      const message = lines.shift()
      return message ? { state: 'working', message } : { state: 'done' }
    }
    const { did, parts: own } = parts()
    const one = await site(host, { parts: own })
    const asked = job()
    expect((await one.runner.start(asked))?.state).toBe('working')
    await until(one, asked.key, (row) => row.message === 'Copying files to 3 servers')
    const ended = await until(one, asked.key)
    expect(ended).toMatchObject({
      state: 'done',
      message: null,
      agreed: { integrity: 'sha512-agreed' },
    })
    // What was given in confidence does not outlast the job.
    expect(JSON.stringify(ended.agreed)).not.toContain('kept while it runs')
    expect(host.told()).toEqual(['install'])
    expect(host.asked[0]).toEqual({
      what: 'install',
      job: asked.key,
      id: 'shop',
      package: '@acme/shop',
      version: '2.0.0',
      integrity: 'sha512-agreed',
      requestedBy: { id: null, name: 'Maya Lind', email: 'maya@example.com' },
    })
    expect(did).toMatchObject({ before: 1, granted: 1 })
    expect(one.changes()).toBeGreaterThan(2)
  })

  test('a refusal and a failure keep the reasons, as text of a card’s length', async () => {
    const host = fakeHost()
    host.answers = () => ({
      ok: false,
      reasons: ['<b>No</b>\n space‮ left', 'x'.repeat(900), 'c', 'd', 'e', 'f'],
    })
    const { did, parts: own } = parts()
    const one = await site(host, { parts: own })
    const refused = await one.runner.start(job())
    expect(refused?.state).toBe('refused')
    expect(refused?.reasons).toHaveLength(5)
    expect(refused?.reasons[0]).toBe('<b>No</b> space left')
    expect(refused?.reasons[1]).toHaveLength(300)

    host.answers = () => ({ ok: true })
    host.stands = () => ({ state: 'failed', reasons: [] })
    const next = job()
    await one.runner.start(next)
    expect(await until(one, next.key)).toMatchObject({
      state: 'failed',
      reasons: ['The host gave no reason.'],
    })
    expect(did.granted).toBe(0)
  })

  test('one that throws, hangs or answers nonsense has not answered, and is asked again', async () => {
    const host = fakeHost()
    const ways = [
      () => {
        throw new Error('password=hunter2')
      },
      never,
      () => 'yes' as never,
      () => ({ ok: true }) as const,
    ]
    host.answers = () => (ways.shift() ?? ways[0] ?? (() => ({ ok: true }) as const))()
    const one = await site(host, { callMs: 20 })
    const asked = job()
    expect((await one.runner.start(asked))?.state).toBe('asking')
    expect((await until(one, asked.key)).state).toBe('done')
    // Asked again, always for the same job.
    expect(host.told()).toEqual(['install', 'install', 'install', 'install'])
    expect(new Set(host.asked.map((request) => request.job))).toEqual(new Set([asked.key]))
  })

  test('no answer within the limit ends it, and one that says working never is', async () => {
    const minutes = 0.002
    const host = fakeHost(minutes)
    const { did, parts: own } = parts()
    const one = await site(host, { parts: own, callMs: 10 })
    host.stands = () => ({ state: 'working' })
    const slow = job()
    await one.runner.start(slow)
    const from = Date.now()
    while (Date.now() - from < minutes * 60_000 * 3) {
      await one.runner.tick()
      await Bun.sleep(3)
    }
    expect((await one.jobs.byKey(slow.key))?.state).toBe('working')

    host.stands = never
    expect(await until(one, slow.key)).toMatchObject({
      state: 'failed',
      reasons: [`No answer for ${minutes} minutes.`],
    })
    // Done now is too late.
    host.stands = () => ({ state: 'done' })
    await one.runner.tick()
    expect(did.granted).toBe(0)
  })

  test('is given up on only once the host is silent, and a late done does nothing', async () => {
    const host = fakeHost()
    const { did, parts: own } = parts()
    const one = await site(host, { parts: own, callMs: 5 })
    host.stands = () => ({ state: 'working' })
    const asked = job()
    await one.runner.start(asked)
    await one.runner.tick()
    expect(await giveUpJob(one.db, 'shop', 'Grace', 60_000)).toMatchObject({
      status: 409,
      message: 'The host is still working on Shop.',
    })
    host.stands = never
    await Bun.sleep(40)
    await one.runner.tick()
    const [view] = await jobsIn(one.db, 30)
    expect(view).toMatchObject({ state: 'working', silentSince: expect.any(String) })

    expect(await giveUpJob(one.db, '@acme/shop', 'Grace', 30)).toMatchObject({ status: 200 })
    host.stands = () => ({ state: 'done' })
    await one.runner.tick()
    expect(await one.jobs.byKey(asked.key)).toMatchObject({ state: 'given-up', endedBy: 'Grace' })
    expect(did.granted).toBe(0)
    expect((await giveUpJob(one.db, 'shop', 'Grace', 30)).status).toBe(404)
  })

  test('a done that comes while it is given up on grants nothing', async () => {
    const host = fakeHost()
    let one: Awaited<ReturnType<typeof site>> | undefined
    const { did, parts: own } = parts()
    host.stands = async () => {
      await giveUpJob((one as { db: Db }).db, 'shop', 'Grace', 0)
      return { state: 'done' }
    }
    one = await site(host, { parts: own })
    const asked = job()
    await one.runner.start(asked)
    expect((await until(one, asked.key)).state).toBe('given-up')
    expect(did.granted).toBe(0)
  })

  test('one for an extension while another is under way is not started', async () => {
    const host = fakeHost()
    host.stands = () => ({ state: 'working' })
    const one = await site(host)
    expect(await one.runner.start(job())).toBeDefined()
    expect(await one.runner.start(job())).toBeUndefined()
    expect(
      await one.runner.start(job({ extensionId: 'events', packageName: '@acme/events' })),
    ).toBeDefined()
    expect(host.told()).toEqual(['install', 'install'])
  })

  test('a restart is the last step, asked for once, and outlived', async () => {
    const host = fakeHost()
    const { parts: own } = parts({ after: async () => ({ restart: true }) })
    const one = await site(host, { parts: own })
    host.stands = ({ step }) =>
      step === 'files' ? { state: 'done' } : { state: 'working', message: 'Restarting the site' }
    const asked = job({ kind: 'upgrade', fromVersion: '1.0.0' })
    await one.runner.start(asked)
    await until(one, asked.key, (row) => row.message === 'Restarting the site')
    expect((await jobsIn(one.db))[0]).toMatchObject({ state: 'working', restarting: true })
    await one.runner.close()

    // The site is back, and another process takes it from there.
    const after = await site(host, { parts: own }, one.db)
    host.stands = () => ({ state: 'done' })
    expect((await until(after, asked.key)).state).toBe('done')
    expect(host.told()).toEqual(['upgrade', 'restart'])
  })

  test('is never asked inside a transaction', async () => {
    const host = fakeHost()
    const one = await site(host)
    await one.db.transaction(async () => {
      await one.runner.start(job()).catch(() => {})
    })
    expect(host.told()).toEqual([])
  })
})

describe(`two servers on one database (${dialectUnderTest})`, () => {
  test('ask the host one at a time, and grant once', async () => {
    const host = fakeHost()
    let inside = 0
    let most = 0
    let looks = 0
    host.stands = async () => {
      most = Math.max(most, ++inside)
      await Bun.sleep(5)
      inside--
      return ++looks < 5 ? { state: 'working', message: `look ${looks}` } : { state: 'done' }
    }
    const { did, parts: own } = parts()
    const a = await site(host, { parts: own })
    const b = await site(host, { parts: own }, a.db)
    const asked = job()
    await a.runner.start(asked)
    for (let i = 0; i < 60 && !(await a.jobs.byKey(asked.key))?.endedAt; i++) {
      await Promise.all([a.runner.tick(), b.runner.tick()])
      await Bun.sleep(2)
    }
    expect((await a.jobs.byKey(asked.key))?.state).toBe('done')
    expect(most).toBe(1)
    expect(host.told()).toEqual(['install'])
    expect(did.granted).toBe(1)
    // The other brings itself up to date.
    await b.runner.tick()
    expect(did.here).toBeGreaterThan(0)
  })

  test('one that dies between steps is taken over once its hold runs out', async () => {
    const host = fakeHost()
    let stuck = true
    const { did, parts: own } = parts()
    const dying = await site(host, {
      leaseMs: 60,
      parts: {
        ...own,
        after: async (_job, hold) => {
          await hold.change({ state: 'finishing', carried: { granted: true } })
          if (stuck) throw new Error('gone')
          return { lost: true }
        },
      },
    })
    const asked = job()
    await dying.runner.start(asked)
    await until(dying, asked.key, (row) => row.state === 'finishing')
    await dying.runner.close()
    stuck = false
    let resumed: unknown
    const other = await site(
      host,
      {
        parts: {
          ...own,
          after: async (row) => {
            resumed = row.carried
            return { end: 'done', message: null }
          },
        },
      },
      dying.db,
    )
    expect((await until(other, asked.key)).state).toBe('done')
    expect(resumed).toEqual({ granted: true })
    expect(did.granted).toBe(0)
    expect(host.told()).toEqual(['install'])
  })

  test('one without the files leaves the job to the one that has them', async () => {
    const host = fakeHost()
    const a = await site(host, {
      parts: parts({ after: async () => ({ waiting: '2.0.0 did not arrive.' }) }).parts,
    })
    const { did, parts: own } = parts()
    const b = await site(host, { parts: own }, a.db)
    const asked = job()
    await a.runner.start(asked)
    for (let i = 0; i < 10; i++) {
      await a.runner.tick()
      await Bun.sleep(2)
    }
    expect((await a.jobs.byKey(asked.key))?.state).toBe('ready')
    expect((await until(b, asked.key)).state).toBe('done')
    expect(did.granted).toBe(1)
  })
})

describe('what a host says', () => {
  test('is one line of text', () => {
    expect(hostText('  Copying\r\n\tfiles  ', 50)).toBe('Copying files')
    expect(hostText('a‮b​c', 50)).toBe('a b c')
    expect(hostText('abcdef', 4)).toBe('abc…')
    expect(hostText(12, 4)).toBeNull()
    expect(hostText('  ', 4)).toBeNull()
  })
})
