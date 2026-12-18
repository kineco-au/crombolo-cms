/**
 * Story 380: merging a workspace over HTTP. `GET <plugin>/api/workspaces/{key}/merge`
 * says what a merge would do, `POST` does it, for whoever may work in it, holding every
 * change's own verbs (story 650); a conflict is answered in the
 * workspace, a pending change can be dropped, and a merged workspace takes no
 * more edits. What it merges is announced as Main's own writes are. Story 463: answering a
 * page's conflicts keeps what Main changed that the workspace did not.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { WorkspacePermissions } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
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
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

async function site(extra: Partial<CromboloConfig> = {}, type = PAGE_TYPE) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-merge-api-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': type,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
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
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = (who: Harness, method: string, path: string, body?: unknown, headers = {}) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const page = async (name: string, title: string, parent: string | null = null) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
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
  return { h, db, send, page, opened, inside, read, titleOf, save, count, typeKey }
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

  test('whoever may work in it merges it, each change by its own permission (story 650)', async () => {
    const { h, send, page, opened, save, titleOf } = await site()
    const home = await page('Home', 'Welcome')
    const writer = await signInAsGroup(h, 'writer')
    const sale = await opened(writer, 'Spring sale')
    expect((await save(writer, home, 'Sale on', sale.key)).status).toBe(200)
    const preview = await writer.json<{ mayMerge: boolean; refusals: string[] }>(
      `${WORKSPACES}/${sale.key}/merge`,
    )
    expect(preview).toMatchObject({ mayMerge: true, refusals: [] })
    expect((await writer.json<{ mayMerge: boolean }>(`${WORKSPACES}/${sale.key}`)).mayMerge).toBe(
      true,
    )
    expect((await send(writer, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(200)
    expect(await titleOf(h, home)).toBe('Sale on')
  })

  test('a change the person could not make directly is refused by name, in the preview and the merge', async () => {
    const { h, db, send, page, opened, save } = await site()
    const home = await page('Home', 'Welcome')
    const writer = await signInAsGroup(h, 'writer')
    const sale = await opened(writer, 'Spring sale')
    expect((await save(writer, home, 'Sale on', sale.key)).status).toBe(200)
    // A writer may save in the workspace, and may merge a save, but not an unpublish.
    expect(
      (await send(writer, 'POST', `${WORKSPACES}/${sale.key}/merge`, { rehearse: true })).status,
    ).toBe(200)
    await db.q
      .updateTable('workspace_document')
      .set({ published: db.dialect.boolValue(false) as boolean })
      .execute()
    const unpublish = await send(writer, 'GET', `${WORKSPACES}/${sale.key}/merge`)
    expect(((await unpublish.json()) as { refusals: string[] }).refusals).toEqual([
      'You may not make these changes to the page "Home".',
    ])
    const refused = await send(writer, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { refusals: string[] }).refusals).toEqual([
      'You may not make these changes to the page "Home".',
    ])
  })

  test('an editor it is only shown to may not merge it, the old merge permission or not; an administrator merges any', async () => {
    const { h, db, send, page, save, titleOf } = await site()
    const home = await page('Home', 'Welcome')
    const owner = await signInAsGroup(h, 'writer', 'owner@example.com')
    const made = await send(owner, 'POST', WORKSPACES, {
      name: 'Spring sale',
      visibility: 'editors',
    })
    const sale = (await made.json()) as { key: string }
    expect((await save(owner, home, 'Sale on', sale.key)).status).toBe(200)
    const editor = await signInAsGroup(h, 'editor')
    const group = await db.q
      .selectFrom('user_group')
      .select('key')
      .where('alias', '=', 'editor')
      .execute()
    // Story 650: nothing checks it any more.
    await db.q
      .insertInto('user_group_permission')
      .values({ user_group_key: String(group[0]?.key), permission: WorkspacePermissions.Merge })
      .execute()
    const shown = await editor.json<{ mayMerge: boolean }>(`${WORKSPACES}/${sale.key}/merge`)
    expect(shown.mayMerge).toBe(false)
    expect((await send(editor, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(404)
    expect(
      (await send(editor, 'POST', `${WORKSPACES}/merge`, { workspaces: [sale.key] })).status,
    ).toBe(404)
    expect(await titleOf(h, home)).toBe('Welcome')
    // The administrator is not in it, and merges it.
    const listed = await h.json<{ items: Array<{ key: string; mayMerge: boolean }> }>(WORKSPACES)
    expect(listed.items.find((w) => w.key === sale.key)?.mayMerge).toBe(true)
    expect((await send(h, 'POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(200)
    expect(await titleOf(h, home)).toBe('Sale on')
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
      blockers: ['"Home": title was changed in both the workspace and Main.'],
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
    // Story 447: Main first, neither a person's own nor named.
    expect(personal).toEqual({ main: false, [own.workspace.key]: true, [sale.key]: false })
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

// Story 463: a page with three fields, for what Main changed alone.
const THREE_FIELDS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    summary: { type: textstring, name: 'Summary' },
    intro: { type: textstring, name: 'Intro' },
  },
})
`

describe(`answering a page's conflicts keeps what Main changed without one (${dialectUnderTest}, story 463)`, () => {
  type Values = Partial<Record<'title' | 'summary' | 'intro', string>>
  async function twoSides() {
    const s = await site({}, THREE_FIELDS)
    /** Home as it is read, in a workspace when one is named. */
    const home = async (key: string, workspace?: string) => {
      const doc = (await (await s.read(s.h, key, workspace)).json()) as {
        values: Array<{ alias: string; value: unknown }>
        variants: Array<{ name: string }>
      }
      const values: Values = {}
      for (const v of doc.values) values[v.alias as keyof Values] = String(v.value ?? '')
      return { name: doc.variants[0]?.name, values }
    }
    /** Saves every field, as the back office does, with the name given. */
    const put = async (
      key: string,
      change: { name?: string; values: Values },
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
    // Main, meanwhile, renames it, and changes the title and summary.
    await put(key, {
      name: 'Home renamed',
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
    return { s, key, work, home, merge, answer }
  }

  test('answered mine: the workspace keeps its title and intro, and takes what Main changed alone', async () => {
    const { key, work, home, merge, answer } = await twoSides()
    await answer('mine')
    const inWorkspace = await home(key, work.key)
    expect(inWorkspace).toMatchObject({ name: 'Home renamed' })
    expect(inWorkspace.values).toEqual({ title: 'Mine', summary: 'Longer', intro: 'Mine too' })
    expect((await merge()).status).toBe(200)
    const shared = await home(key)
    expect(shared).toMatchObject({ name: 'Home renamed' })
    expect(shared.values).toEqual({ title: 'Mine', summary: 'Longer', intro: 'Mine too' })
  }, 30_000)

  test("answered theirs: Main's title, and still the workspace's own intro", async () => {
    const { key, home, merge, answer } = await twoSides()
    await answer('theirs')
    expect((await merge()).status).toBe(200)
    const shared = await home(key)
    expect(shared).toMatchObject({ name: 'Home renamed' })
    expect(shared.values).toEqual({ title: 'Theirs', summary: 'Longer', intro: 'Mine too' })
  }, 30_000)
})
