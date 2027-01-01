/**
 * Making, publishing and undoing a change waited for as jobs (story 1257): what a request that
 * asks for one is answered, who reads it, and what becomes of its work.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { atStopPoints, type StopPoint } from '@crombolo/core'
import {
  ChangeJobRepository,
  ContentTypeRepository,
  connect,
  DbDate,
  workBegins,
} from '@crombolo/data'
import type { ServerOptions } from '@crombolo/server'
import { createChangeJobs } from '../packages/server/src/change-jobs.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, resumed, signInAsGroup, V1 } from './support/harness.ts'
import { countingQueries } from './support/query-count.ts'
import { secondServer } from './support/second-server.ts'
import { workingFor } from './support/slow-work.ts'

setDefaultTimeout(120_000)

const API = `${BACKOFFICE}/crombolo/api`

interface Job {
  id: string
  kind: string
  state: string
  stage: string | null
  requestedBy: string
  createdAt: string
  key?: string
  change?: string
  workspace?: string
  pollAfter?: number
  answer?: { status: number; body: Record<string, unknown> }
  problem?: { code: string; title: string }
}

const closing: Array<() => Promise<unknown> | unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const saved = (name: string) => ({
  values: [{ alias: 'title', culture: null, segment: null, value: name }],
  variants: [{ culture: null, segment: null, name }],
})

/**
 * A site with one page, Home, and a way to change it in a workspace and to ask for jobs. On a file
 * a look has a connection of its own on SQLite; in memory it waits for the work as others do.
 */
async function site(server: ServerOptions = {}, { onFile = false } = {}) {
  const folder = onFile ? mkdtempSync(join(tmpdir(), 'change-jobs-')) : undefined
  if (folder) closing.push(() => rmSync(folder, { recursive: true, force: true }))
  const { h, close } = await contentSite(
    folder ? { sqliteFile: join(folder, 'site.sqlite') } : {},
    {},
    server,
  )
  closing.push(close)
  const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  const made = await h.post(`${V1}/document`, {
    documentType: { id: type },
    parent: null,
    ...saved('Home'),
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const page = made.headers.get('umb-generated-resource') as string
  const live = await h.put(`${V1}/document/${page}/publish`, { publishSchedules: [] })
  expect(live.status, await live.clone().text()).toBe(200)

  const workspace = async (name: string, title: string) => {
    const opened = await h.post(`${API}/workspaces`, { name })
    const { key } = (await opened.json()) as { key: string }
    const edited = await h.call(`${V1}/document/${page}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify(saved(title)),
    })
    expect(edited.status, await edited.clone().text()).toBe(200)
    return key
  }
  const ask = (path: string, body: unknown = {}, key?: string, by: Harness = h) =>
    by.call(`${API}/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        prefer: 'respond-async',
        ...(key ? { 'crombolo-job': key } : {}),
      },
      body: JSON.stringify(body),
    })
  const job = (id: string, by: Harness = h) => by.json<Job>(`${API}/changes/jobs/${id}`)
  const begun = async (answer: Response) => {
    expect(answer.status, await answer.clone().text()).toBe(202)
    return (await answer.json()) as Job
  }
  const over = async ({ id }: Job, by: Harness = h): Promise<Job> => {
    for (let tries = 0; tries < 600; tries++) {
      const now = await job(id, by)
      if (now.state !== 'running' && now.stage !== 'finishing') return now
      await Bun.sleep(50)
    }
    throw new Error('It never ended')
  }
  const title = async () => {
    const { variants } = await h.json<{ variants: Array<{ name: string }> }>(
      `${V1}/document/${page}`,
    )
    return variants[0]?.name
  }
  const visited = async () =>
    (await (await h.server.fetch(new Request('http://localhost/'))).text()).match(
      /<main>(.*?)<\/main>/,
    )?.[1]
  return { h, page, workspace, ask, job, begun, over, title, visited }
}

type Site = Awaited<ReturnType<typeof site>>

const changeNamed = async ({ h }: Site, name: string) =>
  (await h.json<{ items: Array<{ id: string; name: string }> }>(`${API}/changes`)).items.find(
    (one) => one.name === name,
  )?.id as string

/** Without what no two publishes have the same of. */
const alike = (body: unknown) =>
  JSON.parse(
    JSON.stringify(body)
      .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'key')
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time')
      .replace(/Spring|Summer/g, 'name'),
  )

describe(`a change published and undone as a job (${dialectUnderTest}, story 1257)`, () => {
  test('a publish is answered with a job that ends with the same answer', async () => {
    const s = await site()
    const spring = await s.workspace('Spring', 'Spring')
    const waited = await s.h.post(`${API}/workspaces/${spring}/publish`, {})
    expect(waited.status).toBe(200)
    expect(waited.headers.get('preference-applied')).toBeNull()

    const summer = await s.workspace('Summer', 'Summer')
    const answer = await s.ask(`workspaces/${summer}/publish`, {}, 'publish-summer')
    expect(answer.headers.get('preference-applied')).toBe('respond-async')
    const job = await s.begun(answer)
    expect(answer.headers.get('location')).toBe(`${API}/changes/jobs/${job.id}`)
    expect(job).toMatchObject({ kind: 'publish', key: 'publish-summer', progress: null })
    const done = await s.over(job)
    expect(done.state).toBe('done')
    expect(done.answer?.status).toBe(200)
    expect(alike(done.answer?.body)).toEqual(alike(await waited.json()))
    expect(done.change).toBe(await changeNamed(s, 'Summer'))
    expect(done.pollAfter).toBeUndefined()
    expect(await s.title()).toBe('Summer')
    expect(await s.visited()).toBe('Summer')

    const { items } = await s.h.json<{ items: Job[] }>(`${API}/changes/jobs`)
    expect(items.map(({ id, state }) => ({ id, state }))).toEqual([{ id: job.id, state: 'done' }])
    expect(items[0]?.answer).toBeUndefined()
  })

  test('so is an undo, and the publish of the change it makes', async () => {
    const s = await site()
    await s.over(
      await s.begun(await s.ask(`workspaces/${await s.workspace('Spring', 'Spring')}/publish`)),
    )
    const change = await changeNamed(s, 'Spring')
    const held = await s.over(await s.begun(await s.ask(`changes/${change}/revert`)))
    expect(held).toMatchObject({ kind: 'undo', state: 'done', answer: { status: 200 } })
    const { items } = await s.h.json<{ items: Array<{ key: string; name: string }> }>(
      `${API}/workspaces`,
    )
    expect(held.workspace).toBe(
      items.find(({ name }) => name === 'Revert of Spring')?.key as string,
    )
    expect(await s.title()).toBe('Spring')

    const undone = await s.over(await s.begun(await s.ask(`workspaces/${held.workspace}/publish`)))
    expect(undone).toMatchObject({ kind: 'publish', state: 'done', answer: { status: 200 } })
    expect(await s.title()).toBe('Home')
  })

  test('what can be refused at once is, with no job', async () => {
    const s = await site()
    expect((await s.ask(`workspaces/${crypto.randomUUID()}/publish`)).status).toBe(404)
    expect((await s.ask(`changes/${crypto.randomUUID()}/revert`)).status).toBe(404)
    const spring = await s.workspace('Spring', 'Spring')
    expect((await s.ask(`workspaces/${spring}/publish`, {}, 'short')).status).toBe(400)
    expect((await s.h.json<{ items: Job[] }>(`${API}/changes/jobs`)).items).toEqual([])
    // Nobody signed in is no job either.
    const nobody = await s.h.server.fetch(
      new Request(`http://localhost${API}/workspaces/${spring}/publish`, {
        method: 'POST',
        headers: { prefer: 'respond-async' },
      }),
    )
    expect(nobody.status).toBe(401)
  })

  test('what is refused later ends it as refused, with what it would have been answered', async () => {
    const s = await site()
    const spring = await s.workspace('Spring', 'Spring')
    await s.over(
      await s.begun(await s.ask(`workspaces/${await s.workspace('Summer', 'Summer')}/publish`)),
    )
    const refused = await s.over(await s.begun(await s.ask(`workspaces/${spring}/publish`)))
    expect(refused.state).toBe('refused')
    expect(refused.answer?.status).toBe(409)
    expect(refused.problem).toBeUndefined()
    const now = await s.h.post(`${API}/workspaces/${spring}/publish`, {})
    expect(now.status).toBe(409)
    expect(alike(refused.answer?.body)).toEqual(alike(await now.json()))
    expect(await s.title()).toBe('Summer')
  })

  test('the same request sent again starts nothing, and its key is good for no other', async () => {
    const s = await site()
    const spring = await s.workspace('Spring', 'Spring')
    const path = `workspaces/${spring}/publish`
    const both = await Promise.all([
      s.ask(path, {}, 'spring-goes-live'),
      s.ask(path, {}, 'spring-goes-live'),
    ])
    const [one, other] = await Promise.all(both.map((answer) => s.begun(answer)))
    expect(other?.id).toBe(one?.id as string)
    const done = await s.over(one as Job)
    expect(done.state).toBe('done')
    // Asked once more, long after: what it ended with, and no second publish.
    expect(await s.begun(await s.ask(path, {}, 'spring-goes-live'))).toMatchObject({
      id: done.id,
      state: 'done',
      answer: { status: 200 },
    })
    const change = await changeNamed(s, 'Spring')
    expect((await s.ask(`changes/${change}/revert`, {}, 'spring-goes-live')).status).toBe(409)
    expect(await s.title()).toBe('Spring')
  })

  test('one sent again and refused because of the first is given the first’s job', async () => {
    const s = await site()
    const { db } = s.h.server
    const jobs = createChangeJobs({ db, environment: 'live' })
    closing.push(() => jobs.stop())
    const person = { id: crypto.randomUUID(), name: 'Ada' } as Principal
    const path = `workspaces/${crypto.randomUUID()}/publish`
    const asked = (answer: () => Promise<Response>) =>
      jobs.asked(
        new Request(`http://site/${path}`, {
          method: 'POST',
          headers: { prefer: 'respond-async', 'crombolo-job': 'sent-again' },
          body: '{}',
        }),
        { path, base: '', person: async () => person },
        answer,
      )
    const looked = Promise.withResolvers<void>()
    const published = Promise.withResolvers<void>()
    // Both have looked for a job of their key, and found none, before either begins.
    const again = asked(async () => {
      looked.resolve()
      await published.promise
      return Response.json({ message: 'It was published already.' }, { status: 409 })
    })
    await looked.promise
    const first = await s.begun(
      await asked(async () => {
        await workBegins()
        return Response.json({ ok: true })
      }),
    )
    published.resolve()
    expect((await s.begun(await again)).id).toBe(first.id)
  })

  test('only whoever started it reads it', async () => {
    const s = await site()
    const editor = await signInAsGroup(s.h, 'editor')
    const job = await s.begun(
      await s.ask(`workspaces/${await s.workspace('Spring', 'Spring')}/publish`),
    )
    expect((await editor.call(`${API}/changes/jobs/${job.id}`)).status).toBe(404)
    expect((await editor.json<{ items: Job[] }>(`${API}/changes/jobs`)).items).toEqual([])
    await s.over(job)
    // An administrator isn't shown another person's either.
    const jobs = new ChangeJobRepository(s.h.server.db)
    const theirs = crypto.randomUUID()
    await jobs.create({
      id: theirs,
      kind: 'publish',
      environment: 'live',
      requestedBy: crypto.randomUUID(),
      requestedByName: 'Ada',
      key: null,
      request: null,
      beatSeconds: 10,
    })
    const looked = await s.h.call(`${API}/changes/jobs/${theirs}`)
    expect(looked.status).toBe(404)
    expect(await looked.json()).toEqual(
      await (await s.h.call(`${API}/changes/jobs/${crypto.randomUUID()}`)).json(),
    )
  })
})

/** Puts a job's last sign of life so long ago. */
const heardFrom = (s: Site, id: string, secondsAgo: number) =>
  s.h.server.db.exec('UPDATE remote_job SET heartbeat_at = ? WHERE id = ?', [
    DbDate.toDb(new Date(Date.now() - secondsAgo * 1000)) as string,
    id,
  ])

/** Written as another server's, whose process this isn't. */
async function elsewhere(s: Site, secondsAgo: number, marked: boolean) {
  const { id } = await s.h.json<{ id: string }>(`${V1}/user/current`)
  const jobs = new ChangeJobRepository(s.h.server.db)
  const job = crypto.randomUUID()
  await jobs.create({
    id: job,
    kind: 'publish',
    environment: 'live',
    requestedBy: id,
    requestedByName: 'Admin',
    key: null,
    request: null,
    beatSeconds: 10,
  })
  if (marked) await jobs.mark(job, { change: 'a-change' })
  await heardFrom(s, job, secondsAgo)
  return s.job(job)
}

describe(`beside a job (${dialectUnderTest}, story 1257)`, () => {
  test('another server of the site shows it, and to nobody else', async () => {
    const s = await site()
    const second = await secondServer(s.h.server)
    closing.push(() => second.close())
    const there = resumed(second, s.h.cookie())
    const spring = await s.workspace('Spring', 'Spring')
    const began = await s.begun(await s.ask(`workspaces/${spring}/publish`))
    expect((await s.over(began, there)).state).toBe('done')
    expect(await s.job(began.id, there)).toEqual(await s.job(began.id))
    const other = resumed(second, (await signInAsGroup(s.h, 'editor')).cookie())
    expect((await other.call(`${API}/changes/jobs/${began.id}`)).status).toBe(404)
  })

  test('a request that asks for none has none, and sends what it always did', async () => {
    const s = await site()
    const sent = async (name: string, path: string, headers: Record<string, string>) => {
      const statements: string[] = []
      await countingQueries(
        s.h.server.db,
        async () => {
          const answer = await s.h.call(`${API}/${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...headers },
            body: '{}',
          })
          expect(answer.status, `${name}: ${await answer.clone().text()}`).toBeLessThan(300)
          if (answer.status === 202) await s.over((await answer.json()) as Job)
        },
        { sending: (sql) => void statements.push(sql) },
      )
      return statements
    }
    const spring = await s.workspace('Spring', 'Spring')
    const publish = await sent('publish', `workspaces/${spring}/publish`, {})
    const undo = await sent('undo', `changes/${await changeNamed(s, 'Spring')}/revert`, {})
    expect(publish.length).toBeGreaterThan(10)
    expect([...publish, ...undo].filter((sql) => /remote_job/.test(sql))).toEqual([])
    const summer = await s.workspace('Summer', 'Summer')
    const asked = await sent('job', `workspaces/${summer}/publish`, { prefer: 'respond-async' })
    expect(asked.some((sql) => /remote_job/.test(sql))).toBe(true)
  })
})

describe(`a job whose server stopped (${dialectUnderTest}, story 1257)`, () => {
  test('is failed after a minute of silence, and done where its work was committed', async () => {
    const s = await site()
    expect((await elsewhere(s, 50, false)).state).toBe('running')
    expect(await elsewhere(s, 70, false)).toMatchObject({
      state: 'failed',
      problem: {
        title: 'The server stopped before this finished. Nothing was changed. Try again.',
      },
    })
    const happened = await elsewhere(s, 70, true)
    expect(happened).toMatchObject({ state: 'done', change: 'a-change' })
    expect(happened.answer).toBeUndefined()
  })

  test('whose beats were all held is not taken for one that stopped once its work is committed', async () => {
    const beatSeconds = 1
    const s = await site({ jobBeatSeconds: beatSeconds }, { onFile: true })
    const spring = await s.workspace('Spring', 'Spring')
    const second = await secondServer(s.h.server)
    closing.push(() => second.close())
    const there = resumed(second, s.h.cookie())
    // As they are behind a long transaction, for three times as long as a server may be silent.
    const { beat } = ChangeJobRepository.prototype
    const held = Promise.withResolvers<void>()
    const beats: Array<Promise<void>> = []
    ChangeJobRepository.prototype.beat = function (...asked) {
      const written = held.promise.then(() => beat.apply(this, asked))
      beats.push(written)
      return written
    }
    closing.push(() => {
      ChangeJobRepository.prototype.beat = beat
    })
    const seen: string[] = []
    const look = async () => {
      const { items } = await there.json<{ items: Job[] }>(`${API}/changes/jobs`)
      seen.push(...items.map(({ state }) => state))
    }
    const outside = AsyncLocalStorage.snapshot()
    closing.push(
      atStopPoints(async (at) => {
        if (at === 'publish:all-written')
          await workingFor(s.h.server.db, 3 * 6 * beatSeconds * 1000)
        if (at !== 'publish:committed') return
        await outside(async () => {
          await look()
          held.resolve()
          for (const written of [...beats]) {
            await written
            await look()
          }
        })
      }),
    )
    const job = await s.begun(await s.ask(`workspaces/${spring}/publish`))
    const ended = await s.over(job)
    expect(new Set(seen)).toEqual(new Set(['running']))
    expect([ended.state, ended.answer?.status]).toEqual(['done', 200])
    expect(beats.length).toBeGreaterThan(3)
  })

  test('whose server is alive, and quiet for longer than a beat, runs still for another server', async () => {
    const beatSeconds = 1
    const s = await site({ jobBeatSeconds: beatSeconds }, { onFile: true })
    const spring = await s.workspace('Spring', 'Spring')
    const second = await secondServer(s.h.server)
    closing.push(() => second.close())
    const there = resumed(second, s.h.cookie())
    const { beat } = ChangeJobRepository.prototype
    ChangeJobRepository.prototype.beat = async () => {}
    closing.push(() => {
      ChangeJobRepository.prototype.beat = beat
    })
    const seen: string[] = []
    const outside = AsyncLocalStorage.snapshot()
    closing.push(
      atStopPoints(async (at) => {
        if (at !== 'publish:all-written') return
        const until = Date.now() + 3 * beatSeconds * 1000
        while (Date.now() < until) {
          const { items } = await outside(() => there.json<{ items: Job[] }>(`${API}/changes/jobs`))
          seen.push(...items.map(({ state }) => state))
          await workingFor(s.h.server.db, 250)
        }
      }),
    )
    const ended = await s.over(await s.begun(await s.ask(`workspaces/${spring}/publish`)))
    expect(seen.length).toBeGreaterThan(3)
    expect(new Set(seen)).toEqual(new Set(['running']))
    expect([ended.state, ended.answer?.status]).toEqual(['done', 200])
  })

  test('called failed while its server was only slow, it changes nothing', async () => {
    const s = await site()
    const spring = await s.workspace('Spring', 'Spring')
    // On Postgres another server's own connection. SQLite has the one, so there it is written in
    // the work's own transaction: from outside, it would wait for the commit that waits for it.
    const other =
      dialectUnderTest === 'postgres'
        ? await connect({ dialect: 'postgres', poolSize: 2 })
        : undefined
    if (other) closing.push(() => other.close())
    let called = 0
    closing.push(
      atStopPoints(async (at) => {
        if (at !== 'publish:all-written') return
        called += await (other ?? s.h.server.db).transaction((tx) =>
          tx.run("UPDATE remote_job SET state = 'failed' WHERE state = 'running'"),
        )
      }),
    )
    const job = await s.begun(await s.ask(`workspaces/${spring}/publish`))
    expect((await s.over(job)).state).toBe('failed')
    expect(called).toBe(1)
    expect(await s.title()).toBe('Home')
    expect(await changeNamed(s, 'Spring')).toBeUndefined()
  })
})

const hold = (ms: number) => {
  const until = performance.now() + ms
  while (performance.now() < until);
}

/** Runs `then`, as a request of its own, at each of these points, then holds the thread a while. */
function heldAt(points: readonly StopPoint[], then: (at: StopPoint) => void) {
  const outside = AsyncLocalStorage.snapshot()
  closing.push(
    atStopPoints((at) => {
      if (!points.includes(at)) return
      outside(() => then(at))
      hold(300)
    }),
  )
}

describe(`others while a job’s work holds the database (${dialectUnderTest}, story 1257)`, () => {
  test('a look at the job is answered, a visitor sees the page as it was or as it is, and a save lands after', async () => {
    const s = await site({}, { onFile: true })
    const spring = await s.workspace('Spring', 'Spring')
    const summer = await s.workspace('Summer', 'Summer')
    expect(await s.visited()).toBe('Home')
    const order: string[] = []
    const seen: Array<Promise<unknown>> = []
    const note =
      <T>(what: string) =>
      (value: T) => {
        order.push(`${what}: ${String(value)}`)
      }
    let id = ''
    heldAt(['publish:all-written'], () => {
      if (seen.length > 0) return
      seen.push(
        s.job(id).then(({ state }) => note('the job')(state)),
        s.visited().then(note('a visitor')),
        s.title().then(note('the page')),
        s.h
          .call(`${V1}/document/${s.page}`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json', 'crombolo-workspace': summer },
            body: JSON.stringify(saved('Summer again')),
          })
          .then(({ status }) => note('a save')(status)),
      )
    })
    const job = await s.begun(await s.ask(`workspaces/${spring}/publish`))
    id = job.id
    expect((await s.over(job)).state).toBe('done')
    await Promise.all(seen)
    expect(order).toHaveLength(4)
    expect(order.toSorted()).toEqual([
      'a save: 200',
      expect.stringMatching(/^a visitor: (Home|Spring)$/),
      'the job: running',
      expect.stringMatching(/^the page: (Home|Spring)$/),
    ])
    // The look is let in between; whatever else reads the database there waits for the whole.
    if (dialectUnderTest === 'sqlite') {
      const others = order.filter((one) => /^(the page|a save)/.test(one))
      expect(order.indexOf('the job: running')).toBeLessThan(order.indexOf(others[0] as string))
      expect(others).toContain('the page: Spring')
    }
    const edited = await s.h.json<{ variants: Array<{ name: string }> }>(
      `${V1}/document/${s.page}`,
      { headers: { 'crombolo-workspace': summer } },
    )
    expect(edited.variants[0]?.name).toBe('Summer again')
  })

  test('a visitor held by it isn’t cut off, and one who isn’t keeps the server’s limit', async () => {
    const s = await site()
    const spring = await s.workspace('Spring', 'Spring')
    const serve = s.h.server.serveOptions.fetch as unknown as (
      request: Request,
      server: { requestIP(): null; timeout(request: Request, seconds: number): void },
    ) => Promise<Response>
    const visit = async (path: string) => {
      const given: number[] = []
      const answer = await serve(new Request(`http://localhost${path}`), {
        requestIP: () => null,
        timeout: (_, seconds) => void given.push(seconds),
      })
      return { status: answer.status, given }
    }
    expect(await visit('/not-there')).toEqual({ status: 404, given: [] })
    let held: ReturnType<typeof visit> | undefined
    heldAt(['publish:all-written'], () => {
      // Not drawn before, so it is read from the database.
      held ??= visit('/')
    })
    const job = await s.begun(await s.ask(`workspaces/${spring}/publish`))
    expect((await s.over(job)).state).toBe('done')
    // Postgres holds nobody.
    expect(await held).toEqual({
      status: 200,
      given: dialectUnderTest === 'sqlite' ? [0, 30] : [],
    })
  })

  test('two publishes asked for together are made one after the other', async () => {
    const s = await site()
    const spring = await s.workspace('Spring', 'Spring')
    const summer = await s.workspace('Summer', 'Summer')
    heldAt(['publish:all-written', 'publish:to-place', 'publish:committed'], () => {})
    const jobs = await Promise.all(
      [spring, summer].map(async (key) => s.begun(await s.ask(`workspaces/${key}/publish`))),
    )
    const ends = await Promise.all(jobs.map((job) => s.over(job)))
    // The same page in both: the first is live, and the second is told of it.
    expect(ends.map(({ state }) => state).toSorted()).toEqual(['done', 'refused'])
    const { items } = await s.h.json<{ items: Array<{ name: string }> }>(`${API}/changes`)
    expect(items.filter(({ name }) => ['Spring', 'Summer'].includes(name))).toHaveLength(1)
  })
})
