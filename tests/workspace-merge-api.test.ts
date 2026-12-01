/**
 * Story 380: merging a workspace over HTTP. `GET <plugin>/api/workspaces/{key}/merge`
 * says what a merge would do, `POST` does it, for someone holding the merge
 * permission and every change's own verbs; a conflict is answered in the
 * workspace, a pending change can be dropped, and a merged workspace takes no
 * more edits. What it merges is announced as Shared's own writes are. Story 463: answering a
 * page's conflicts keeps what Shared changed that the workspace did not.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { WorkspacePermissions } from '@crombolo/core'
import { ComponentRepository, ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { type CromboloConfig, REMOTE_API_PATH, REMOTE_DISCOVERY_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PAGE_TOML = `[content-type]
alias = "page"
name = "Page"
allow-at-root = true
allow-children = ["page"]
components = ["page"]
default-component = "page"

[[property]]
alias = "title"
name = "Title"
type = "textstring"
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

async function site(extra: Partial<CromboloConfig> = {}, toml = PAGE_TOML) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-merge-api-'))
  dirs.push(root)
  for (const dir of ['schema/content-types', 'components'])
    mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.toml'), '[schema]\nversion = "1.0.0"\n')
  writeFileSync(join(root, 'schema', 'content-types', 'page.toml'), toml)
  for (const component of ['page', 'alt'])
    writeFileSync(join(root, 'components', `${component}.tsx`), 'export default () => <main />\n')
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
      ...extra,
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('page'))?.key as string
  const componentKey = (await new ComponentRepository(db).byAlias('page'))?.key as string
  const send = (who: Harness, method: string, path: string, body?: unknown, headers = {}) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const page = async (name: string, title: string, parent: string | null = null) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: { id: componentKey },
      parent: parent ? { id: parent } : null,
      values: [{ alias: 'title', culture: null, segment: null, value: title }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    expect(
      (
        await send(h, 'PUT', `${V1}/document/${key}/publish`, {
          publishSchedules: [{ culture: null }],
        })
      ).status,
    ).toBe(200)
    return key
  }
  const opened = async (who: Harness, name: string) => {
    const response = await send(who, 'POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string; name: string; memberKeys: string[] }
  }
  const inside = (key: string) => ({ 'crombolo-workspace': key })
  /** A page read, as the workspace sees it when one is named. */
  const read = async (who: Harness, key: string, workspace?: string) => {
    const response = await who.call(`${V1}/document/${key}`, {
      headers: workspace ? inside(workspace) : {},
    })
    return response
  }
  const titleOf = async (who: Harness, key: string, workspace?: string) =>
    (
      (await (await read(who, key, workspace)).json()) as {
        values: Array<{ alias: string; value: unknown }>
      }
    ).values.find((v) => v.alias === 'title')?.value
  /** Saves a page's title, from a copy read the same way. */
  const save = async (who: Harness, key: string, title: string, workspace?: string) => {
    const copy = await read(who, key, workspace)
    const document = (await copy.json()) as Record<string, unknown>
    return send(
      who,
      'PUT',
      `${V1}/document/${key}`,
      { ...document, values: [{ alias: 'title', culture: null, segment: null, value: title }] },
      { 'if-match': copy.headers.get('etag') as string, ...(workspace ? inside(workspace) : {}) },
    )
  }
  const count = async (table: 'content_event' | 'search_index_queue' | 'node_file') =>
    Number(
      (
        await db.q
          .selectFrom(table)
          .select((eb) => eb.fn.countAll().as('n'))
          .execute()
      )[0]?.n,
    )
  return { h, db, send, page, opened, inside, read, titleOf, save, count, typeKey, componentKey }
}

describe(`merging a workspace over HTTP (${dialectUnderTest})`, () => {
  test('says what it would do, then does it, announced and audited, and closes it', async () => {
    const { h, db, send, page, opened, titleOf, save, count } = await site()
    const home = await page('Home', 'Welcome')
    const sale = await opened(h, 'Spring sale')
    expect((await save(h, home, 'Sale on', sale.key)).status).toBe(200)

    const preview = await h.json<{ pages: unknown[]; mayMerge: boolean; refusals: string[] }>(
      `${WORKSPACES}/${sale.key}/merge`,
    )
    expect(preview).toMatchObject({
      pages: [{ key: home, name: 'Home', changes: ['title'] }],
      mayMerge: true,
      refusals: [],
    })
    expect(await titleOf(h, home)).toBe('Welcome')

    const events = await count('content_event')
    const merged = await send(h, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(merged.status).toBe(200)
    expect(await titleOf(h, home)).toBe('Sale on')
    expect(await count('content_event')).toBeGreaterThan(events)
    const audited = await db.q
      .selectFrom('audit_entry')
      .select(['action', 'detail'])
      .where('entity_key', '=', sale.key)
      .where('action', '=', 'Merge')
      .execute()
    expect(audited).toHaveLength(1)

    const after = await h.json<{ state: string }>(`${WORKSPACES}/${sale.key}`)
    expect(after.state).toBe('merged')
    expect((await save(h, home, 'Again', sale.key)).status).toBe(409)
    expect((await send(h, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(409)
  })

  test('someone without the permission previews it and is refused the merge', async () => {
    const { h, send, page, opened, save, titleOf } = await site()
    const home = await page('Home', 'Welcome')
    const writer = await signInAsGroup(h, 'writer')
    const sale = await opened(writer, 'Spring sale')
    expect((await save(writer, home, 'Sale on', sale.key)).status).toBe(200)
    const preview = await writer.json<{ mayMerge: boolean }>(`${WORKSPACES}/${sale.key}/merge`)
    expect(preview.mayMerge).toBe(false)
    expect((await send(writer, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(403)
    expect(await titleOf(h, home)).toBe('Welcome')
  })

  test('the permission is not enough for a change the person could not make directly', async () => {
    const { h, db, send, page, opened, save } = await site()
    const home = await page('Home', 'Welcome')
    const writer = await signInAsGroup(h, 'writer')
    const group = await db.q
      .selectFrom('user_group')
      .select('key')
      .where('alias', '=', 'writer')
      .execute()
    await db.q
      .insertInto('user_group_permission')
      .values({ user_group_key: String(group[0]?.key), permission: WorkspacePermissions.Merge })
      .execute()
    const sale = await opened(writer, 'Spring sale')
    expect((await save(writer, home, 'Sale on', sale.key)).status).toBe(200)
    // A writer may save in the workspace, and may merge a save, but not a publish.
    expect(
      (await send(writer, 'POST', `${WORKSPACES}/${sale.key}/merge`, { rehearse: true })).status,
    ).toBe(200)
    await db.q
      .updateTable('workspace_document')
      .set({ published: db.dialect.boolValue(false) as boolean })
      .execute()
    const unpublish = await send(writer, 'GET', `${WORKSPACES}/${sale.key}/merge`)
    expect(((await unpublish.json()) as { refusals: string[] }).refusals).toEqual([
      'You may not make these changes to "Home".',
    ])
    expect((await send(writer, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(403)
  })

  test('a conflict is refused, named, answered in the workspace, then merged', async () => {
    const { h, send, page, opened, save, titleOf } = await site()
    const home = await page('Home', 'Welcome')
    const sale = await opened(h, 'Spring sale')
    expect((await save(h, home, 'Sale on', sale.key)).status).toBe(200)
    expect((await save(h, home, 'Hello world')).status).toBe(200)

    const refused = await send(h, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({
      blockers: ['"Home": title was changed in both the workspace and Shared.'],
      conflicts: [{ key: home, words: 'title', mine: 'Sale on', theirs: 'Hello world' }],
    })
    const answered = await send(h, 'POST', `${WORKSPACES}/${sale.key}/conflicts`, {
      page: home,
      answers: { 'title||': 'mine' },
    })
    expect(answered.status).toBe(200)
    expect(((await answered.json()) as { conflicts: unknown[] }).conflicts).toEqual([])
    expect((await send(h, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(200)
    expect(await titleOf(h, home)).toBe('Sale on')
  })

  test('a pending move dropped from the workspace does not go', async () => {
    const { h, db, send, page, opened, inside } = await site()
    const a = await page('A', 'A')
    const b = await page('B', 'B')
    const sale = await opened(h, 'Spring sale')
    const moved = await send(
      h,
      'PUT',
      `${V1}/document/${b}/move`,
      { target: { id: a } },
      inside(sale.key),
    )
    expect(moved.status).toBe(200)
    const preview = await h.json<{ pending: Array<{ id: number; kind: string }> }>(
      `${WORKSPACES}/${sale.key}/merge`,
    )
    expect(preview.pending).toEqual([expect.objectContaining({ kind: 'move' })])
    const id = preview.pending[0]?.id as number
    expect((await send(h, 'DELETE', `${WORKSPACES}/${sale.key}/pending/${id}`)).status).toBe(204)
    expect((await send(h, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(200)
    const node = await new DocumentRepository(db).nodes.byKey(b)
    expect(node?.parentId).toBe(-1)
  })

  test('several merge as one, and a field two of them changed differently is named first', async () => {
    const { h, send, page, opened, save, titleOf } = await site()
    const home = await page('Home', 'Welcome')
    const about = await page('About', 'About us')
    const sale = await opened(h, 'Spring sale')
    const rebrand = await opened(h, 'Rebrand')
    expect((await save(h, home, 'Sale on', sale.key)).status).toBe(200)
    expect((await save(h, about, 'About the new us', rebrand.key)).status).toBe(200)
    const both = await send(h, 'POST', `${WORKSPACES}/merge`, {
      workspaces: [sale.key, rebrand.key],
    })
    expect(both.status).toBe(200)
    expect([await titleOf(h, home), await titleOf(h, about)]).toEqual([
      'Sale on',
      'About the new us',
    ])

    const one = await opened(h, 'One')
    const two = await opened(h, 'Two')
    expect((await save(h, home, 'One says', one.key)).status).toBe(200)
    expect((await save(h, home, 'Two says', two.key)).status).toBe(200)
    const clash = await send(h, 'POST', `${WORKSPACES}/merge`, { workspaces: [one.key, two.key] })
    expect(clash.status).toBe(409)
    expect(((await clash.json()) as { blockers: string[] }).blockers).toEqual([
      '"Home": title is changed differently in "One" and "Two"; settle it in one of them.',
    ])
    expect(await titleOf(h, home)).toBe('Sale on')
  })
})

describe(`a site that requires a workspace (${dialectUnderTest})`, () => {
  test('refuses a direct change, and takes one in the person’s own workspace', async () => {
    const { h, send, page, save, titleOf, opened } = await site()
    const home = await page('Home', 'Welcome')
    const about = await page('About', 'About us')
    h.server.config.workspacesRequired = true
    expect(await h.json<unknown>(`${WORKSPACES}/mine`)).toEqual({
      required: true,
      workspace: null,
      contentLocked: false,
      editedAt: null,
      enabled: expect.any(Boolean),
      mayMerge: expect.any(Boolean),
    })

    expect((await save(h, home, 'Directly')).status).toBe(409)
    expect((await save(h, home, 'Sale on', 'mine')).status).toBe(200)
    const own = await h.json<{ workspace: { key: string; name: string } }>(`${WORKSPACES}/mine`)
    expect(own.workspace).toMatchObject({ name: 'Changes by Administrator', personal: true })
    expect(await titleOf(h, home)).toBe('Welcome')
    expect(await titleOf(h, home, 'mine')).toBe('Sale on')

    // Publishing there is the merge of that page alone.
    expect((await save(h, about, 'About the new us', 'mine')).status).toBe(200)
    const published = await send(
      h,
      'PUT',
      `${V1}/document/${home}/publish`,
      { publishSchedules: [{ culture: null }] },
      { 'crombolo-workspace': 'mine' },
    )
    expect(published.status).toBe(200)
    expect(await titleOf(h, home)).toBe('Sale on')
    expect(await titleOf(h, about)).toBe('About us')
    expect(await titleOf(h, about, 'mine')).toBe('About the new us')
    const still = await h.json<{ workspace: { key: string } }>(`${WORKSPACES}/mine`)
    expect(still.workspace.key).toBe(own.workspace.key)

    // Story 398: a host listing them tells a person's own from a named one.
    const sale = await opened(h, 'Spring sale')
    const all = await h.json<{ items: Array<{ key: string; personal: boolean }> }>(
      `${WORKSPACES}?all=true`,
    )
    const personal = Object.fromEntries(all.items.map((w) => [w.key, w.personal]))
    // Story 447: Shared first, neither a person's own nor named.
    expect(personal).toEqual({ shared: false, [own.workspace.key]: true, [sale.key]: false })
    expect(await h.json<{ personal: boolean }>(`${WORKSPACES}/${sale.key}`)).toMatchObject({
      personal: false,
    })
  })

  test('a site cannot require workspaces it has not turned on', async () => {
    const { loadConfig } = await import('@crombolo/server')
    expect(() => loadConfig({ workspacesRequired: true, workspaces: false })).toThrow(
      /CROMBOLO_WORKSPACES=true/,
    )
  })
})

describe(`a host merges a workspace through the remote (${dialectUnderTest})`, () => {
  test('offered at the content level, by the same rules', async () => {
    const remote = {
      enabled: true,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 1024 ** 2,
    }
    const { h, page, opened, save, titleOf } = await site({ remote } as Partial<CromboloConfig>)
    const discovery = await h.json<{ capabilities: string[] }>(REMOTE_DISCOVERY_PATH)
    expect(discovery.capabilities).toContain('workspace-merge')
    const home = await page('Home', 'Welcome')
    const sale = await opened(h, 'Spring sale')
    expect((await save(h, home, 'Sale on', sale.key)).status).toBe(200)
    const api = (client: Harness, method: string) =>
      client.server.fetch(
        new Request(
          `${ORIGIN}${REMOTE_API_PATH}/environments/production/workspaces/${sale.key}/merge`,
          {
            method,
            headers: { cookie: client.cookie(), 'content-type': 'application/json' },
            ...(method === 'POST' ? { body: '{}' } : {}),
          },
        ),
      )
    const writer = await signInAsGroup(h, 'writer')
    const refused = await api(writer, 'POST')
    expect(refused.status).toBe(404)
    expect((await api(h, 'GET')).status).toBe(200)
    expect((await api(h, 'POST')).status).toBe(200)
    expect(await titleOf(h, home)).toBe('Sale on')
  })
})

// Story 463: a page with three fields, and a second template, for what Shared changed alone.
const THREE_FIELDS = `[content-type]
alias = "page"
name = "Page"
allow-at-root = true
components = ["page", "alt"]
default-component = "page"

[[property]]
alias = "title"
name = "Title"
type = "textstring"

[[property]]
alias = "summary"
name = "Summary"
type = "textstring"

[[property]]
alias = "intro"
name = "Intro"
type = "textstring"
`

describe(`answering a page's conflicts keeps what Shared changed without one (${dialectUnderTest}, story 463)`, () => {
  type Values = Partial<Record<'title' | 'summary' | 'intro', string>>
  async function twoSides() {
    const s = await site({}, THREE_FIELDS)
    const alt = (await new ComponentRepository(s.db).byAlias('alt'))?.key as string
    /** Home as it is read, in a workspace when one is named. */
    const home = async (key: string, workspace?: string) => {
      const doc = (await (await s.read(s.h, key, workspace)).json()) as {
        values: Array<{ alias: string; value: unknown }>
        variants: Array<{ name: string }>
        template: { id: string } | null
      }
      const values: Values = {}
      for (const v of doc.values) values[v.alias as keyof Values] = String(v.value ?? '')
      return { name: doc.variants[0]?.name, template: doc.template?.id, values }
    }
    /** Saves every field, as the back office does, with the name and template given. */
    const put = async (
      key: string,
      change: { name?: string; template?: string; values: Values },
      workspace?: string,
    ) => {
      const copy = await s.read(s.h, key, workspace)
      const doc = (await copy.json()) as Record<string, unknown> & {
        values: Array<{ alias: string; value: unknown }>
        variants: Array<Record<string, unknown>>
      }
      const now = await home(key, workspace)
      const values = { ...now.values, ...change.values }
      const saved = await s.send(
        s.h,
        'PUT',
        `${V1}/document/${key}`,
        {
          ...doc,
          ...(change.template ? { template: { id: change.template } } : {}),
          values: Object.entries(values).map(([alias, value]) => ({
            alias,
            culture: null,
            segment: null,
            value,
          })),
          variants: doc.variants.map((v) => ({ ...v, name: change.name ?? v.name })),
        },
        {
          'if-match': copy.headers.get('etag') as string,
          ...(workspace ? s.inside(workspace) : {}),
        },
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    const key = await s.page('Home', 'Welcome')
    await put(key, { values: { summary: 'Short', intro: 'Hello' } })
    const work = await s.opened(s.h, 'Second')
    // The workspace changes the title and the intro, saving every field.
    await put(key, { values: { title: 'Mine', intro: 'Mine too' } }, work.key)
    // Shared, meanwhile, renames it, takes the other template, and changes the title and summary.
    await put(key, {
      name: 'Home renamed',
      template: alt,
      values: { title: 'Theirs', summary: 'Longer' },
    })
    const merge = () => s.send(s.h, 'POST', `${WORKSPACES}/${work.key}/merge`, {})
    const refused = await merge()
    expect(refused.status).toBe(409)
    expect(
      ((await refused.json()) as { conflicts: Array<{ field: string }> }).conflicts.map(
        (c) => c.field,
      ),
    ).toEqual(['title||'])
    const answer = async (side: 'mine' | 'theirs') => {
      const answered = await s.send(s.h, 'POST', `${WORKSPACES}/${work.key}/conflicts`, {
        page: key,
        answers: { 'title||': side },
      })
      expect(answered.status).toBe(200)
      expect(((await answered.json()) as { conflicts: unknown[] }).conflicts).toEqual([])
    }
    return { s, key, work, alt, home, merge, answer }
  }

  test('answered mine: the workspace keeps its title and intro, and takes what Shared changed alone', async () => {
    const { key, work, alt, home, merge, answer } = await twoSides()
    await answer('mine')
    const inWorkspace = await home(key, work.key)
    expect(inWorkspace).toMatchObject({ name: 'Home renamed', template: alt })
    expect(inWorkspace.values).toEqual({ title: 'Mine', summary: 'Longer', intro: 'Mine too' })
    expect((await merge()).status).toBe(200)
    const shared = await home(key)
    expect(shared).toMatchObject({ name: 'Home renamed', template: alt })
    expect(shared.values).toEqual({ title: 'Mine', summary: 'Longer', intro: 'Mine too' })
  }, 30_000)

  test("answered theirs: Shared's title, and still the workspace's own intro", async () => {
    const { key, alt, home, merge, answer } = await twoSides()
    await answer('theirs')
    expect((await merge()).status).toBe(200)
    const shared = await home(key)
    expect(shared).toMatchObject({ name: 'Home renamed', template: alt })
    expect(shared.values).toEqual({ title: 'Theirs', summary: 'Longer', intro: 'Mine too' })
  }, 30_000)
})

describe(`a template a workspace page uses (${dialectUnderTest})`, () => {
  test('deleted in Shared, is refused naming the pages that use it, never a database error', async () => {
    const { h, send, page, opened, read, inside } = await site()
    const made = await h.post(`${V1}/template`, { name: 'Sale', alias: 'sale' })
    expect(made.status).toBe(201)
    const sale = made.headers.get('umb-generated-resource') as string
    const home = await page('Home', 'Welcome')
    const work = await opened(h, 'Spring sale')
    const copy = await read(h, home, work.key)
    const document = (await copy.json()) as Record<string, unknown>
    const saved = await send(
      h,
      'PUT',
      `${V1}/document/${home}`,
      { ...document, template: { id: sale } },
      { 'if-match': copy.headers.get('etag') as string, ...inside(work.key) },
    )
    expect(saved.status, await saved.clone().text()).toBe(200)

    const answered = (response: Promise<Response>) =>
      response.catch((error: unknown) => new Response(String(error), { status: 500 }))
    const deleted = await answered(send(h, 'DELETE', `${V1}/template/${sale}`))
    expect(deleted.status, await deleted.clone().text()).toBe(409)
    expect(((await deleted.json()) as { detail: string }).detail).toContain('"Home"')
    expect((await send(h, 'GET', `${V1}/template/${sale}`)).status).toBe(200)
  })
})

describe(`a template retired (${dialectUnderTest})`, () => {
  test('leaves history as it was: a rollback keeps the page’s template until it is made again', async () => {
    const { h, send, page, read, componentKey } = await site()
    const made = await h.post(`${V1}/template`, { name: 'Sale', alias: 'sale' })
    expect(made.status).toBe(201)
    const sale = made.headers.get('umb-generated-resource') as string
    const home = await page('Home', 'Welcome')
    const withTemplate = async (template: string) => {
      const copy = await read(h, home)
      const document = (await copy.json()) as Record<string, unknown>
      const saved = await send(
        h,
        'PUT',
        `${V1}/document/${home}`,
        { ...document, template: { id: template } },
        { 'if-match': copy.headers.get('etag') as string },
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    const templateOf = async () =>
      ((await (await read(h, home)).json()) as { template: { id: string } | null }).template?.id
    await withTemplate(sale)
    const versions = await h.json<{ items: Array<{ id: string }> }>(
      `${V1}/document-version?documentId=${home}`,
    )
    const onSale = versions.items[0]?.id as string
    await withTemplate(componentKey)

    const deleted = await send(h, 'DELETE', `${V1}/template/${sale}`)
    expect(deleted.status, await deleted.clone().text()).toBe(200)
    expect((await send(h, 'GET', `${V1}/template/${sale}`)).status).toBe(404)

    const back = await h.call(`${V1}/document-version/${onSale}/rollback`, { method: 'POST' })
    expect(back.status, await back.clone().text()).toBe(200)
    expect(await templateOf()).toBe(componentKey)

    const again = await h.post(`${V1}/template`, { name: 'Sale', alias: 'sale' })
    expect(again.status, await again.clone().text()).toBe(201)
    expect(again.headers.get('umb-generated-resource')).toBe(sale)
    const returned = await h.call(`${V1}/document-version/${onSale}/rollback`, { method: 'POST' })
    expect(returned.status, await returned.clone().text()).toBe(200)
    expect(await templateOf()).toBe(sale)
  })
})
