/**
 * Story 607: a change of many pages is exported, staged, previewed and merged with its pages
 * read in sets, so what a job sends the database grows with each page only by saving it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { normaliseUuid } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository, ReadAhead } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { orCutOff } from '../packages/cli/src/support/work-site.ts'
import { movesChange } from '../packages/server/src/change-requests.ts'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer } from './support/harness.ts'
import { countingQueries } from './support/query-count.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const PAGE_TS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}, 30_000)

const keyOf = (n: number) => `6b2f1f0e-3c1d-4a8e-9f00-${String(n).padStart(12, '0')}`

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'large-change-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    config: {
      // Its events are left for a worker, so none is sent while a job is counted.
      runJobs: false,
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      publicDir: join(root, 'public'),
      schemaWritable: true,
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(h)
  const db = h.server.db
  const contentTypeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const docs = (workspace?: number) =>
    new DocumentRepository(db, { nodeState: h.server.schema.nodeState, workspace })
  const input = (n: number, title: string, parentKey: string | null = null) => ({
    key: keyOf(n),
    contentTypeKey,
    parentKey,
    variants: [{ culture: null, segment: null, name: `Page ${n}` }],
    values: [{ alias: 'title', culture: null, segment: null, value: title }],
  })
  const remote = async (path: string, init: RequestInit = {}, status = 200) => {
    const response = await h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const opened = async (name: string) => {
    const made = await h.call(WORKSPACES, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    const { key } = (await made.json()) as { key: string }
    const row = await db.q
      .selectFrom('workspace')
      .select('id')
      .where('key', '=', normaliseUuid(key))
      .executeTakeFirstOrThrow()
    return { key, id: Number(row.id) }
  }
  const merge = (key: string) =>
    h.call(`${WORKSPACES}/${key}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accept: [] }),
    })
  const merged = async (key: string) => {
    const response = await merge(key)
    expect(response.status, await response.clone().text()).toBe(200)
  }
  const stage = async (bundle: Response, status = 200) => {
    const answered = await remote(
      'changes?stage=true',
      {
        method: 'PUT',
        body: await bundle.clone().arrayBuffer(),
        headers: {
          'crombolo-sha256': bundle.headers.get('crombolo-sha256') as string,
          'content-type': 'application/gzip',
        },
      },
      status,
    )
    return (await answered.json()) as { workspace: string; conflicts: Array<{ says: string }> }
  }
  const latest = async () => {
    const { items } = (await (await remote('changes')).json()) as { items: Array<{ id: string }> }
    return `changes/${items[0]?.id}/bundle`
  }
  return { h, db, docs, input, remote, opened, merge, merged, stage, latest }
}

type Site = Awaited<ReturnType<typeof site>>

/** A workspace that makes `n` pages, or with `again` edits the ones made. */
async function written(s: Site, n: number, title: string, again = false) {
  const workspace = await s.opened(title)
  const docs = s.docs(workspace.id)
  for (let i = 0; i < n; i++) {
    if (again) await docs.update(s.input(i, title))
    else await docs.create(s.input(i, title))
    await docs.publish(keyOf(i), null)
  }
  return workspace.key
}

const JOBS = ['export', 'open', 'stage', 'preview', 'merge'] as const
type Counts = Record<`${(typeof JOBS)[number]} ${'made' | 'edited'}`, number>

/** What each job sends for a change that makes `n` pages, and one that edits them. */
async function counted(n: number): Promise<Counts> {
  const counts = {} as Counts
  const count = async <T>(job: keyof Counts, s: Site, work: () => Promise<T>): Promise<T> => {
    const { result, count } = await countingQueries(s.db, work)
    counts[job] = count.reads + count.writes
    expect(counts[job], job).toBeGreaterThan(0)
    // Each set of staged pages is a transaction, which asks whether this node may write.
    if (job.startsWith('stage'))
      expect(
        [...count.statements].reduce(
          (sum, [sql, n]) => sum + (/"schema_state"/.test(sql) ? n : 0),
          0,
        ),
      ).toBeGreaterThanOrEqual(1)
    return result
  }
  const source = await site()
  const bundles = {} as Record<'made' | 'edited', Response>
  for (const kind of ['made', 'edited'] as const) {
    const key = await written(source, n, kind, kind === 'edited')
    await count(`open ${kind}`, source, () => source.remote(`workspaces/${key}/change`))
    await source.merged(key)
    const path = await source.latest()
    bundles[kind] = await count(`export ${kind}`, source, () => source.remote(path))
  }
  open.splice(open.indexOf(source.h), 1)
  await source.h.db.close()

  const target = await site()
  for (const kind of ['made', 'edited'] as const) {
    const { workspace, conflicts } = await count(`stage ${kind}`, target, () =>
      target.stage(bundles[kind]),
    )
    expect(conflicts).toEqual([])
    await count(`preview ${kind}`, target, () =>
      target.h.call(`${WORKSPACES}/${workspace}/publish`),
    )
    await count(`merge ${kind}`, target, () => target.merged(workspace))
    for (let i = 0; i < n; i++) {
      const page = await target.docs().byKey(keyOf(i))
      expect([page?.published, page?.edited, page?.values[0]?.value]).toEqual([true, false, kind])
    }
  }
  return counts
}

describe(`a change of many pages (${dialectUnderTest})`, () => {
  test('what each job sends the database grows only by saving each page', async () => {
    const few = await counted(5)
    const many = await counted(25)
    const each = Object.fromEntries(
      Object.entries(many).map(([job, n]) => [job, (n - few[job as keyof Counts]) / 20]),
    )
    for (const kind of ['made', 'edited']) {
      for (const job of ['export', 'open', 'preview'])
        expect(each[`${job} ${kind}`], `${job} ${kind}`).toBe(0)
      expect(each[`stage ${kind}`], `stage ${kind}`).toBeLessThanOrEqual(0)
      expect(each[`merge ${kind}`], `merge ${kind}`).toBeLessThanOrEqual(0)
    }
  }, 120_000)

  test('pages read in a set are what each is read alone, in Main and in a workspace', async () => {
    const s = await site()
    await s.merged(await written(s, 6, 'made'))
    await s.docs().unpublish(keyOf(1), null)
    await s.docs().update(s.input(2, 'a later draft'))
    const workspace = await s.opened('Edits')
    const inside = s.docs(workspace.id)
    await inside.update(s.input(3, 'there'))
    await inside.create(s.input(9, 'made there', keyOf(3)))
    for (const docs of [s.docs(), inside]) {
      const pages = new ReadAhead()
      const keys = [0, 1, 2, 3, 4, 5, 9].map(keyOf)
      pages.expect('key', keys)
      const reader = docs.reading({ pages })
      for (const key of keys) {
        expect(await reader.byKey(key)).toEqual(await docs.byKey(key))
        expect(await reader.eventMarkers(key)).toEqual(await docs.eventMarkers(key))
      }
    }
  }, 30_000)

  test('a merge records each page as it was done, in order', async () => {
    const s = await site()
    await s.merged(await written(s, 4, 'made'))
    const events = await s.db.q
      .selectFrom('content_event')
      .select(['kind', 'entity_key', 'occurred_at', 'facts'])
      .where('entity_type', '=', 'Document')
      .execute()
    const inOrder = [...events].sort((a, b) =>
      String(a.occurred_at) < String(b.occurred_at) ? -1 : 0,
    )
    const of = (kind: string) =>
      inOrder.filter((e) => e.kind === kind).map((e) => normaliseUuid(String(e.entity_key)))
    const keys = [0, 1, 2, 3].map(keyOf)
    expect(of('created').toSorted()).toEqual(keys)
    expect(of('published').toSorted()).toEqual(keys)
    const audit = await s.db.q
      .selectFrom('audit_entry')
      .select(['action', 'entity_key', 'entity_name'])
      .where('entity_key', 'in', keys)
      .orderBy('id')
      .execute()
    const said = audit.map((a) => `${normaliseUuid(String(a.entity_key))} ${a.action}`).slice(-8)
    for (let i = 0; i < 8; i += 2)
      expect(said[i]?.split(' ')[0]).toBe(said[i + 1]?.split(' ')[0] as string)
    expect(new Set(audit.map((a) => a.entity_name))).toEqual(
      new Set([0, 1, 2, 3].map((n) => `Page ${n}`)),
    )
  }, 30_000)

  test('a merge that fails at its end leaves Main, its records and the workspace as they were', async () => {
    const s = await site()
    await s.merged(await written(s, 3, 'made'))
    const key = await written(s, 3, 'edited', true)
    const rows = async () => {
      const out: Record<string, unknown> = {}
      for (const table of [
        'content_version',
        'property_value',
        'document',
        'workspace_document',
        'content_event',
        'cache_instruction',
        'content_transfer_change',
      ] as const)
        out[table] = (
          await s.db.q
            .selectFrom(table as 'document')
            .select((eb) => eb.fn.countAll().as('n'))
            .executeTakeFirst()
        )?.n
      return { ...out, pages: await Promise.all([0, 1, 2].map((n) => s.docs().byKey(keyOf(n)))) }
    }
    const before = await rows()
    let failed = false
    const merging = countingQueries(s.db, () => s.merge(key), {
      sending(sql) {
        if (failed || !sql.includes('insert into "content_transfer_change"')) return
        failed = true
        throw new Error('the connection was lost')
      },
    })
    expectServerError('the connection was lost')
    await expect(merging).rejects.toThrow('the connection was lost')
    expect(await rows()).toEqual(before)
    await s.merged(key)
    expect((await s.docs().byKey(keyOf(2)))?.values[0]?.value).toBe('edited')
  }, 30_000)

  test('a staged page under one that is down goes live with its workspace, seen once that one is', async () => {
    const source = await site()
    await source.merged(await written(source, 1, 'made'))
    const workspace = await source.opened('A child')
    await source.docs(workspace.id).create(source.input(7, 'child', keyOf(0)))
    await source.merged(workspace.key)
    const bundle = await source.remote(await source.latest())
    open.splice(open.indexOf(source.h), 1)
    await source.h.db.close()

    const target = await site()
    await target.docs().create(target.input(0, 'never published'))
    const staged = await target.stage(bundle)
    expect(staged.conflicts).toEqual([])
    const row = await target.db.q
      .selectFrom('workspace')
      .select('id')
      .where('key', '=', normaliseUuid(staged.workspace))
      .executeTakeFirstOrThrow()
    const there = target.docs(Number(row.id))
    expect((await there.byKey(keyOf(7)))?.values[0]?.value).toBe('child')
    expect((await there.workspaceLiveness(keyOf(7)))?.live).toBe(true)
  }, 30_000)

  test('only a request that moves a change may go 30 seconds without an answer', async () => {
    const s = await site()
    const serve = s.h.server.serveOptions.fetch as unknown as (
      request: Request,
      server: { requestIP(): null; timeout(request: Request, seconds: number): void },
    ) => Promise<Response>
    const remote = `${REMOTE_API_PATH}/environments/production`
    const plugin = `${BACKOFFICE}/crombolo/api`
    const id = keyOf(1)
    const given = async (method: string, path: string) => {
      const set: number[] = []
      await serve(new Request(`${ORIGIN}${path}`, { method }), {
        requestIP: () => null,
        timeout: (_, seconds) => set.push(seconds),
      })
      return set
    }
    for (const root of [remote, plugin])
      for (const [method, path] of [
        ['GET', `changes/${id}/bundle`],
        ['GET', `workspaces/${id}/change`],
        ['GET', `workspaces/${id}/publish`],
        ['POST', `workspaces/${id}/publish`],
        ['POST', 'workspaces/publish'],
        ['PUT', 'changes'],
        ['PUT', 'changes/from-site'],
      ] as const)
        expect(await given(method, `${root}/${path}`), `${method} ${path}`).toEqual([30])
    for (const [method, path] of [
      ['GET', `${remote}/changes`],
      ['GET', `${plugin}/workspaces`],
      ['POST', `${plugin}/workspaces/${id}/update`],
      ['GET', `/changes/${id}/bundle`],
      ['GET', '/'],
    ] as const)
      expect(await given(method, path), `${method} ${path}`).toEqual([])
    expect(movesChange('DELETE', `${plugin}/changes`, [plugin])).toBe(false)
  }, 30_000)
})

describe('a command cut off while a site stages or merges', () => {
  const dropped = () => Promise.reject(Object.assign(new Error('closed'), { code: 'ECONNRESET' }))
  const asked = (method: string, path: string, send: () => Promise<Response>) =>
    orCutOff(method, path, 'riverside › production', ' --profile riverside', send).then(
      (response) => response.status,
      (error) => error as Error & { kind?: string; hint?: string },
    )

  test('says it may still be running, and how to see', async () => {
    const merge = await asked('POST', 'workspaces/1/publish', dropped)
    expect(merge).toMatchObject({
      kind: 'timeout',
      message: expect.stringContaining('It may still be publishing there'),
      hint: expect.stringContaining('crombolo changes --profile riverside'),
    })
    const stage = await asked(
      'PUT',
      'changes?stage=true',
      async () => new Response('', { status: 504 }),
    )
    expect(stage).toMatchObject({
      kind: 'timeout',
      hint: expect.stringContaining('crombolo workspace list --profile riverside'),
    })
  })

  test('a request that changes nothing fails as it did, and an answer is passed on', async () => {
    expect(await asked('GET', 'workspaces/1/publish', dropped)).toMatchObject({
      code: 'ECONNRESET',
    })
    expect(
      await asked('POST', 'workspaces/publish', async () => new Response('', { status: 409 })),
    ).toBe(409)
  })
})
