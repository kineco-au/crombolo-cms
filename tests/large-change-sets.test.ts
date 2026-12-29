/**
 * Story 615: a change's pages are saved in sets, staged and merged. The queries grow by the set,
 * and what is left is what saving each page on its own leaves.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { normaliseUuid } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository, fromDbBool, pauseWrites } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { countingQueries } from './support/query-count.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const PROPERTIES = Array.from({ length: 10 }, (_, n) => `field${n}`)
const typeTs = (
  name: string,
  varies: boolean,
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { contentPage } from './contentPage.type.ts'

export const ${name} = pageType({
  name: '${name}',
  allowAtRoot: true,
  ${varies ? 'variesByCulture: true,' : ''}
  get allowChildren() {
    return [contentPage, ${name}]
  },
  properties: {
    title: { type: textstring, name: 'Title', mandatory: true${varies ? ', variesByCulture: true' : ''} },
${PROPERTIES.map((p) => `    ${p}: { type: textstring, name: '${p}' },`).join('\n')}
  },
})
`
const PAGE_TS = typeTs('contentPage', false)
  .replace("import { contentPage } from './contentPage.type.ts'\n", '')
  .replace('[contentPage, contentPage]', '[contentPage]')

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}, 30_000)

const keyOf = (n: number) => `6b2f1f0e-3c1d-4a8e-9f00-${String(n).padStart(12, '0')}`

interface Sent {
  parent?: number
  title?: string | null
  /** How many of the ten other properties have a value. */
  values?: number
  danish?: string
  name?: string
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'large-change-sets-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/spoken.type.ts': typeTs('spoken', true),
    'components/content-types/spoken.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    config: {
      runJobs: false,
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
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
  const danish = await h.post(`${V1}/language`, {
    isoCode: 'da-DK',
    name: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  expect(danish.status, await danish.clone().text()).toBe(201)
  const types = new ContentTypeRepository(db)
  const typeKeys = {
    contentPage: (await types.byAlias('contentPage'))?.key as string,
    spoken: (await types.byAlias('spoken'))?.key as string,
  }
  const docs = (workspace?: number) =>
    new DocumentRepository(db, { nodeState: h.server.schema.nodeState, workspace })
  const input = (n: number, sent: Sent = {}) => {
    const spoken = sent.danish !== undefined
    const name = sent.name ?? `Page ${n}`
    const title = sent.title === undefined ? `Title ${n}` : sent.title
    const value = (alias: string, culture: string | null, text: string | null) => ({
      alias,
      culture,
      segment: null,
      value: text,
    })
    return {
      key: keyOf(n),
      contentTypeKey: typeKeys[spoken ? 'spoken' : 'contentPage'],
      parentKey: sent.parent === undefined ? null : keyOf(sent.parent),
      variants: spoken
        ? [
            { culture: 'en-US', segment: null, name },
            { culture: 'da-DK', segment: null, name: sent.danish as string },
          ]
        : [{ culture: null, segment: null, name }],
      values: [
        value('title', spoken ? 'en-US' : null, title),
        ...(spoken ? [value('title', 'da-DK', `${sent.danish} titel`)] : []),
        ...PROPERTIES.slice(0, sent.values ?? 10).map((p) => value(p, null, `${p} of ${title}`)),
      ].filter((v) => v.value !== null),
    }
  }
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
    const made = await h.post(WORKSPACES, { name })
    const { key } = (await made.json()) as { key: string }
    return { key, id: await idOf(key) }
  }
  const idOf = async (key: string) =>
    Number(
      (
        await db.q
          .selectFrom('workspace')
          .select('id')
          .where('key', '=', normaliseUuid(key))
          .executeTakeFirstOrThrow()
      ).id,
    )
  /** Merged, with whatever it asks to have accepted. */
  const merged = async (key: string) => {
    const merge = (accept: string[]) => h.post(`${WORKSPACES}/${key}/publish`, { accept })
    const asked = await merge([])
    if (asked.status === 200) return
    const said = await asked.text()
    const answered = await merge(
      [...said.matchAll(/Accept \\"([a-z-]+)\\"/g)].map((m) => m[1] ?? ''),
    )
    expect(answered.status, await answered.clone().text()).toBe(200)
  }
  /** The newest change, as a site it is sent to receives it. */
  const taken = async () => {
    const { items } = (await (await remote('changes')).json()) as { items: Array<{ id: string }> }
    const bundle = await remote(`changes/${items[0]?.id}/bundle`)
    return {
      body: await bundle.arrayBuffer(),
      sha: bundle.headers.get('crombolo-sha256') as string,
    }
  }
  const put = ({ body, sha }: Awaited<ReturnType<typeof taken>>) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/changes?stage=true`, {
        method: 'PUT',
        body,
        headers: { cookie: h.cookie(), 'crombolo-sha256': sha, 'content-type': 'application/gzip' },
      }),
    )
  const stage = async ({ body, sha }: Awaited<ReturnType<typeof taken>>, status = 200) => {
    const answered = await remote(
      'changes?stage=true',
      {
        method: 'PUT',
        body,
        headers: { 'crombolo-sha256': sha, 'content-type': 'application/gzip' },
      },
      status,
    )
    return (await answered.json()) as {
      workspace: string
      conflicts: Array<{ item: string; says: string }>
    }
  }
  const close = async () => {
    open.splice(open.indexOf(h), 1)
    await h.db.close()
  }
  return { h, db, docs, input, opened, idOf, merged, taken, put, stage, close }
}

type Site = Awaited<ReturnType<typeof site>>
type Change = Awaited<ReturnType<Site['taken']>>

/** Every row the pages are kept in, its ids put as what they stand for. */
async function kept(s: Site) {
  const { q } = s.db
  const nodes = await q.selectFrom('node').selectAll().orderBy('id').execute()
  const key = new Map(nodes.map((n) => [Number(n.id), normaliseUuid(String(n.unique_id))]))
  const ours = nodes.filter((n) => normaliseUuid(String(n.unique_id)).startsWith('6b2f1f0e-'))
  const ids = ours.map((n) => Number(n.id))
  const named = (id: unknown) =>
    id === null ? null : Number(id) < 0 ? 'root' : (key.get(Number(id)) ?? String(id))
  const versions = await q
    .selectFrom('content_version as v')
    .innerJoin('document_version as d', 'd.id', 'v.id')
    .select(['v.id', 'v.node_id', 'v.kind', 'v.text', 'v.current', 'v.workspace_id', 'v.user_id'])
    .select('d.published')
    .where('v.node_id', 'in', ids)
    .orderBy('v.id')
    .execute()
  const event = new Map<number, string>()
  const count = new Map<number, number>()
  for (const v of versions) {
    const n = (count.get(Number(v.node_id)) ?? 0) + 1
    count.set(Number(v.node_id), n)
    event.set(Number(v.id), `${named(v.node_id)} version ${n}`)
  }
  const at = (id: unknown) => (id === null ? null : (event.get(Number(id)) ?? `gone`))
  const b = fromDbBool
  const sorted = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).toSorted()
  const values = await q
    .selectFrom('property_value')
    .selectAll()
    .where('node_id', 'in', ids)
    .orderBy('id')
    .execute()
  // Counted back from the newest, as an id is a database's own.
  const states = (
    await q.selectFrom('schema_state').select('id').orderBy('id', 'desc').execute()
  ).map((state) => Number(state.id))
  const history = new Map<string, unknown[]>()
  for (const v of values) {
    const slot = [named(v.node_id), v.property_type_id, v.language_id, v.workspace_id].join()
    const said = [at(v.event_id), v.varchar_value, v.text_value, v.sortable_value, b(v.is_current)]
    history.set(slot, [
      ...(history.get(slot) ?? []),
      [...said, states.indexOf(Number(v.schema_state_id))],
    ])
  }
  return {
    nodes: ours
      .map((n) => [
        named(n.id),
        n.text,
        named(n.parent_id),
        n.level,
        n.sort_order,
        String(n.path).split(',').map(Number).map(named).join(),
        n.node_object_type,
        n.workspace_id,
        n.node_user,
        b(n.trashed),
        n.tree_group,
      ])
      .toSorted(),
    versions: versions
      .map((v) => [
        at(v.id),
        v.kind,
        v.text,
        b(v.current),
        b(v.published),
        v.workspace_id,
        v.user_id,
      ])
      .toSorted(),
    values: [...history].toSorted(([a], [c]) => (a < c ? -1 : 1)),
    content: sorted(
      (await q.selectFrom('content').selectAll().where('node_id', 'in', ids).execute()).map((r) => [
        named(r.node_id),
        r.content_type_id,
      ]),
    ),
    documents: sorted(
      (await q.selectFrom('document').selectAll().where('node_id', 'in', ids).execute()).map(
        (r) => [named(r.node_id), b(r.published), b(r.edited)],
      ),
    ),
    names: sorted(
      (await q.selectFrom('content_version_culture_variation').selectAll().execute()).map((r) => [
        at(r.version_id),
        r.language_id,
        r.name,
      ]),
    ),
    said: sorted(
      (await q.selectFrom('content_version_language').selectAll().execute()).map((r) => [
        at(r.version_id),
        r.language_id,
      ]),
    ),
    languages: sorted(
      (await q.selectFrom('document_culture_variation').selectAll().execute()).map((r) => [
        named(r.node_id),
        r.language_id,
        r.name,
        b(r.available),
        b(r.published),
        b(r.edited),
        at(r.published_event_id),
        r.published_name,
      ]),
    ),
    there: sorted(
      (await q.selectFrom('workspace_document').selectAll().execute()).map((r) => [
        named(r.node_id),
        at(r.base_event_id),
        b(r.created),
        b(r.published),
        at(r.published_event_id),
        b(r.edited),
        b(r.base_published),
        r.access,
      ]),
    ),
    languagesThere: sorted(
      (await q.selectFrom('workspace_document_culture').selectAll().execute()).map((r) => [
        named(r.node_id),
        r.language_id,
        r.name,
        b(r.available),
        b(r.published),
        b(r.edited),
        at(r.published_event_id),
        r.published_name,
        b(r.base_published),
        at(r.base_published_event_id),
      ]),
    ),
    pending: sorted(
      (await q.selectFrom('workspace_pending').selectAll().execute()).map((r) => [
        named(r.node_id),
        r.kind,
        named(r.target_parent_id),
        r.sort_order,
        named(r.base_parent_id),
        r.base_sort_order,
        at(r.base_event_id),
        r.name,
      ]),
    ),
    events: (
      await q
        .selectFrom('content_event')
        .select(['id', 'kind', 'entity_key', 'occurred_at'])
        .where('entity_type', '=', 'Document')
        .execute()
    )
      .map((e) => `${e.kind} ${normaliseUuid(String(e.entity_key))}`)
      .toSorted(),
    audit: (
      await q
        .selectFrom('audit_entry')
        .select(['action', 'entity_key', 'entity_name'])
        .where(
          'entity_key',
          'in',
          ours.map((n) => String(n.unique_id)),
        )
        .orderBy('id')
        .execute()
    ).map((a) => [a.action, normaliseUuid(String(a.entity_key)), a.entity_name]),
    queued: sorted(
      (await q.selectFrom('search_index_queue').select('node_id').execute()).map((r) =>
        named(r.node_id),
      ),
    ),
  }
}

/** Saves each page on its own, as staging and the merge did before. */
function oneAtATime() {
  const sets = spyOn(DocumentRepository.prototype, 'onPages').mockImplementation(async () => {
    throw new Error('one at a time')
  })
  const together = spyOn(DocumentRepository.prototype, 'writingTogether').mockImplementation(
    async function (this: DocumentRepository, keys, write) {
      const done = await write(this.writingFrom(keys))
      this.writingFrom(undefined)
      return done
    },
  )
  return () => {
    sets.mockRestore()
    together.mockRestore()
  }
}

/** A workspace's work on a site, merged and taken as a change. */
async function change(s: Site, name: string, work: (docs: DocumentRepository) => Promise<void>) {
  const workspace = await s.opened(name)
  await work(s.docs(workspace.id))
  await s.merged(workspace.key)
  return s.taken()
}

const save = async (s: Site, docs: DocumentRepository, n: number, sent: Sent = {}) => {
  if (await docs.byKey(keyOf(n))) await docs.update(s.input(n, sent))
  else await docs.create(s.input(n, sent))
  await docs.publish(keyOf(n), null)
}

/** Changes of every sort a set is made of, and what breaks one up. */
async function changes(): Promise<Change[]> {
  const s = await site()
  const made = await change(s, 'Made', async (docs) => {
    for (let n = 0; n < 12; n++) await save(s, docs, n, { values: n })
    // Deep, in two languages, one only saved, and one beneath a page the other site has its own way.
    await save(s, docs, 20, { parent: 3 })
    await save(s, docs, 21, { parent: 20 })
    await save(s, docs, 23, { danish: 'Side 23' })
    await save(s, docs, 22, { parent: 23, danish: 'Side 22' })
    await docs.create(s.input(24))
    await save(s, docs, 25, { parent: 4 })
    // Out of the order they were made in.
    await docs.sort(
      null,
      [5, 2, 11, 0].map((n, sortOrder) => ({ key: keyOf(n), sortOrder })),
    )
  })
  const edited = await change(s, 'Edited', async (docs) => {
    for (let n = 0; n < 12; n += 2) await save(s, docs, n, { title: `Edited ${n}`, values: 10 - n })
    await save(s, docs, 1, { name: 'Renamed', values: 1 })
    await save(s, docs, 22, { parent: 23, danish: 'Omdøbt 22', title: 'Edited 22' })
    await docs.update(s.input(23, { danish: 'Kladde 23' }))
    await docs.update(s.input(21, { parent: 20, title: 'A later draft' }))
    await save(s, docs, 30, { parent: 22, danish: 'Side 30' })
    await save(s, docs, 31, { parent: 5 })
    await docs.unpublish(keyOf(7), null)
    await docs.moveToRecycleBin(keyOf(9))
    await docs.move(keyOf(25), keyOf(2))
    await save(s, docs, 3, { title: 'Edited 3' })
  })
  await s.close()
  return [made, edited]
}

describe(`a large change saved in sets (${dialectUnderTest})`, () => {
  test('leaves what saving each page on its own leaves', async () => {
    const [made, edited] = (await changes()) as [Change, Change]
    const run = async (clash: boolean) => {
      const s = await site()
      const sets = spyOn(DocumentRepository.prototype, 'onPages')
      const left: unknown[] = []
      // Its own pages beside those coming, one of them at an address a page coming has.
      for (const n of [40, 41]) await save(s, s.docs(), n)
      if (clash) await save(s, s.docs(), 42, { name: 'Page 6' })
      const first = await s.stage(made, clash ? 409 : 200)
      left.push(first.conflicts, await kept(s))
      // Story 739: it merges once one of the two at the address has another name.
      if (clash) await save(s, s.docs(), 42, { name: 'Page 42' })
      await s.merged(first.workspace)
      left.push(await kept(s))
      // Changed here since: the next change finds a field it did not leave.
      if (clash) {
        await save(s, s.docs(), 4, { title: 'Changed here' })
        // So what the change makes beneath it cannot be published.
        await s.docs().unpublish(keyOf(5), null)
      }
      const then = await s.stage(edited, clash ? 409 : 200)
      left.push(then.conflicts, await kept(s))
      if (!clash) {
        await s.merged(then.workspace)
        left.push(await kept(s))
      }
      const calls = sets.mock.calls.length
      sets.mockRestore()
      await s.close()
      return { left, calls }
    }
    for (const clash of [false, true]) {
      const together = await run(clash)
      expect(together.calls).toBeGreaterThan(1)
      const restore = oneAtATime()
      try {
        expect(together.left).toEqual((await run(clash)).left)
      } finally {
        restore()
      }
    }
  }, 120_000)

  test('a page is saved in as many queries whatever it holds', async () => {
    const s = await site()
    const workspace = await s.opened('Counted')
    let n = 100
    for (const docs of [s.docs(), s.docs(workspace.id)]) {
      const counted = async (sent: Sent) => {
        const key = n++
        const of = async (work: () => Promise<unknown>) => {
          const { count } = await countingQueries(s.db, work)
          return count.reads + count.writes
        }
        return [
          await of(() => docs.create(s.input(key, sent))),
          await of(() => docs.update(s.input(key, { ...sent, title: 'Changed' }))),
          await of(() => docs.publish(keyOf(key), null)),
        ]
      }
      await counted({ values: 0 })
      expect(await counted({ values: 10 })).toEqual(await counted({ values: 0 }))
      await counted({ values: 0, danish: 'Side' })
      expect(await counted({ values: 10, danish: 'Side' })).toEqual(
        await counted({ values: 0, danish: 'Side' }),
      )
    }
  }, 30_000)

  test('staging and merging send as much for a set of pages as for a few', async () => {
    const source = await site()
    const sent = (n: number, title: string) =>
      source.input(n, { title, ...(n % 5 === 0 ? { danish: `Side ${n}` } : {}) })
    const bundles: Record<string, Change[]> = {}
    for (const [size, from] of [
      [20, 1000],
      [100, 2000],
      [300, 3000],
    ] as const) {
      const ns = Array.from({ length: size }, (_, n) => from + n)
      const written = (title: string, again: boolean) =>
        change(source, `${title} ${size}`, (docs) =>
          docs.onPages(ns.map(keyOf), async (pages) => {
            for (const n of ns) {
              if (again) await pages.update(sent(n, title), { answer: false })
              else await pages.make(sent(n, title))
              await pages.publish(keyOf(n), null, { answer: false })
            }
          }),
        )
      bundles[size] = [await written('Made', false), await written('Edited', true)]
    }
    await source.close()

    const target = await site()
    // Left to itself it reloads every page after a merge, inside one count or the next.
    target.h.server.cache.invalidate = () => {}
    const sentFor: Record<string, number[]> = {}
    for (const [size, both] of Object.entries(bundles)) {
      const counts: number[] = []
      const count = async <T>(work: () => Promise<T>) => {
        const { result, count } = await countingQueries(target.db, work)
        counts.push(count.reads + count.writes)
        return result
      }
      for (const bundle of both) {
        const staged = await count(() => target.stage(bundle))
        expect(staged.conflicts).toEqual([])
        await count(() => target.merged(staged.workspace))
      }
      sentFor[size] = counts
    }
    const [few, set, three] = [sentFor[20], sentFor[100], sentFor[300]] as number[][]
    for (const [job, name] of [
      'stage made',
      'merge made',
      'stage edited',
      'merge edited',
    ].entries()) {
      // Once over, for the pages here already that the new ones are put among.
      expect((set?.[job] ?? 0) - (few?.[job] ?? 0), name).toBeLessThanOrEqual(40)
      // Each set saved dates the workspace too (story 968).
      expect((three?.[job] ?? 0) - (set?.[job] ?? 0), name).toBeLessThanOrEqual(100)
    }
    const page = await target.docs().byKey(keyOf(3005))
    expect([page?.published, page?.edited, page?.variants.map((v) => v.name).sort()]).toEqual([
      true,
      false,
      ['Page 3005', 'Side 3005'],
    ])
  }, 120_000)

  test('a page that cannot be saved is named, and the rest of its set is staged', async () => {
    const source = await site()
    const bundle = await change(source, 'Made', async (docs) => {
      for (let n = 0; n < 8; n++) await save(source, docs, n)
    })
    await source.close()
    const target = await site()
    const { make } = DocumentRepository.prototype
    const { create } = DocumentRepository.prototype
    const broken = (key?: string) => key && normaliseUuid(key) === keyOf(3)
    const made = spyOn(DocumentRepository.prototype, 'make').mockImplementation(function (
      this: DocumentRepository,
      ...args
    ) {
      if (broken(args[0].key)) throw new Error('It is too long.')
      return make.apply(this, args)
    })
    const created = spyOn(DocumentRepository.prototype, 'create').mockImplementation(function (
      this: DocumentRepository,
      ...args
    ) {
      if (broken(args[0].key)) throw new Error('It is too long.')
      return create.apply(this, args)
    })
    try {
      const staged = await target.stage(bundle, 409)
      expect(staged.conflicts).toHaveLength(1)
      expect(JSON.stringify(staged.conflicts)).toContain('Page 3')
      const docs = target.docs(await target.idOf(staged.workspace))
      const found = await Promise.all(
        Array.from({ length: 8 }, async (_, n) => (await docs.workspaceLiveness(keyOf(n)))?.live),
      )
      expect(found).toEqual([true, true, true, undefined, true, true, true, true])
    } finally {
      made.mockRestore()
      created.mockRestore()
    }
  }, 30_000)

  test('each set asks whether this node may write, and once it may not nothing is left of those before (story 860)', async () => {
    const source = await site()
    const bundle = await change(source, 'Made', async (docs) => {
      await docs.onPages(
        Array.from({ length: 150 }, (_, n) => keyOf(n)),
        async (pages) => {
          for (let n = 0; n < 150; n++) await pages.make(source.input(n))
        },
      )
    })
    await source.close()
    const target = await site()
    const { onPages } = DocumentRepository.prototype
    const sets = spyOn(DocumentRepository.prototype, 'onPages').mockImplementation(async function (
      this: DocumentRepository,
      ...args
    ) {
      await onPages.apply(this, args)
      await pauseWrites(target.db, { reason: 'a test' })
    })
    try {
      const answered = await target.put(bundle)
      expect(answered.status).toBe(503)
      expect(await answered.text()).toContain('a test')
      const { n } = await target.db.q
        .selectFrom('node')
        .select((eb) => eb.fn.countAll().as('n'))
        .where('text', 'like', 'Page %')
        .executeTakeFirstOrThrow()
      expect(Number(n)).toBe(0)
    } finally {
      sets.mockRestore()
    }
  }, 30_000)

  test.skipIf(dialectUnderTest !== 'postgres')(
    'a merge wakes the worker once for its pages, not for each',
    async () => {
      const s = await site()
      const workspace = await s.opened('Made')
      for (let n = 0; n < 10; n++) await save(s, s.docs(workspace.id), n)
      const { count } = await countingQueries(s.db, () => s.merged(workspace.key))
      const told = [...count.statements].reduce(
        (sum, [q, n]) => sum + (/pg_notify/.test(q) ? n : 0),
        0,
      )
      expect(told).toBeGreaterThan(0)
      expect(told).toBeLessThanOrEqual(8)
    },
  )
})
