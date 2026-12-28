/**
 * Story 311: an extension runs in a Deno process of its own, holding nothing it
 * was not granted. One test per threat the process answers
 * (docs/extension-threat-model.md, "What process isolation does"): secrets (T1),
 * the database (T2), outbound requests (T7), another extension's data (T11) and
 * a broken or hostile extension stopping the site (T14). Story 459: one declaring
 * headless work is left off, saying so.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { discoverBundles } from '@crombolo/backoffice-host'
import { extensionSqlProblem } from '@crombolo/server'
import { ExtensionProcess } from '../packages/server/src/extension-process.ts'
import { expectServerError } from './support/answers.ts'
import { siteDeclaring } from './support/bundles.ts'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

/** An extension that tries, on request, each thing it should not be able to do. */
const PROBE = `import { defineBundleTables, route } from '@crombolo/extension'

const attempt = async (fn) => {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    return { ok: false, error: error?.name ?? String(error) }
  }
}
const answer = (fn) => async (request, context) => Response.json(await attempt(() => fn(request, context)))
const raw = (db, text) =>
  db.executeQuery({ query: { kind: 'RawNode', sqlFragments: [text], parameters: [] }, sql: text, parameters: [], queryId: { queryId: 'probe' } })

export function probe() {
  return {
    id: 'probe',
    section: 'settings',
    capabilities: ['fetch', 'log', 'files'],
    tables: defineBundleTables('probe', [
      {
        name: 'notes',
        release: '1.0.0',
        up: (s) => s.createTable('note', { id: s.uuid().primaryKey(), text: s.text() }),
      },
    ]),
    routes: [
      route('env', { GET: answer(() => Deno.env.toObject()) }, { audience: 'backoffice' }),
      route('read', { GET: answer((_r, { url }) => Deno.readTextFileSync(url.searchParams.get('path'))) }, { audience: 'backoffice' }),
      route('fetch', { GET: answer(async (_r, { url }) => (await fetch(url.searchParams.get('to'))).status) }, { audience: 'backoffice' }),
      route('host-fetch', { GET: answer(async (_r, { url, bundle }) => (await bundle.fetch.fetch(url.searchParams.get('to'))).status) }, { audience: 'backoffice' }),
      route('connect', { GET: answer(async () => (await Deno.connect({ hostname: '127.0.0.1', port: 5432 })).close()) }, { audience: 'backoffice' }),
      route('run', { GET: answer(() => new Deno.Command('/bin/sh', { args: ['-c', 'true'] }).outputSync().code) }, { audience: 'backoffice' }),
      route('ffi', { GET: answer(() => Deno.dlopen('libc.so.6', {})) }, { audience: 'backoffice' }),
      route('pid', { GET: () => Response.json({ pid: Deno.pid }) }, { audience: 'backoffice' }),
      route('eval', { GET: answer(() => globalThis['ev' + 'al']('1 + 1')) }, { audience: 'backoffice' }),
      route('function', { GET: answer(() => new Function('return 2')()) }, { audience: 'backoffice' }),
      route('write', { GET: answer((_r, { url }) => Deno.writeTextFileSync(url.searchParams.get('path'), 'export default 1')) }, { audience: 'backoffice' }),
      route('files', {
        GET: answer(async (_r, { bundle }) => {
          await bundle.files.write('notes/today.json', JSON.stringify({ seen: 1 }))
          const read = new TextDecoder().decode(await bundle.files.read('notes/today.json'))
          const outside = await bundle.files.write('../escape.js', 'x').then(() => 'written', () => 'refused')
          return { read, list: await bundle.files.list(), outside }
        }),
      }, { audience: 'backoffice' }),
      route('throw', { GET: () => { throw new Error('boom') } }, { audience: 'backoffice' }),
      route('hang', { GET: () => { for (;;) {} } }, { audience: 'backoffice' }),
      route('exit', { GET: () => Deno.exit(1) }, { audience: 'backoffice' }),
      route('notes', {
        POST: answer(async (request, { bundle }) => {
          const { text } = await request.json()
          await bundle.database.insertInto('note').values({ id: crypto.randomUUID(), text }).execute()
          return (await bundle.database.selectFrom('note').select('text').execute()).map((row) => row.text)
        }),
      }, { audience: 'backoffice' }),
      route('theirs', { GET: answer((_r, { bundle }) => bundle.database.selectFrom('user').selectAll().execute()) }, { audience: 'backoffice' }),
      route('attach', { GET: answer((_r, { url, bundle }) => raw(bundle.database, url.searchParams.get('sql'))) }, { audience: 'backoffice' }),
    ],
  }
}
`

async function probeSite() {
  const dir = siteDeclaring('extension-isolation', {
    '@acme/probe': {
      json: {
        exports: './index.js',
        crombolo: {
          id: 'probe',
          name: 'Probe',
          server: 'probe',
          migrations: 'compatible',
          permissions: {
            'data.tables': 'Keeps its own',
            'http.outbound': {
              reason: 'Calls its own service',
              origins: ['https://api.acme.test'],
            },
          },
        },
      },
      files: { 'index.js': PROBE },
    },
  })
  writeFileSync(join(dir, '.env'), 'CROMBOLO_SECRET_KEY=not-for-extensions\n')
  writeFileSync(join(dir, 'crombolo.config.ts'), 'export default {}\n')
  writeFileSync(join(dir, 'site.sqlite'), 'SQLite format 3\0')
  const h = await signedInServer({
    config: {
      siteDir: dir,
      componentsDir: join(dir, 'components'),
      extensions: {
        probe: {
          grant: ['data.tables', 'http.outbound'],
          origins: ['https://api.acme.test'],
          timeoutMs: 2000,
        },
      },
    },
  })
  open.push(h)
  const get = async (path: string) => {
    const response = await h.call(`${BACKOFFICE}/crombolo/api/bundle/probe/${path}`)
    return {
      status: response.status,
      body: (await response.json().catch(() => undefined)) as never,
    }
  }
  return { h, dir, get }
}

type Attempt = { ok: boolean; value?: unknown; error?: string }

describe('an extension in its own process', () => {
  test('T1: has no environment, and cannot read the site’s .env, database or config', async () => {
    const { dir, get } = await probeSite()
    expect(((await get('env')).body as Attempt).error).toBe('NotCapable')
    for (const file of ['.env', 'site.sqlite', 'crombolo.config.ts']) {
      const read = (await get(`read?path=${encodeURIComponent(join(dir, file))}`)).body as Attempt
      expect(read, file).toEqual({ ok: false, error: 'NotCapable' })
    }
  }, 60_000)

  test('T7: reaches only the origins it declared, and opens no raw connection', async () => {
    const { get } = await probeSite()
    for (const to of ['https://example.com/', 'http://10.0.0.1/', 'http://127.0.0.1:8080/'])
      expect(((await get(`fetch?to=${encodeURIComponent(to)}`)).body as Attempt).error, to).toBe(
        'NotCapable',
      )
    expect(
      ((await get(`host-fetch?to=${encodeURIComponent('http://127.0.0.1:8080/')}`)).body as Attempt)
        .ok,
    ).toBe(false)
    expect(((await get('connect')).body as Attempt).error).toBe('NotCapable')
  }, 60_000)

  test('story 435: runs no code from text, writes nowhere, and keeps its files through the host', async () => {
    const { dir, get } = await probeSite()
    expect(((await get('eval')).body as Attempt).ok).toBe(false)
    expect(((await get('function')).body as Attempt).ok).toBe(false)
    const data = join(dir, '.crombolo', 'extensions', 'probe', 'data', 'fetched.js')
    expect(((await get(`write?path=${encodeURIComponent(data)}`)).body as Attempt).error).toBe(
      'NotCapable',
    )
    expect(((await get('files')).body as Attempt).value).toEqual({
      read: '{"seen":1}',
      list: ['notes/today.json'],
      outside: 'refused',
    })
  }, 60_000)

  test('cannot run a program or load native code', async () => {
    const { get } = await probeSite()
    expect(((await get('run')).body as Attempt).error).toBe('NotCapable')
    expect(((await get('ffi')).body as Attempt).error).toBe('NotCapable')
  }, 60_000)

  test('T2, T11: reaches its own tables through the CMS, and no others; ATTACH is refused', async () => {
    const { h, get } = await probeSite()
    const added = await h.post(`${BACKOFFICE}/crombolo/api/bundle/probe/notes`, { text: 'hello' })
    expect(await added.json()).toEqual({ ok: true, value: ['hello'] })
    expect(((await get('theirs')).body as Attempt).ok).toBe(false)
    const attach = (
      await get(`attach?sql=${encodeURIComponent("ATTACH DATABASE 'crombolo.sqlite' AS site")}`)
    ).body as Attempt
    expect(attach.ok).toBe(false)
  }, 60_000)

  test('T14: one that throws, hangs or exits fails its call, the site keeps serving, and it is started again', async () => {
    const { h, get } = await probeSite()
    expectServerError('probe/throw was')
    expectServerError('probe/exit was')
    expectServerError(/probe\/(hang|pid) was/)
    expect((await get('throw')).status).toBe(500)
    const before = ((await get('pid')).body as { pid: number }).pid

    expect((await get('exit')).status).toBe(500)
    expect((await h.call('/health')).status).toBeLessThan(500)
    const restarted = ((await get('pid')).body as { pid: number }).pid
    expect(restarted).not.toBe(before)

    expect((await get('hang')).status).toBe(500)
    expect((await h.call('/health')).status).toBeLessThan(500)
    // The hung process is stopped and a new one answers, after its back-off.
    let after: number | undefined
    for (let i = 0; i < 20 && !after; i++) {
      const answered = await get('pid')
      if (answered.status === 200) after = (answered.body as { pid: number }).pid
      else await Bun.sleep(500)
    }
    expect(after).toBeDefined()
    expect(after).not.toBe(restarted)
  }, 90_000)
})

describe('an extension that cannot run apart from the CMS', () => {
  test('is left off, saying why, and the site starts without it', async () => {
    const dir = siteDeclaring('extension-isolation-off', {
      '@acme/bunny': {
        json: { exports: './index.js', crombolo: { id: 'bunny', name: 'Bunny', server: 'bunny' } },
        files: {
          'index.js': `export function bunny() { Bun.file('x'); return { id: 'bunny', section: 'settings', capabilities: [] } }\n`,
        },
      },
      '@acme/chain': {
        json: { exports: './index.js', crombolo: { id: 'chain', name: 'Chain', server: 'chain' } },
        files: {
          'index.js': `export function chain() { return { id: 'chain', section: 'settings', capabilities: [], middleware: () => undefined } }\n`,
        },
      },
      // Story 459: public routes with nowhere of their own to answer.
      '@acme/rootless': {
        json: {
          exports: './index.js',
          crombolo: {
            id: 'rootless',
            name: 'Rootless',
            server: 'rootless',
            permissions: { 'routes.public': 'Answers on the site' },
          },
        },
        files: {
          'index.js': `export function rootless() { return { id: 'rootless', section: 'settings', capabilities: [] } }\n`,
        },
      },
      // Story 459: work with nobody behind it is refused by name.
      '@acme/sweeper': {
        json: {
          exports: './index.js',
          crombolo: { id: 'sweeper', name: 'Sweeper', server: 'sweeper' },
        },
        files: {
          'index.js': `export function sweeper() { return { id: 'sweeper', section: 'settings', capabilities: [], jobs: { sweep() {} }, schedules: [{ job: 'sweep', cron: '0 * * * *' }], events: { 'Crombolo.ContentPublished': () => {} } } }\n`,
        },
      },
    })
    const h = await signedInServer({
      config: {
        siteDir: dir,
        componentsDir: join(dir, 'components'),
        extensions: {
          bunny: { grant: [] },
          chain: { grant: [] },
          sweeper: { grant: [] },
          rootless: { grant: ['routes.public'] },
        },
      },
    })
    open.push(h)
    const listed = (await (
      await h.call(`${BACKOFFICE}/crombolo/api/bundles/installed`)
    ).json()) as {
      items: { id: string; couldNotStart?: string }[]
    }
    const reason = (id: string) => listed.items.find((item) => item.id === id)?.couldNotStart
    expect(reason('bunny')).toContain('Bun is not defined')
    expect(reason('chain')).toContain('middleware')
    expect(reason('sweeper')).toContain(
      'it declares jobs (sweep), schedules, content event handlers (Crombolo.ContentPublished)',
    )
    expect(reason('sweeper')).toContain('no longer runs work with nobody behind it')
    expect(reason('rootless')).toContain(
      'it answers routes on the site ("routes.public") and declares no "crombolo.root"',
    )
  }, 60_000)

  // The stand-in is a shell script, which Windows cannot run as a program.
  test.skipIf(process.platform === 'win32')(
    'a process gone before its first message is reported by what it wrote, not by the write',
    async () => {
      // A stand-in for Deno that closes its input and exits at once, as one that dies loading
      // does on a busy machine: the CMS's first write meets a process that has gone.
      const dir = siteDeclaring('extension-isolation-gone', {
        '@acme/gone': {
          json: { exports: './index.js', crombolo: { id: 'gone', name: 'Gone', server: 'gone' } },
          files: {
            'index.js': `export function gone() { return { id: 'gone', section: 'settings', capabilities: [] } }\n`,
          },
        },
      })
      const standIn = join(dir, 'deno-that-dies.sh')
      writeFileSync(standIn, "#!/bin/sh\nexec 0<&-\necho 'broken while it loads' >&2\nexit 3\n")
      chmodSync(standIn, 0o755)
      const [pkg] = discoverBundles(dir).bundles
      const before = Bun.env.CROMBOLO_DENO
      Bun.env.CROMBOLO_DENO = standIn
      const warnings: string[] = []
      const process = new ExtensionProcess({
        pkg: pkg as never,
        siteDir: dir,
        home: join(dir, '.crombolo', 'extensions', 'gone'),
        settings: {},
        dialect: 'sqlite',
        origins: [],
        log: { info() {}, warn: (message: string) => warnings.push(message), error() {} },
      })
      try {
        const failed = await process.start().then(
          () => undefined,
          (error: unknown) => (error instanceof Error ? error.message : String(error)),
        )
        expect(failed).toContain('broken while it loads')
        expect(failed).not.toMatch(/EPIPE|broken pipe/i)
      } finally {
        if (before === undefined) delete Bun.env.CROMBOLO_DENO
        else Bun.env.CROMBOLO_DENO = before
        await process.stop()
      }
    },
    60_000,
  )

  test('story 699: unused, its process is stopped to save memory, and its next call starts it', async () => {
    const dir = siteDeclaring('extension-isolation-rests', {
      '@acme/rests': {
        json: { exports: './index.js', crombolo: { id: 'rests', name: 'Rests', server: 'rests' } },
        files: {
          'index.js': `export function rests() { return { id: 'rests', section: 'settings', capabilities: [] } }\n`,
        },
      },
    })
    const [pkg] = discoverBundles(dir).bundles
    const process = new ExtensionProcess({
      pkg: pkg as never,
      siteDir: dir,
      home: join(dir, '.crombolo', 'extensions', 'rests'),
      settings: {},
      dialect: 'sqlite',
      origins: [],
      log: { info() {}, warn() {}, error() {} },
    })
    try {
      expect(process.pid).toBeUndefined()
      expect(await process.rest(0)).toBe(false)
      await process.start()
      expect(process.pid).toBeNumber()
      expect(await process.rest(60_000)).toBe(false)
      expect(await process.rest(0)).toBe(true)
      expect(process.pid).toBeUndefined()
      await process.start()
      expect(process.pid).toBeNumber()
    } finally {
      await process.stop()
    }
  }, 60_000)

  // Windows has no asking: a process there is ended outright.
  test.skipIf(process.platform === 'win32')(
    'story 818: one that ignores being asked to end is killed, whether or not it was asked just before',
    async () => {
      const dir = siteDeclaring('extension-isolation-stubborn', {
        '@acme/stubborn': {
          json: {
            exports: './index.js',
            crombolo: { id: 'stubborn', name: 'Stubborn', server: 'stubborn' },
          },
          files: {
            'index.js': `Deno.addSignalListener('SIGTERM', () => {})\nexport function stubborn() { return { id: 'stubborn', section: 'settings', capabilities: [] } }\n`,
          },
        },
      })
      const [pkg] = discoverBundles(dir).bundles
      const extension = new ExtensionProcess({
        pkg: pkg as never,
        siteDir: dir,
        home: join(dir, '.crombolo', 'extensions', 'stubborn'),
        settings: {},
        dialect: 'sqlite',
        origins: [],
        log: { info() {}, warn() {}, error() {} },
      })
      const alive = (pid: number) => {
        try {
          process.kill(pid, 0)
          return true
        } catch {
          return false
        }
      }
      await extension.start()
      const pid = extension.pid as number
      const resting = extension.rest(0)
      expect(extension.pid).toBeUndefined()
      expect(alive(pid)).toBe(true)
      const asked = Date.now()
      await extension.stop()
      const took = Date.now() - asked
      expect(alive(pid)).toBe(false)
      expect(took).toBeGreaterThan(1_500)
      expect(took).toBeLessThan(3_500)
      expect(await resting).toBe(true)
      await extension.stop()
    },
    60_000,
  )

  test('one that dies as its code loads is reported in its own words, not as a broken pipe', async () => {
    // It throws before it reads its first message, so the CMS's write to it may fail: that
    // failure is not the reason, and must not hide what the extension wrote on its way out.
    const dir = siteDeclaring('extension-isolation-dies', {
      '@acme/early': {
        json: { exports: './index.js', crombolo: { id: 'early', name: 'Early', server: 'early' } },
        files: {
          'index.js': `throw new Error('broken while it loads')\nexport function early() { return { id: 'early', section: 'settings', capabilities: [] } }\n`,
        },
      },
    })
    const h = await signedInServer({
      config: {
        siteDir: dir,
        componentsDir: join(dir, 'components'),
        extensions: { early: { grant: [] } },
      },
    })
    open.push(h)
    const listed = (await (
      await h.call(`${BACKOFFICE}/crombolo/api/bundles/installed`)
    ).json()) as {
      items: { id: string; couldNotStart?: string }[]
    }
    const reason = listed.items.find((item) => item.id === 'early')?.couldNotStart
    expect(reason).toContain('broken while it loads')
    expect(reason).not.toMatch(/EPIPE|broken pipe|closed/i)
  }, 60_000)
})

describe('what the CMS runs of an extension’s queries', () => {
  test('one statement that reads or writes rows', () => {
    expect(extensionSqlProblem('select * from "note" where "id" = ?', 'sqlite')).toBeUndefined()
    expect(
      extensionSqlProblem('insert into "note" ("text") values ($1)', 'postgres'),
    ).toBeUndefined()
    expect(extensionSqlProblem("select 'ATTACH; RESET ROLE' as t", 'sqlite')).toBeUndefined()
  })

  test('not ATTACH, PRAGMA, a role change, set_config, or two statements', () => {
    for (const sql of [
      "ATTACH DATABASE 'x' AS y",
      'PRAGMA table_info(user)',
      'RESET ROLE',
      'SET ROLE crombolo',
      "select set_config('role', 'crombolo', true)",
      'select 1; drop table note',
      'DO $$ BEGIN RESET ROLE; END $$',
      '/* hi */ attach database $1 as y',
    ])
      expect(extensionSqlProblem(sql, 'postgres'), sql).toBeDefined()
  })
})
