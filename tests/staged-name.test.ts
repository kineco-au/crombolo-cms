/**
 * Story 729: a staged change opens a workspace under its own name, a pushed workspace's being
 * the workspace's; a name an open workspace already has there is refused and nothing is staged,
 * but staging into one is not; `editable=true` lands it open to work in, for someone holding
 * Apply changes, on a site whose Main takes changes only from a workspace too; and a workspace is
 * renamed only to a name no other open workspace has.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, WorkspaceRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { stagedName } from '../packages/server/src/change-transfer.ts'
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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000729'

const PAGE_TS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    intro: { type: textstring, name: 'Intro' },
  },
})
`

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}, 30_000)

interface Bytes {
  bytes: Uint8Array
  sha: string
}

/** One copy of the site, holding Home as every copy began. */
async function site(options: { mainWorkspaceOnly?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'staged-name-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      publicDir: join(root, 'public'),
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      ...(options.mainWorkspaceOnly ? { mainWorkspaceOnly: true } : {}),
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
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = (who: Harness, method: string, path: string, body?: unknown, headers = {}) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const remote = (path: string, init: RequestInit = {}, who: Harness = h) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: who.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  const inWorkspace = (workspace?: string): Record<string, string> =>
    workspace ? { 'crombolo-workspace': workspace } : {}
  const publish = async (key: string) => {
    const published = await send(h, 'PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
  }
  // Where Main takes changes only from a workspace, Home is made in a workspace and merged.
  const begun = options.mainWorkspaceOnly
    ? ((await (await send(h, 'POST', WORKSPACES, { name: 'Begun' })).json()) as { key: string }).key
    : undefined
  const created = await send(
    h,
    'POST',
    `${V1}/document`,
    {
      id: HOME,
      documentType: { id: typeKey },
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
      variants: [{ culture: null, segment: null, name: 'Home' }],
    },
    inWorkspace(begun),
  )
  expect(created.status, await created.clone().text()).toBe(201)
  if (!begun) await publish(HOME)
  if (begun) {
    const merged = await send(h, 'POST', `${WORKSPACES}/${begun}/publish`, { accept: [] })
    expect(merged.status, await merged.clone().text()).toBe(200)
  }
  const read = async (workspace?: string) =>
    (await (
      await h.call(`${V1}/document/${HOME}`, { headers: inWorkspace(workspace) })
    ).json()) as {
      values: Array<{ alias: string; value: unknown }>
    }
  const field = async (alias: string, workspace?: string) =>
    (await read(workspace)).values.find((v) => v.alias === alias)?.value
  /** Saves Home's values, in a workspace when one is named, or published in Main. */
  const edit = async (values: Record<string, string>, workspace?: string) => {
    const document = (await read(workspace)) as Record<string, unknown> & {
      values: Array<{ alias: string; value: unknown }>
    }
    const merged = document.values.map((v) =>
      v.alias in values ? { ...v, value: values[v.alias] } : v,
    )
    for (const [alias, value] of Object.entries(values))
      if (!merged.some((v) => v.alias === alias))
        merged.push({ alias, culture: null, segment: null, value } as never)
    const saved = await send(
      h,
      'PUT',
      `${V1}/document/${HOME}`,
      { ...document, values: merged },
      inWorkspace(workspace),
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    if (!workspace) await publish(HOME)
  }
  const opened = async (name: string) => {
    const response = await send(h, 'POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  /** An open workspace as the change its merge will be. */
  const take = async (key: string): Promise<Bytes> => {
    const response = await remote(`workspaces/${key}/change`)
    expect(response.status, await response.clone().text()).toBe(200)
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      sha: response.headers.get('crombolo-sha256') as string,
    }
  }
  const put = (change: Bytes, query: string, who: Harness = h) =>
    remote(
      `changes${query}`,
      {
        method: 'PUT',
        body: change.bytes as Uint8Array<ArrayBuffer>,
        headers: { 'crombolo-sha256': change.sha, 'content-type': 'application/gzip' },
      },
      who,
    )
  const workspaces = new WorkspaceRepository(db)
  const openCount = async () => (await workspaces.all()).filter((w) => w.state === 'open').length
  const rename = (key: string, name: string) => send(h, 'PATCH', `${WORKSPACES}/${key}`, { name })
  const merge = async (key: string) => {
    const response = await send(h, 'POST', `${WORKSPACES}/${key}/publish`, { accept: [] })
    expect(response.status, await response.clone().text()).toBe(200)
  }
  return { h, send, remote, edit, field, opened, take, put, workspaces, openCount, rename, merge }
}

/**
 * A workspace made on a copy of the site, with `values` saved on Home, as its change. On
 * Postgres every site here is the one database, emptied: made before the site it is put to.
 */
async function pushedFrom(name: string, values: Record<string, string>) {
  const source = await site()
  const workspace = await source.opened(name)
  await source.edit(values, workspace.key)
  const bundle = await source.take(workspace.key)
  open.splice(open.indexOf(source.h), 1)
  await source.h.db.close()
  return bundle
}

describe(`a staged change named as its own (${dialectUnderTest}, story 729)`, () => {
  test('a change opens a workspace under its own name, or its key when it has none', () => {
    expect(stagedName([{ key: 'k1', name: 'Spring sale' }])).toBe('Spring sale')
    expect(stagedName([{ key: 'k1', name: null }])).toBe('k1')
    expect(
      stagedName([
        { key: 'k1', name: 'a' },
        { key: 'k2', name: 'b' },
      ]),
    ).toBe('2 changes')
  })

  test('a pushed workspace arrives under its own name, checked first, locked as it came', async () => {
    const change = await pushedFrom('Spring sale', { title: 'Spring' })
    const target = await site()
    const checked = await target.put(change, '?check=true')
    expect(checked.status, await checked.clone().text()).toBe(200)
    expect(((await checked.json()) as { name: string }).name).toBe('Spring sale')
    expect(await target.openCount()).toBe(0)

    const staged = await target.put(change, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const body = (await staged.json()) as { workspace: string; name: string }
    expect(body.name).toBe('Spring sale')
    const there = await target.workspaces.byKey(body.workspace)
    expect(there?.name).toBe('Spring sale')
    expect(there?.stagedReadOnly).toBe(true)
  }, 60_000)

  test('a name an open workspace already has is refused, checked or staged, and nothing is staged; into is not', async () => {
    const change = await pushedFrom('Autumn', { intro: 'Leaves' })
    const first = await pushedFrom('Spring sale', { title: 'Spring' })
    const target = await site()
    await target.opened('autumn')
    const before = await target.openCount()
    for (const query of ['?check=true', '?stage=true', '?stage=true&editable=true']) {
      const refused = await target.put(change, query)
      expect(refused.status).toBe(409)
      const body = (await refused.json()) as {
        refused: boolean
        nameTaken: string
        conflicts: Array<{ says: string }>
      }
      expect(body).toMatchObject({ refused: true, nameTaken: 'autumn' })
      expect(body.conflicts[0]?.says).toContain('"autumn"')
      expect(await target.openCount()).toBe(before)
    }

    // Staged into a staged change, the name is that workspace's, and nothing is refused.
    const landed = await target.put(first, '?stage=true')
    expect(landed.status, await landed.clone().text()).toBe(200)
    const staged = (await landed.json()) as { workspace: string }
    const into = await target.put(change, `?stage=true&into=${staged.workspace}`)
    expect(into.status, await into.clone().text()).toBe(200)
    expect(((await into.json()) as { workspace: string }).workspace).toBe(staged.workspace)
    expect((await target.workspaces.byKey(staged.workspace))?.stagedChanges).toHaveLength(2)
  }, 90_000)

  test('editable=true lands it open to work in; without Apply changes it is refused, naming it, and nothing is staged', async () => {
    const change = await pushedFrom('Spring sale', { title: 'Spring' })
    const target = await site()
    // Signed in to the same server, so its database is the site's own, closed with it.
    const writer = await signInAsGroup(target.h, 'writer')
    const refused = await target.put(change, '?stage=true&editable=true', writer)
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { detail: string }).detail).toContain('Apply changes')
    expect(await target.openCount()).toBe(0)

    const staged = await target.put(change, '?stage=true&editable=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    const there = await target.workspaces.byKey(workspace)
    expect(there).toMatchObject({ name: 'Spring sale', stagedReadOnly: false })
  }, 60_000)

  test('where Main takes changes only from a workspace, a workspace landed open is worked in and merged', async () => {
    const change = await pushedFrom('Spring sale', { title: 'Spring' })
    const target = await site({ mainWorkspaceOnly: true })
    const staged = await target.put(change, '?stage=true&editable=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    await target.edit({ intro: 'Worked in there' }, workspace)
    expect(await target.field('title')).toBe('Welcome')
    await target.merge(workspace)
    expect(await target.field('title')).toBe('Spring')
    expect(await target.field('intro')).toBe('Worked in there')
  }, 90_000)

  test('a workspace is renamed only to a name no other open workspace has, and never to Main', async () => {
    const target = await site()
    const spring = await target.opened('Spring sale')
    const autumn = await target.opened('Autumn')
    const taken = await target.rename(autumn.key, 'SPRING SALE')
    expect(taken.status).toBe(400)
    expect(((await taken.json()) as { message: string }).message).toContain('"Spring sale"')
    expect((await target.rename(autumn.key, 'Main')).status).toBe(400)
    expect((await target.workspaces.byKey(autumn.key))?.name).toBe('Autumn')
    // Its own name, in another case, is no other workspace's.
    const own = await target.rename(spring.key, 'Spring Sale')
    expect(own.status, await own.clone().text()).toBe(200)
    expect((await target.workspaces.byKey(spring.key))?.name).toBe('Spring Sale')
  }, 60_000)
})
