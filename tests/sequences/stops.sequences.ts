/**
 * Story 952: a server or a command killed at a moment chosen by a seed, one after another until the
 * time is up, by `bun run test:stops`. The seed gives the work and how far into it the kill comes;
 * what the machine has done by then is its own, so a seed run again may stop at another point.
 */
import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MEDIA_JOBS } from '@crombolo/content'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  LanguageRepository,
  UnfinishedWorkRepository,
} from '@crombolo/data'
import { extractTarball } from '@crombolo/server'
import { ok, postgresTools, removeSites, type Site, site } from '../support/backup-site.ts'
import { dialectUnderTest } from '../support/db.ts'
import { BACKOFFICE, type Harness, V1 } from '../support/harness.ts'
import { mediaMaker } from '../support/media-commands.ts'
import type { Cleanup } from '../support/one-language-sites.ts'
import { published } from '../support/published.ts'
import { otherSite, siteOf } from '../support/replaced-site.ts'
import { foundAt, SEEDS_ONLY } from '../support/seeds-found.ts'
import { stoppable } from '../support/stops.ts'
import { BULLETIN, bulletinLive } from '../support/two-languages.ts'

/** Runs a command that changes the site, and publishes what it changed. */
const changedLive = (on: Site, ...args: string[]) => {
  const ran = published(args, (each) => on.run(...each))
  expect(ran.code, `${args.join(' ')}\n${ran.out}${ran.err}`).toBe(0)
}

const number = (name: string, or: number) => Number(Bun.env[`CROMBOLO_SEQUENCES_${name}`] ?? or)
const FIRST = number('SEED', 1)
const STEP = number('STEP', 1)
const COUNT = number('COUNT', Number.POSITIVE_INFINITY)
const UNTIL = Date.now() + number('SECONDS', 600) * 1000
/** So many faults are enough to look at from one run. */
const MOST = 5
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const random = (seed: number) => {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

const saved = (name: string) => ({
  values: [{ alias: 'title', culture: null, segment: null, value: name }],
  variants: [{ culture: null, segment: null, name }],
})

type Stoppable = Awaited<ReturnType<typeof stoppable>>
interface Served {
  s: Stoppable
  cleanup: Cleanup
  fileType: string
  /** A page that is renamed, and the name it has. */
  page: { key: string; name: string }
  count: number
}

const make = async (h: Harness, type: string, name: string, parent: string | null) => {
  const made = await h.post(`${V1}/document`, {
    documentType: { id: type },
    parent: parent ? { id: parent } : null,
    ...saved(name),
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const key = made.headers.get('umb-generated-resource') as string
  expect((await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status).toBe(200)
  return key
}

async function served(): Promise<Served> {
  const cleanup: Cleanup = []
  const s = await stoppable(cleanup, true, {}, { schemaWritable: true })
  const { db } = s.h.server
  const type = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const fileType = (await new ContentTypeRepository(db, { kind: 'media' }).byAlias('File'))?.key
  const home = await make(s.h, type, 'Home', null)
  const page = { key: await make(s.h, type, 'First', home), name: 'First' }
  return { s, cleanup, fileType: fileType as string, page, count: 0 }
}

const at = async (h: Harness, path: string) => {
  const answer = await h.server.fetch(
    new Request(`http://localhost${path}`, { redirect: 'manual' }),
  )
  return [answer.status, answer.headers.get('location')]
}

/** Each media item that has a file has it, and there is no file besides. */
const mediaWhole = async (db: Db, dir: string) => {
  const rows = await db.q
    .selectFrom('node as n')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .innerJoin('content_type as t', 't.node_id', 'c.content_type_id')
    .select('n.text')
    .where('n.node_object_type', '=', ObjectTypes.Media)
    .where('t.alias', '!=', 'Folder')
    .execute()
  const folders = existsSync(dir)
    ? readdirSync(dir).filter(
        (name) => !name.startsWith('.') && readdirSync(join(dir, name)).length,
      )
    : []
  expect(folders.length, `media files: ${folders}; items: ${rows.map((r) => r.text)}`).toBe(
    rows.length,
  )
}

/** The page has one of its two names everywhere, and its old address leads to it. */
const renamed = async (on: Served, to: string, stopped: boolean) => {
  const was = on.page.name
  const [now, before] = await on.s.started(async (h) => [
    await at(h, `/${to.toLowerCase()}`),
    await at(h, `/${was.toLowerCase()}`),
  ])
  if (stopped && now?.[0] === 404) return expect(before).toEqual([200, null])
  expect([now, before]).toEqual([
    [200, null],
    [301, `/${to.toLowerCase()}`],
  ])
  on.page.name = to
}

/** What the database has and what the files have are the same, with nothing left to do. */
const inBoth = async (on: Served, row: (db: Db) => Promise<boolean>, file: () => boolean) => {
  const seen = await on.s.started(async ({ server }) => ({
    row: await row(server.db),
    file: file(),
    noted: (await new UnfinishedWorkRepository(server.db).all()).length,
  }))
  expect(seen).toEqual({ row: seen.row, file: seen.row, noted: 0 })
  return seen.row
}

type Work = (on: Served, afterMs: (most: number) => number) => Promise<void>

const SERVED: Record<string, Work> = {
  async 'a page renamed'(on, afterMs) {
    const to = `Name${++on.count}`
    const stopped = await on.s.killed({
      afterMs: afterMs(250),
      requests: [
        {
          method: 'PUT',
          path: `${V1}/document/${on.page.key}/update-and-publish`,
          body: { ...saved(to), culturesToPublish: [null] },
        },
      ],
    })
    await renamed(on, to, stopped)
  },
  async 'a workspace published'(on, afterMs) {
    const to = `Name${++on.count}`
    const opened = await on.s.h.post(WORKSPACES, { name: to })
    const { key: workspace } = (await opened.json()) as { key: string }
    const edited = await on.s.h.call(`${V1}/document/${on.page.key}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': workspace },
      body: JSON.stringify(saved(to)),
    })
    expect(edited.status).toBe(200)
    const stopped = await on.s.killed({
      afterMs: afterMs(600),
      requests: [{ method: 'POST', path: `${WORKSPACES}/${workspace}/publish`, body: {} }],
    })
    await renamed(on, to, stopped)
  },
  async 'a file uploaded'(on, afterMs) {
    const [id, key] = [crypto.randomUUID(), crypto.randomUUID()]
    const stopped = await on.s.killed({
      afterMs: afterMs(200),
      upload: { id, name: 'menu.pdf', text: '%PDF-1.7' },
      requests: [
        {
          method: 'POST',
          path: `${V1}/media`,
          body: {
            id: key,
            mediaType: { id: on.fileType },
            parent: null,
            values: [
              {
                alias: 'umbracoFile',
                culture: null,
                segment: null,
                value: { temporaryFileId: id },
              },
            ],
            variants: [{ culture: null, segment: null, name: `Menu ${++on.count}` }],
          },
        },
      ],
    })
    const status = await on.s.started(async (h) => (await h.call(`${V1}/media/${key}`)).status)
    expect(stopped ? [200, 404] : [200]).toContain(status)
  },
  async 'media deleted'(on, afterMs) {
    const { key } = await mediaMaker(on.s.h).image(`Picture ${++on.count}`)
    const stopped = await on.s.killed({
      afterMs: afterMs(200),
      requests: [
        { method: 'PUT', path: `${V1}/media/${key}/move-to-recycle-bin` },
        { method: 'DELETE', path: `${V1}/recycle-bin/media` },
      ],
    })
    const status = await on.s.started(async (h) => (await h.call(`${V1}/media/${key}`)).status)
    expect(stopped ? [200, 404] : [404]).toContain(status)
  },
  async 'a definition made'(on, afterMs) {
    const alias = `visitor${++on.count}`
    const stopped = await on.s.killed({
      afterMs: afterMs(300),
      requests: [
        {
          method: 'POST',
          path: `${V1}/member-type`,
          body: {
            ...{ alias, name: alias, icon: 'icon-user', allowedAsRoot: false, isElement: false },
            ...{ variesByCulture: false, variesBySegment: false, collection: null },
            ...{ properties: [], containers: [], compositions: [] },
          },
        },
      ],
    })
    const made = await inBoth(
      on,
      async (db) =>
        (await new ContentTypeRepository(db, { kind: 'member' }).byAlias(alias)) !== undefined,
      () => existsSync(join(on.s.root, 'schema', 'member-types', `${alias}.type.ts`)),
    )
    if (!stopped) expect(made).toBe(true)
  },
  async 'a language added, then deleted'(on, afterMs) {
    const path = `${V1}/language`
    const body = { name: 'Danish', isDefault: false, isMandatory: false, fallbackIsoCode: null }
    const most = afterMs(500)
    await on.s.killed({
      afterMs: most,
      requests: [
        { method: 'POST', path, body: { ...body, isoCode: 'da-DK' } },
        { method: 'DELETE', path: `${path}/da-DK` },
      ],
    })
    const file = join(on.s.root, 'schema', 'languages.ts')
    const there = await inBoth(
      on,
      async (db) => (await new LanguageRepository(db).byIso('da-DK')) !== undefined,
      () => existsSync(file) && readFileSync(file, 'utf8').includes('da-DK'),
    )
    if (there) await on.s.h.call(`${path}/da-DK`, { method: 'DELETE' })
  },
  async 'a background job'(on, afterMs) {
    const { key } = await mediaMaker(on.s.h).image(`Picture ${++on.count}`)
    await on.s.killed({
      afterMs: afterMs(150),
      job: { name: MEDIA_JOBS.delete, payload: { key, fromBin: false, by: { name: 'test' } } },
    })
    const left = await on.s.started(async (h) => {
      const { db } = h.server
      await db.q
        .updateTable('job')
        .set({ claimed_at: '1970-01-01 00:00:00' as never })
        .where('state', '=', 'running')
        .execute()
      await h.server.backgroundJobs.runDue()
      const jobs = await db.q.selectFrom('job').select(['state', 'last_error']).execute()
      const unfinished = jobs.filter(({ state }) => state !== 'succeeded')
      return [unfinished, (await h.call(`${V1}/media/${key}`)).status]
    })
    const queued = await on.s.inDb((db) =>
      db.q.selectFrom('job').select('id').where('payload', 'like', `%${key}%`).execute(),
    )
    expect(left).toEqual([[], queued.length > 0 ? 404 : 200])
  },
}

let theirs: Awaited<ReturnType<typeof otherSite>> | undefined
const kept: Cleanup = []

/** The file a site is replaced by, made once for all of them. */
async function replaced(afterMs: (most: number) => number) {
  theirs ??= await otherSite(kept, '1.0.0', 'harbour.txt')
  const cleanup: Cleanup = []
  try {
    const s = await stoppable(cleanup, false, BULLETIN, {
      trustedKeys: [{ name: 'Other', publicKey: theirs.key }],
    })
    await bulletinLive(s.h.server.db, s.h.server.config, false)
    const bundle = join(s.folder, 'unpacked')
    mkdirSync(bundle)
    await extractTarball(theirs.file, bundle)
    const look = () => siteOf({ dir: s.root, inDb: s.inDb })
    const before = await look()
    const stopped = await s.killed({
      afterMs: afterMs(2_500),
      install: { bundle, installTemplates: true, backupTaken: true, replace: 'replace' },
    })
    await s.started(async () => null)
    const after = await look()
    if (!stopped || after.types.includes('article')) {
      expect(after.files).toContain('components/content-types/article.type.ts')
      expect(after.here).toEqual([['Their front page', true]])
    } else expect(after).toEqual(before)
    await s.inDb((db) => mediaWhole(db, s.config.mediaDir))
  } finally {
    while (cleanup.length > 0) await cleanup.pop()?.()
  }
}

let folder: { s: Site; backup: string } | undefined

/** `crombolo restore` killed, then run again where it says to. */
async function restored(afterMs: (most: number) => number) {
  if (!folder) {
    const s = await site()
    changedLive(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
    changedLive(s, 'content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Home')
    folder = { s, backup: s.json<{ name: string }>('backup').name }
  }
  const { s, backup } = folder
  const title = () => JSON.stringify(s.json('content', 'show', '/Home'))
  changedLive(s, 'content', 'update', '/Home', '--set', 'title=Closed')
  const child = Bun.spawn(
    [
      process.execPath,
      join(import.meta.dir, '..', 'support', 'stops-command.ts'),
      ...['restore:step', '99', 'restore', backup, '--yes'],
    ],
    { cwd: s.dir, env: s.env, stdout: 'ignore', stderr: 'ignore' },
  )
  setTimeout(() => child.kill('SIGKILL'), afterMs(3_500))
  await child.exited
  const seen = s.run('content', 'show', '/Home')
  if (seen.code === 0)
    return expect(title()).toMatch(child.signalCode ? /"Home"|"Closed"/ : /"Home"/)
  expect(`${seen.out}${seen.err}`).toContain(`crombolo restore ${backup}`)
  ok(s, 'restore', backup, '--yes')
  expect(title()).toContain('"Home"')
}

afterAll(async () => {
  while (kept.length > 0) await kept.pop()?.()
  await removeSites()
})

test(`servers stopped at any moment (${dialectUnderTest}, story 952)`, async () => {
  const names = [
    ...Object.keys(SERVED),
    'a site replaced',
    ...(dialectUnderTest === 'sqlite' || postgresTools ? ['a restore'] : []),
  ]
  const faults: string[] = []
  let on: Served | undefined
  let tried = 0
  for (let n = 0; n < COUNT && Date.now() < UNTIL && faults.length < MOST; n++) {
    const seed = FIRST + n * STEP
    const next = random(seed)
    const name = names[Math.floor(next() * names.length)] as string
    let ms = 0
    const afterMs = (most: number) => {
      ms = Math.round(next() * most)
      return ms
    }
    try {
      const work = SERVED[name]
      if (work) {
        on ??= await served()
        await work(on, afterMs)
        const { s } = on
        await s.inDb((db) => mediaWhole(db, s.config.mediaDir))
        // The server beside it takes no writes once another has started with the version this raised.
        if (name === 'a definition made') {
          while (on.cleanup.length > 0) await on.cleanup.pop()?.()
          on = undefined
        }
      } else {
        // On Postgres the site that is replaced takes the place of this one in the database.
        while (on && on.cleanup.length > 0) await on.cleanup.pop()?.()
        on = undefined
        await (name === 'a restore' ? restored : replaced)(afterMs)
      }
    } catch (error) {
      foundAt('stops', seed)
      const said = SEEDS_ONLY
        ? `seed ${seed}`
        : `seed ${seed}, ${name} killed after ${ms} ms: ${(error as Error).message}`
      console.log(`FOUND ${said}\n`)
      faults.push(said)
      // What comes next begins on a site that is whole.
      while (on && on.cleanup.length > 0) await on.cleanup.pop()?.()
      on = undefined
      folder = undefined
    }
    tried++
  }
  while (on && on.cleanup.length > 0) await on.cleanup.pop()?.()
  console.log(`${tried} stops from seed ${FIRST}${STEP === 1 ? '' : `, every ${STEP}`}`)
  expect(faults.join('\n\n')).toBe('')
}, 5_400_000)
