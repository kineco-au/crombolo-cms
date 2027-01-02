/**
 * Story 730: a workspace linked to its copy on another site. Between two running sites, each
 * push and pull updates the one workspace at the other end, three ways from what the two last
 * agreed, however it stands there: what both changed alike is no conflict, what they changed
 * apart is one, settled where it arrived. Nothing is merged by it, nothing is skipped as held,
 * and once either end is merged or discarded the link ends.
 */

import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions, RemotePermissions, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ContentTypeRepository,
  cromboloPlan,
  DocumentRepository,
  keptPlacesMigration,
  LinkedWorkspaceRepository,
  Locks,
  linkedWorkspacesMigration,
  migrate,
  pauseWrites,
  resumeWrites,
  UserGroupRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
  WriteRejectedError,
} from '@crombolo/data'
import { encodePng, REMOTE_API_PATH } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { beside, dropBesides } from './support/beside.ts'
import { dialectUnderTest, migratedDb, undoLinkedWorkspaces } from './support/db.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000730'
const VIEW = 'components/content-types/contentPage.tsx'
const NO_VIEW = 'stylesheets/notes.css'
const KEPT = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((n) => `// ${n}`)
const view = (lines = KEPT) =>
  `${lines.join('\n')}\nexport default function Page() {\n  return <main />\n}\n`

const PAGE_TS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    intro: { type: textstring, name: 'Intro' },
  },
})
`
const REVIEW = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const review = workflow({
  name: 'Review',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: false,
  selfApproval: 'allowed',
  stages: [{ alias: 'admin', name: 'Admin', approvers: ['admin'], sendBack: 'editor' }],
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
afterAll(dropBesides, 120_000)

interface Link {
  revision: number
  agreed: unknown
  toSend: number
  toBring: number
}
interface Answer {
  workspace: string | null
  name?: string
  conflicts: Array<{ says: string }>
  pages: Array<{ name: string; action: string }>
  files: Array<{ path: string }>
  refused?: boolean
  code?: string
  sentBy?: { name: string; you: boolean }
  link?: Link
}

/** One copy of the site, holding Home as every copy began. */
async function site(name: string, options: { review?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'linked-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    [VIEW]: view(),
    ...(options.review ? { 'components/workflows/review.ts': REVIEW } : {}),
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteName: name,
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
  await giveAdminsInstallCode(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = (
    method: string,
    path: string,
    body?: unknown,
    workspace?: string,
    who: Harness = h,
  ) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const remote = (path: string, init: RequestInit = {}, who: Harness = h) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: who.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  const publish = async (key: string) =>
    ok(
      await send('PUT', `${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }),
    )
  const make = async (
    key: string,
    called: string,
    values: Record<string, string>,
    workspace?: string,
    parent?: string,
    live = true,
  ) => {
    await ok(
      await send(
        'POST',
        `${V1}/document`,
        {
          id: key,
          documentType: { id: typeKey },
          parent: parent ? { id: parent } : null,
          values: Object.entries(values).map(([alias, value]) => ({
            alias,
            culture: null,
            segment: null,
            value,
          })),
          variants: [{ culture: null, segment: null, name: called }],
        },
        workspace,
      ),
      201,
    )
    if (live && !workspace) await publish(key)
  }
  const openWorkspace = async (called: string) =>
    (
      (await (await ok(await send('POST', WORKSPACES, { name: called }), 201)).json()) as {
        key: string
      }
    ).key
  const merge = async (key: string) =>
    ok(await send('POST', `${WORKSPACES}/${key}/publish`, { accept: ['page-deleted'] }))
  // A page a workflow covers is a draft in Main from before it did.
  await make(HOME, 'Home', { title: 'Welcome' }, undefined, undefined, !options.review)
  const read = async (workspace?: string, key = HOME) => {
    const response = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    return response.ok
      ? ((await response.json()) as Record<string, unknown> & {
          values: Array<{ alias: string; value: unknown }>
          variants: Array<{ name: string }>
          isTrashed?: boolean
        })
      : undefined
  }
  const field = async (alias: string, workspace?: string, key = HOME) =>
    (await read(workspace, key))?.values.find((v) => v.alias === alias)?.value
  /** Saves values, in a workspace when one is named, or published in Main. */
  const edit = async (values: Record<string, string>, workspace?: string, key = HOME) => {
    const document = await read(workspace, key)
    if (!document) throw new Error('no page')
    const kept = document.values.filter((v) => !(v.alias in values))
    await ok(
      await send(
        'PUT',
        `${V1}/document/${key}`,
        {
          ...document,
          values: [
            ...kept,
            ...Object.entries(values).map(([alias, value]) => ({
              alias,
              culture: null,
              segment: null,
              value,
            })),
          ],
        },
        workspace,
      ),
    )
    if (!workspace) await publish(key)
  }
  /** An image made in a workspace: its address, as its file has it. */
  const image = async (called: string, workspace: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    const png = encodePng({ width: 2, height: 2, data: new Uint8Array(16).fill(200) })
    form.set('File', new File([png as Uint8Array<ArrayBuffer>], `${called}.png`))
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    const made = await ok(
      await send(
        'POST',
        `${V1}/media`,
        {
          mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
          parent: null,
          values: [
            {
              alias: 'umbracoFile',
              culture: null,
              segment: null,
              value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
            },
          ],
          variants: [{ culture: null, segment: null, name: called }],
        },
        workspace,
      ),
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    const media = (await (
      await ok(await send('GET', `${V1}/media/${key}`, undefined, workspace))
    ).json()) as { values: Array<{ alias: string; value: { src: string } }> }
    return media.values.find((v) => v.alias === 'umbracoFile')?.value.src as string
  }
  const served = async (src: string) =>
    (await h.server.fetch(new Request(`${ORIGIN}${src}`))).status
  const workspaces = new WorkspaceRepository(db)
  const files = new WorkspaceFileRepository(db)
  const idOf = async (key: string) => (await workspaces.byKey(key))?.id as number
  const write = async (key: string, path: string, text: string | null) =>
    files.write(await idOf(key), path, text, 'none')
  const text = async (key: string, path = VIEW) => (await files.held(await idOf(key), path))?.text
  const parentOf = async (workspace: string, key: string) =>
    (await new DocumentRepository(db, { workspace: await idOf(workspace) }).byKey(key))?.parentKey
  const link = async (key: string, who: Harness = h) =>
    (await (await send('GET', `${WORKSPACES}/${key}/link`, undefined, undefined, who)).json()) as {
      workspace?: { state: string }
      link: {
        site: { name: string }
        workspace: string
        name: string
        revision: number
        toSend: number
        toBring: number
        conflicts: number
      } | null
      ended?: { how: string }
    }
  const plan = async (key: string) =>
    (await (await ok(await send('GET', `${WORKSPACES}/${key}/publish`))).json()) as {
      conflicts: Array<{ field: string }>
      linked?: Array<{
        site: string
        kind: string
        key: string
        field?: string
        mine: unknown
        theirs: unknown
        base: unknown
        words?: string
      }>
    }
  const settle = async (key: string, page: string, answers: Record<string, string>) =>
    send('POST', `${WORKSPACES}/${key}/conflicts`, { page, answers, linked: true })
  const settleFile = async (key: string, answer: Record<string, string>) =>
    send('POST', `${WORKSPACES}/${key}/files/resolve`, { ...answer, linked: true })
  return {
    name,
    root,
    h,
    db,
    send,
    ok,
    remote,
    make,
    publish,
    openWorkspace,
    merge,
    read,
    field,
    edit,
    workspaces,
    write,
    text,
    parentOf,
    image,
    served,
    link,
    plan,
    settle,
    settleFile,
  }
}
type Site = Awaited<ReturnType<typeof site>>

/** One push or pull, as the command line makes it: taken from one end, sent to the other. */
async function exchange(
  from: Site,
  key: string,
  to: Site,
  options: { query?: string; who?: Harness; record?: boolean } = {},
): Promise<Answer & { status: number }> {
  const linked = (await from.link(key)).link
  const taken = await from.ok(await from.remote(`workspaces/${key}/change?linked=true`))
  const link = {
    workspace: key,
    name: (await from.workspaces.byKey(key))?.name,
    site: { name: from.name, address: `https://${from.name}`, environment: 'production' },
    ...(linked ? { to: linked.workspace, revision: linked.revision } : {}),
  }
  const answered = await to.remote(
    `changes?${options.query ?? 'stage=true'}&link=${encodeURIComponent(JSON.stringify(link))}`,
    {
      method: 'PUT',
      body: new Uint8Array(await taken.arrayBuffer()) as Uint8Array<ArrayBuffer>,
      headers: {
        'crombolo-sha256': taken.headers.get('crombolo-sha256') as string,
        'content-type': 'application/gzip',
      },
    },
    options.who,
  )
  const body = (await answered.json()) as Answer
  if (body.link && body.workspace && options.record !== false) {
    const { toSend, revision, agreed } = body.link
    await from.ok(
      await from.send('PUT', `${WORKSPACES}/${key}/link`, {
        workspace: body.workspace,
        name: body.name,
        site: { name: to.name, address: `https://${to.name}`, environment: 'production' },
        revision,
        agreed,
        toBring: toSend,
      }),
    )
  }
  return { ...body, status: answered.status }
}

/** Two copies of the site, a workspace begun on the first and pushed open to work in. */
async function linkedPair(options: Parameters<typeof site>[1] = {}, first = { title: 'Spring' }) {
  const here = await site('dev.example')
  const there = await beside(() => site('staging.example', options))
  const mine = await here.openWorkspace('Spring')
  await here.edit(first, mine)
  const pushed = await exchange(here, mine, there, { query: 'stage=true&editable=true' })
  expect(pushed, JSON.stringify(pushed)).toMatchObject({ status: 200, name: 'Spring' })
  return { here, there, mine, theirs: pushed.workspace as string }
}

const counts = async (s: Site, key: string) => {
  const { link } = await s.link(key)
  return link && { toSend: link.toSend, toBring: link.toBring, conflicts: link.conflicts }
}
const EVEN = { toSend: 0, toBring: 0, conflicts: 0 }

describe(`migration 157, linked workspaces (${dialectUnderTest})`, () => {
  test('ships in 0.108.0, makes the table, and is undone and applied again', async () => {
    expect(linkedWorkspacesMigration).toMatchObject({
      name: 'AddLinkedWorkspaces',
      kind: 'expand',
      release: '0.108.0',
    })
    const db = await migratedDb()
    try {
      expect(await new LinkedWorkspaceRepository(db).ended()).toEqual([])
      await undoLinkedWorkspaces(db)
      await db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
        linkedWorkspacesMigration.from,
        keptPlacesMigration.to,
      ])
      await expect(new LinkedWorkspaceRepository(db).ended()).rejects.toThrow()
      await migrate(db, cromboloPlan, { by: 'test' })
      expect((await new LinkedWorkspaceRepository(db).openLinks()).size).toBe(0)
    } finally {
      await db.close()
    }
  }, 60_000)
})

describe(`a workspace linked to its copy on another site (${dialectUnderTest}, story 730)`, () => {
  test('a schema.ts pushed goes by its own site’s version, and one that differs in that alone is not sent (story 927)', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    for (const name of ['Sheet', 'Leaf']) {
      const other = await there.openWorkspace(name)
      const path = 'components/content-types/contentPage.type.ts'
      await there.write(other, path, PAGE_TS.replace("name: 'Page'", `name: '${name}'`))
      await there.merge(other)
    }
    const settings = (version: string, more = '') =>
      SCHEMA_TS.replace("version: '1.0.0',\n", `version: '${version}',\n${more}`)
    const path = 'schema/schema.ts'
    await here.write(mine, path, settings('4.0.0'))
    expect((await exchange(here, mine, there)).files).toEqual([])
    const urls = '  urls: {\n    hideTopLevel: false,\n  },\n'
    await here.write(mine, path, settings('4.0.0', urls))
    const pushed = await exchange(here, mine, there)
    expect(pushed).toMatchObject({ status: 200, conflicts: [], files: [{ path }] })
    expect(await counts(here, mine)).toEqual(EVEN)
    await there.merge(theirs)
    expect(readFileSync(join(there.root, path), 'utf8')).toBe(settings('1.3.0', urls))
  }, 60_000)

  test('a first push links both ends; trips each way with edits on both sides update the one workspace', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    expect((await here.link(mine)).link).toMatchObject({
      site: { name: 'staging.example' },
      workspace: theirs,
      name: 'Spring',
      ...EVEN,
    })
    expect((await there.link(theirs)).link).toMatchObject({
      site: { name: 'dev.example' },
      workspace: mine,
      ...EVEN,
    })

    // Edited on both sides between trips: another field there, a file and the title here.
    await there.edit({ intro: 'From the team' }, theirs)
    await here.edit({ title: 'Spring sale' }, mine)
    await here.write(mine, VIEW, view(['// one, here', ...KEPT.slice(1)]))
    expect(await counts(here, mine)).toEqual({ toSend: 2, toBring: 0, conflicts: 0 })
    const second = await exchange(here, mine, there)
    expect(second).toMatchObject({ status: 200, workspace: theirs, conflicts: [] })
    expect(second.pages.map((p) => p.name)).toEqual(['Home'])
    expect(second.files.map((f) => f.path)).toEqual([VIEW])
    expect(await there.field('title', theirs)).toBe('Spring sale')
    expect(await there.field('intro', theirs)).toBe('From the team')
    expect(await there.text(theirs)).toContain('// one, here')
    expect(await counts(here, mine)).toEqual({ toSend: 0, toBring: 1, conflicts: 0 })
    expect(await counts(there, theirs)).toEqual({ toSend: 1, toBring: 0, conflicts: 0 })

    // The same file on both sides, in lines apart: merged, and no conflict.
    await there.write(theirs, VIEW, view(['// one, here', ...KEPT.slice(1, -1), '// seven, there']))
    const back = await exchange(there, theirs, here)
    expect(back).toMatchObject({ status: 200, workspace: mine, conflicts: [] })
    expect(await here.field('intro', mine)).toBe('From the team')
    expect(await here.field('title', mine)).toBe('Spring sale')
    expect(await here.text(mine)).toContain('// seven, there')
    expect(await counts(here, mine)).toEqual(EVEN)
    expect(await counts(there, theirs)).toEqual(EVEN)

    await here.write(mine, VIEW, view(['// one, again', ...KEPT.slice(1, -1), '// seven, there']))
    await there.write(theirs, VIEW, view(['// one, here', ...KEPT.slice(1, -1), '// seven, again']))
    expect((await exchange(here, mine, there)).conflicts).toEqual([])
    expect(await there.text(theirs)).toBe(
      view(['// one, again', ...KEPT.slice(1, -1), '// seven, again']),
    )
    expect(await counts(here, mine)).toEqual({ toSend: 0, toBring: 1, conflicts: 0 })
    await exchange(there, theirs, here)
    expect(await here.text(mine)).toBe(await there.text(theirs))

    // Nothing reached either Main, and each side has the one workspace.
    for (const s of [here, there]) {
      expect(await s.field('title')).toBe('Welcome')
      expect((await s.workspaces.all()).filter((w) => w.state === 'open')).toHaveLength(1)
    }
  }, 120_000)

  test('each end has a change of its own, opened to work in or not (story 1147)', async () => {
    const said = async (at: Site, key: string) =>
      (
        (await (await at.ok(await at.send('GET', `${WORKSPACES}/${key}`))).json()) as {
          change: object
        }
      ).change
    const { here, there, mine, theirs } = await linkedPair()
    expect(await said(here, mine)).toEqual({ id: mine, key: mine, state: 'open' })
    expect(await said(there, theirs)).toEqual({ id: theirs, key: theirs, state: 'open' })
    const looked = await here.openWorkspace('Looked at')
    await here.edit({ intro: 'Looked at' }, looked)
    const { workspace } = await exchange(here, looked, there)
    const staged = workspace as string
    expect(await said(there, staged)).toEqual({ id: staged, key: staged, state: 'open' })
    await there.merge(staged)
    expect(await said(there, staged)).toEqual({ id: staged, key: staged, state: 'published' })
    expect(await said(here, looked)).toEqual({ id: looked, key: looked, state: 'open' })
  }, 60_000)

  test('changed alike is no conflict; changed apart is one where it arrived, settled either way', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    await here.edit({ title: 'Same', intro: 'Ours' }, mine)
    await there.edit({ title: 'Same', intro: 'Theirs' }, theirs)
    const pushed = await exchange(here, mine, there)
    expect(pushed.status).toBe(409)
    expect(pushed.conflicts.map((c) => c.says)).toEqual([
      `"Spring": "Home": intro was changed here since. Choose which to keep in the workspace's conflicts.`,
    ])
    expect(await there.field('intro', theirs)).toBe('Theirs')
    const { linked, conflicts } = await there.plan(theirs)
    expect(conflicts).toEqual([])
    expect(linked).toEqual([
      {
        site: 'dev.example',
        kind: 'page',
        key: HOME,
        name: 'Home',
        field: 'intro||',
        base: null,
        mine: 'Theirs',
        theirs: 'Ours',
        words: 'intro',
        against: expect.any(String),
      } as never,
    ])
    expect(await counts(there, theirs)).toEqual({ toSend: 0, toBring: 0, conflicts: 1 })
    expect(await counts(here, mine)).toEqual(EVEN)
    // Until it is settled the workspace does not merge, and it is not sent back.
    const refused = await there.send('POST', `${WORKSPACES}/${theirs}/publish`, { accept: [] })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { blockers: string[] }).blockers).toEqual([
      '"Home": intro was changed in both the workspace and its copy on dev.example.',
    ])
    expect((await exchange(there, theirs, here)).conflicts).toEqual([])
    expect(await here.field('intro', mine)).toBe('Ours')

    // Kept as it is there, it is what the other end takes next.
    await there.ok(await there.settle(theirs, HOME, { 'intro||': 'mine' }))
    expect(await counts(there, theirs)).toEqual({ toSend: 1, toBring: 0, conflicts: 0 })
    expect((await exchange(there, theirs, here)).conflicts).toEqual([])
    expect(await here.field('intro', mine)).toBe('Theirs')

    // Met here by a pull this time, and the other end's taken.
    await here.edit({ title: 'Here' }, mine)
    await there.edit({ title: 'There' }, theirs)
    expect((await exchange(there, theirs, here)).conflicts).toHaveLength(1)
    expect((await here.plan(mine)).linked).toMatchObject([
      { site: 'staging.example', mine: 'Here', theirs: 'There', base: 'Same' },
    ])
    await here.ok(await here.settle(mine, HOME, { 'title||': 'theirs' }))
    expect(await here.field('title', mine)).toBe('There')
    expect(await counts(here, mine)).toEqual(EVEN)
    expect((await here.plan(mine)).linked).toBeUndefined()
    expect((await here.settle(mine, HOME, { 'title||': 'theirs' })).status).toBe(404)
  }, 120_000)

  test('a file both changed in the same lines is a conflict, settled by a side or a text', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const both = async (n: string) => {
      await here.write(mine, VIEW, view([`// here ${n}`, ...KEPT.slice(1)]))
      await there.write(theirs, VIEW, view([`// there ${n}`, ...KEPT.slice(1)]))
      const pushed = await exchange(here, mine, there)
      expect(pushed.conflicts.map((c) => c.says)[0]).toContain(`${VIEW} was changed here since`)
    }
    await both('1')
    expect((await there.plan(theirs)).linked).toMatchObject([{ kind: 'file', key: VIEW }])
    expect((await there.settleFile(theirs, { path: VIEW, side: 'theirs' })).status).toBe(200)
    expect(await there.text(theirs)).toContain('// here 1')
    expect(await counts(there, theirs)).toEqual(EVEN)

    await both('2')
    const marked = await there.settleFile(theirs, { path: VIEW, text: '<<<<<<< mine\n' })
    expect(marked.status).toBe(400)
    const joined = view(['// both 2', ...KEPT.slice(1)])
    expect((await there.settleFile(theirs, { path: VIEW, text: joined })).status).toBe(200)
    expect(await there.text(theirs)).toBe(joined)
    await exchange(there, theirs, here)
    expect(await here.text(mine)).toBe(joined)
    expect((await there.settleFile(theirs, { path: VIEW, side: 'mine' })).status).toBe(409)
  }, 120_000)

  test('a type both changed is merged as a type, and a property changed two ways is asked', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const TYPE = 'components/content-types/contentPage.type.ts'
    const adding = (alias: string, type = PAGE_TS) =>
      type.replace(
        "    intro: { type: textstring, name: 'Intro' },\n",
        (line) => `${line}    ${alias}: { type: textstring, name: '${alias}' },\n`,
      )
    await here.write(mine, TYPE, adding('outro'))
    await there.write(theirs, TYPE, adding('aside'))
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    const both = (await there.text(theirs, TYPE)) as string
    expect(both).toContain('outro:')
    expect(both).toContain('aside:')
    await exchange(there, theirs, here)
    expect(await here.text(mine, TYPE)).toBe(both)

    await here.write(mine, TYPE, both.replace("name: 'Title'", "name: 'Heading'"))
    await there.write(theirs, TYPE, both.replace("name: 'Title'", "name: 'Headline'"))
    expect((await exchange(here, mine, there)).conflicts).toHaveLength(1)
    expect(await there.text(theirs, TYPE)).toContain("name: 'Headline'")
  }, 120_000)

  /** Two linked ends that both have a page and one to sign in on, and what is done to the page. */
  const withClub = async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const [page, login] = [crypto.randomUUID(), crypto.randomUUID()]
    for (const s of [here, there]) {
      for (const name of ['Friends', 'Staff'])
        await s.ok(await s.send('POST', `${V1}/member-group`, { name }), 201)
      await s.make(page, 'Club', { title: 'Club' })
      await s.make(login, 'Sign in', { title: 'Sign in' })
    }
    const close = async (s: Site, workspace: string, group: string, again = false) =>
      s.ok(
        await s.send(
          again ? 'PUT' : 'POST',
          `${V1}/document/${page}/public-access`,
          {
            memberUserNames: [],
            memberGroupNames: [group],
            loginDocument: { id: login },
            errorDocument: { id: login },
          },
          workspace,
        ),
        again ? 200 : 201,
      )
    const bin = async (s: Site, workspace: string) =>
      s.ok(await s.send('PUT', `${V1}/document/${page}/move-to-recycle-bin`, undefined, workspace))
    const unbin = async (s: Site, workspace: string) =>
      s.workspaces.takeOut(
        (await s.workspaces.byKey(workspace))?.id as number,
        (await new DocumentRepository(s.db).nodes.byKey(page))?.id as number,
        ['trash'],
      )
    const push = async () => {
      const pushed = await exchange(here, mine, there)
      expect(pushed.status, JSON.stringify(pushed)).toBe(pushed.conflicts.length > 0 ? 409 : 200)
      return pushed.conflicts.map(({ says }) => says).join(' ')
    }
    /** Publishes it there, and answers who may see the page in that recycle bin. */
    const binnedFor = async () => {
      await there.merge(theirs)
      expect((await there.read(undefined, page))?.isTrashed).toBe(true)
      const rule = await there.send('GET', `${V1}/document/${page}/public-access`)
      if (rule.status === 404) return []
      return ((await rule.json()) as { groups: Array<{ name: string }> }).groups.map((g) => g.name)
    }
    return { here, there, mine, theirs, page, close, bin, unbin, push, binnedFor }
  }

  for (const before of ['nothing', 'its rule', 'its deletion'] as const)
    test(`a page closed to members and deleted is for them in the bin there, where ${before} was pushed before (story 1375)`, async () => {
      const { here, there, mine, theirs, close, bin, unbin, push, binnedFor } = await withClub()
      if (before === 'its rule') {
        await close(here, mine, 'Friends')
        expect(await push()).toBe('')
      }
      if (before === 'its deletion') {
        await bin(here, mine)
        expect(await push()).toBe('')
        await unbin(here, mine)
      }
      if (before !== 'its rule') await close(here, mine, 'Friends')
      await bin(here, mine)
      expect(await push()).toBe('')
      expect(await push()).toBe('')
      expect(await counts(here, mine)).toEqual(EVEN)
      expect((await exchange(there, theirs, here)).conflicts).toEqual([])
      expect(await counts(there, theirs)).toEqual(EVEN)
      expect(await binnedFor()).toEqual(['Friends'])
    }, 60_000)

  test('deleted at both ends and closed to others at each, a page stays as that end has it, and is said (story 1375)', async () => {
    const { here, there, mine, theirs, close, bin, push, binnedFor } = await withClub()
    await close(here, mine, 'Friends')
    await bin(here, mine)
    await close(there, theirs, 'Staff')
    await bin(there, theirs)
    for (let n = 0; n < 2; n++)
      expect(await push()).toContain('who may see it was changed here since')
    expect(await binnedFor()).toEqual(['Staff'])
  }, 60_000)

  test('closed again after both agreed who may see it, a deleted page follows (story 1375)', async () => {
    const { here, mine, close, bin, unbin, push, binnedFor } = await withClub()
    await close(here, mine, 'Friends')
    await bin(here, mine)
    expect(await push()).toBe('')
    await unbin(here, mine)
    await close(here, mine, 'Staff', true)
    await bin(here, mine)
    expect(await push()).toBe('')
    expect(await binnedFor()).toEqual(['Staff'])
  }, 60_000)

  test('a deletion that waits for an answer brings who may see the page with it (story 1375)', async () => {
    const { here, there, mine, theirs, page, close, bin, push, binnedFor } = await withClub()
    await there.edit({ title: 'Edited there' }, theirs, page)
    await close(here, mine, 'Friends')
    await bin(here, mine)
    expect(await push()).toContain('was changed here since')
    await there.ok(await there.settle(theirs, page, { '@deleted': 'theirs' }))
    expect(await binnedFor()).toEqual(['Friends'])
  }, 60_000)

  test('media a push carries is held with the linked workspace until its merge', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const src = await here.image('Banner', mine)
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    const held = join(there.root, 'media', '.staged', theirs, src.replace(/^\/media\//, ''))
    expect(existsSync(held)).toBe(true)
    expect(await there.served(src)).toBe(404)
    expect(await counts(here, mine)).toEqual(EVEN)
    await there.merge(theirs)
    expect(await there.served(src)).toBe(200)
    expect(existsSync(held)).toBe(false)
  }, 120_000)

  test('a field Main there changed since is asked against Main, beside the link', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    // Home, which the workspace there holds a copy of: its merge asks.
    await there.edit({ intro: 'Main there' })
    await here.edit({ intro: 'New here' }, mine)
    expect((await exchange(here, mine, there)).conflicts).toEqual([])
    const { conflicts, linked } = await there.plan(theirs)
    expect(conflicts.map((c) => c.field)).toEqual(['intro||'])
    expect(linked).toBeUndefined()
    expect(await counts(here, mine)).toEqual(EVEN)
    // Undone here, it is Main's there again, with nothing to ask.
    await here.edit({ intro: '' }, mine)
    expect((await exchange(here, mine, there)).conflicts).toEqual([])
    expect((await there.plan(theirs)).conflicts).toEqual([])

    // A page the workspace there has not touched: said as it is pushed, and undone alike.
    const news = crypto.randomUUID()
    for (const s of [here, there]) await s.make(news, 'News', { title: 'News' })
    await there.edit({ title: 'Main there' }, undefined, news)
    await here.edit({ title: 'New here' }, mine, news)
    expect((await exchange(here, mine, there)).conflicts.map((c) => c.says)).toEqual([
      `"Spring": "News": title was changed here since. Choose which to keep in the workspace's conflicts.`,
    ])
    expect((await there.plan(theirs)).conflicts.map((c) => c.field)).toEqual(['title||'])
    expect(await counts(here, mine)).toEqual(EVEN)
    await here.ok(await here.send('DELETE', `${WORKSPACES}/${mine}/changes/${news}`), 204)
    expect((await exchange(here, mine, there)).conflicts).toEqual([])
    expect((await there.plan(theirs)).conflicts).toEqual([])
    expect(await counts(here, mine)).toEqual(EVEN)
  }, 120_000)

  test('a draft in Main stays a draft at both ends; linked it is not sent, exported it goes as its publish here would take it (story 926)', async () => {
    aboutMain('1123')
    const here = await site('dev.example')
    const there = await beside(() => site('staging.example'))
    for (const linked of [true, false]) {
      const page = crypto.randomUUID()
      for (const s of [here, there])
        await s.make(page, linked ? 'Linked' : 'Exported', { title: 'Began', intro: 'Began' })
      const drafted = async (s: Site, intro: string) => {
        const doc = await s.read(undefined, page)
        const values = doc?.values.map((v) => (v.alias === 'intro' ? { ...v, value: intro } : v))
        await s.ok(await s.send('PUT', `${V1}/document/${page}`, { ...doc, values }))
      }
      const standing = async (s: Site) => {
        const docs = new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState })
        const live = (await docs.byKeyLive(page))?.values
        return ['title', 'intro'].map((alias) => live?.find((v) => v.alias === alias)?.value)
      }
      const both = async (s: Site) => [
        await standing(s),
        [await s.field('title', undefined, page), await s.field('intro', undefined, page)],
      ]
      await drafted(here, 'Drafted here')
      if (linked) await drafted(there, 'Drafted there')
      const mine = await here.openWorkspace('Spring')
      await here.edit({ title: 'There' }, mine, page)
      const was = [await both(here), await both(there)]
      let theirs: string
      if (linked) {
        const pushed = await exchange(here, mine, there)
        expect(pushed.conflicts).toEqual([])
        theirs = pushed.workspace as string
      } else {
        const taken = await here.ok(await here.remote(`workspaces/${mine}/change`))
        const answered = await there.remote('changes?stage=true', {
          method: 'PUT',
          body: new Uint8Array(await taken.arrayBuffer()) as Uint8Array<ArrayBuffer>,
          headers: {
            'crombolo-sha256': taken.headers.get('crombolo-sha256') as string,
            'content-type': 'application/gzip',
          },
        })
        theirs = ((await (await there.ok(answered)).json()) as Answer).workspace as string
      }
      expect([await both(here), await both(there)]).toEqual(was)
      expect(await there.field('title', theirs, page)).toBe('There')
      if (!linked) {
        expect(await there.field('intro', theirs, page)).toBe('Drafted here')
        continue
      }
      const publish = (accept: string[]) =>
        there.send('POST', `${WORKSPACES}/${theirs}/publish`, { accept })
      const refused = await publish([])
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('were not published')
      expect(await both(there)).toEqual(was[1] as never)
      await there.ok(await publish(['publishes-shared-draft']))
      const now = ['There', 'Drafted there']
      expect(await both(there)).toEqual([now, now])
      expect(await both(here)).toEqual(was[0] as never)
    }
  }, 120_000)

  test('pages made, moved, deleted and undone travel, and a page one end deleted and the other changed is asked', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const [about, team] = [crypto.randomUUID(), crypto.randomUUID()]
    await here.make(about, 'About', { title: 'About us' }, mine)
    await here.make(team, 'Team', { title: 'The team' }, mine, about)
    await here.write(mine, NO_VIEW, 'a {}\n')
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    expect(await there.field('title', theirs, team)).toBe('The team')
    expect(await there.text(theirs, NO_VIEW)).toBe('a {}\n')
    expect(await counts(here, mine)).toEqual(EVEN)
    expect(await counts(there, theirs)).toEqual(EVEN)

    // Edited there and here in fields apart, and moved here.
    await there.edit({ intro: 'Who we are' }, theirs, team)
    await here.ok(await here.send('PUT', `${V1}/document/${team}/move`, { target: null }, mine))
    await here.write(mine, NO_VIEW, null)
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    expect(await there.parentOf(theirs, team)).toBeNull()
    expect((await there.text(theirs, NO_VIEW)) ?? null).toBeNull()
    await exchange(there, theirs, here)
    expect(await here.field('intro', mine, team)).toBe('Who we are')

    // Home's change undone here is undone there.
    await here.ok(await here.send('DELETE', `${WORKSPACES}/${mine}/changes/${HOME}`), 204)
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    expect(await there.field('title', theirs)).toBe('Welcome')
    expect(await counts(here, mine)).toEqual(EVEN)
    expect(await counts(there, theirs)).toEqual(EVEN)

    // Deleted there, untouched here: gone here too.
    await there.ok(
      await there.send('PUT', `${V1}/document/${about}/move-to-recycle-bin`, undefined, theirs),
    )
    expect(await exchange(there, theirs, here)).toMatchObject({ status: 200, conflicts: [] })
    expect((await here.link(mine)).link).toMatchObject(EVEN)
    // Deleted here, changed there: asked there, and kept.
    await here.ok(
      await here.send('PUT', `${V1}/document/${team}/move-to-recycle-bin`, undefined, mine),
    )
    await there.edit({ title: 'The whole team' }, theirs, team)
    expect((await exchange(here, mine, there)).conflicts[0]?.says).toContain(
      'whether it is deleted was changed here since',
    )
    await there.ok(await there.settle(theirs, team, { '@deleted': 'mine' }))
    expect(await exchange(there, theirs, here)).toMatchObject({ status: 200, conflicts: [] })
    expect(await here.field('title', mine, team)).toBe('The whole team')
    expect(await counts(here, mine)).toEqual(EVEN)
  }, 120_000)

  test('a deletion undone at one end, of what Main has in the bin at the other: what was made in it there is not in there (story 1163)', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const [guide, made] = [crypto.randomUUID(), crypto.randomUUID()]
    for (const s of [here, there]) await s.make(guide, 'Guide', { title: 'Guide' })
    await there.make(made, 'Made', { title: 'Made there' }, theirs, guide)
    await here.ok(
      await here.send('PUT', `${V1}/document/${guide}/move-to-recycle-bin`, undefined, mine),
    )
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    await there.ok(await there.send('PUT', `${V1}/document/${guide}/move-to-recycle-bin`))

    await here.ok(await here.send('DELETE', `${WORKSPACES}/${mine}/changes/${guide}`), 204)
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    const id = (await there.workspaces.byKey(theirs))?.id as number
    expect(await there.workspaces.pending(id)).toMatchObject([{ key: made, kind: 'orphaned' }])
    const page = await new DocumentRepository(there.db, { workspace: id }).byKey(made)
    expect(page).toMatchObject({ parentKey: null, isTrashed: false })
  }, 120_000)

  for (const how of ['move', 'move-to-recycle-bin'])
    test(`undone at one end, a ${how} leaves it where Main has it among the others at the other (story 1163)`, async () => {
      const { here, there, mine, theirs } = await linkedPair()
      const [a, b, c, d] = Array.from({ length: 4 }, () => crypto.randomUUID()) as [
        string,
        string,
        string,
        string,
      ]
      for (const s of [here, there]) {
        await s.make(a, 'A', {}, undefined, HOME)
        await s.make(b, 'B', {}, undefined, HOME)
        await s.make(c, 'C', {}, undefined, HOME)
        await s.make(d, 'D', {}, undefined, HOME)
      }
      const body = how === 'move' ? { target: null } : undefined
      await here.ok(await here.send('PUT', `${V1}/document/${a}/${how}`, body, mine))
      expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
      const sorting = [c, b, d].map((id, sortOrder) => ({ id, sortOrder }))
      await there.ok(
        await there.send('PUT', `${V1}/document/sort`, { parent: { id: HOME }, sorting }, theirs),
      )
      await here.ok(await here.send('DELETE', `${WORKSPACES}/${mine}/changes/${a}`), 204)
      expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
      await there.merge(theirs)
      const { items } = await new DocumentRepository(there.db).children(HOME, 0, 100)
      expect(items.map(({ text }) => text)).toEqual(['A', 'C', 'B', 'D'])
    }, 120_000)

  test('a page made at one end and edited at either has the edit at both (stories 1203 and 1207)', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const news = crypto.randomUUID()
    await here.make(news, 'News', { title: 'News' }, mine)
    await exchange(here, mine, there)
    const both = async (alias: string) => [
      await here.field(alias, mine, news),
      await there.field(alias, theirs, news),
    ]
    await there.edit({ intro: 'Written there' }, theirs, news)
    expect(await exchange(there, theirs, here)).toMatchObject({ status: 200, conflicts: [] })
    expect(await both('intro')).toEqual(['Written there', 'Written there'])
    await here.edit({ title: 'Written here' }, mine, news)
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    expect(await both('title')).toEqual(['Written here', 'Written here'])
    expect(await counts(here, mine)).toEqual(EVEN)
    expect(await counts(there, theirs)).toEqual(EVEN)
  }, 60_000)

  test('a page made at one end is live at the other once that publishes it (story 1083)', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const news = crypto.randomUUID()
    await here.make(news, 'News', { title: 'News' }, mine)
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    expect(await counts(here, mine)).toEqual(EVEN)
    expect(await counts(there, theirs)).toEqual(EVEN)
    await there.merge(theirs)
    const served = await there.send('GET', `${V1}/document/${news}/published`)
    expect(served.status, await served.clone().text()).toBe(200)
  }, 60_000)

  test('a page of one name made at each end is met where it arrived, and one rename settles both', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const [ours, own] = [crypto.randomUUID(), crypto.randomUUID()]
    await here.make(ours, 'Team', {}, mine)
    await there.make(own, 'Team', {}, theirs)
    const pushed = await exchange(here, mine, there)
    expect(pushed.conflicts.map((c) => c.says).join()).toContain('"Team" was made here too')
    expect(await there.field('title', theirs, HOME)).toBe('Spring')
    const refused = await there.send('POST', `${WORKSPACES}/${theirs}/publish`, { accept: [] })
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('rename one of them first')

    const page = await there.read(theirs, own)
    await there.ok(
      await there.send(
        'PUT',
        `${V1}/document/${own}`,
        { ...page, variants: [{ culture: null, segment: null, name: 'Their team' }] },
        theirs,
      ),
    )
    const pulled = await exchange(there, theirs, here)
    expect(pulled.conflicts).toEqual([])
    expect(await counts(here, mine)).toEqual(EVEN)
    expect(await counts(there, theirs)).toEqual(EVEN)
    await there.merge(theirs)
    await here.merge(mine)
    for (const s of [here, there]) {
      expect((await s.read(undefined, ours))?.variants[0]?.name).toBe('Team')
      expect((await s.read(undefined, own))?.variants[0]?.name).toBe('Their team')
    }
  }, 60_000)

  test('locked there until opened, it takes each push; opened to work in, it still does', async () => {
    const here = await site('dev.example')
    const there = await beside(() => site('staging.example'))
    const mine = await here.openWorkspace('Spring')
    await here.edit({ title: 'One' }, mine)
    const { workspace: theirs } = (await exchange(here, mine, there)) as { workspace: string }
    expect(await there.workspaces.byKey(theirs)).toMatchObject({ stagedAsCame: true })
    await here.edit({ title: 'Two' }, mine)
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, workspace: theirs })
    expect(await there.workspaces.byKey(theirs)).toMatchObject({ stagedAsCame: true })
    expect(await there.field('title', theirs)).toBe('Two')

    await there.ok(await there.send('POST', `${WORKSPACES}/${theirs}/editable`))
    await there.edit({ intro: 'Worked on there' }, theirs)
    await here.edit({ title: 'Three' }, mine)
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, workspace: theirs })
    expect(await there.workspaces.byKey(theirs)).toMatchObject({ stagedAsCame: false })
    expect(await there.field('title', theirs)).toBe('Three')
    expect(await there.field('title')).toBe('Welcome')
    await there.merge(theirs)
    expect(await there.field('title')).toBe('Three')
    expect(await there.field('intro')).toBe('Worked on there')
  }, 120_000)

  test('merged at the other end, the link ends there and says so; it is never skipped as held after', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    await there.merge(theirs)
    expect(await there.link(theirs)).toMatchObject({ link: null, ended: { how: 'published' } })
    expect((await exchange(here, mine, there)).code).toBe('not-found')
    // Told, neither end is linked, and the workspace here keeps its work.
    await there.ok(await there.send('DELETE', `${WORKSPACES}/${theirs}/link`), 204)
    await here.ok(await here.send('DELETE', `${WORKSPACES}/${mine}/link`), 204)
    expect(await here.link(mine)).toMatchObject({ link: null })
    expect(await here.field('title', mine)).toBe('Spring')
    await here.edit({ intro: 'More since' }, mine)
    const again = await exchange(here, mine, there)
    expect(again).toMatchObject({ status: 200, name: 'Spring', conflicts: [] })
    expect(again.workspace).not.toBe(theirs)
    expect(await there.field('intro', again.workspace as string)).toBe('More since')
    expect(await counts(here, mine)).toEqual(EVEN)
    // What was merged there is this site's to take, by a key it does not hold.
    const { items } = (await (await there.remote('changes?take=5')).json()) as {
      items: Array<{ key: string }>
    }
    const held = (await (
      await here.remote(`changes/held?keys=${items.map((c) => c.key).join(',')}`)
    ).json()) as { held: string[] }
    expect(held.held).toEqual([])
    // Asked as 0.110 asks before it pulls, and as nothing else does, it is told that site's word.
    const kindOf = async (query: string) =>
      (
        (await (await there.remote(`changes${query}`)).json()) as {
          items: Array<{ name: string; kind: string }>
        }
      ).items.find((c) => c.name === 'Spring')?.kind
    expect(await kindOf('?take=500')).toBe('merge')
    for (const query of ['', '?take=5', '?skip=0&take=500'])
      expect(await kindOf(query)).toBe('published-workspace')
  }, 120_000)

  test('discarded at either end, whoever was in it is told, and nobody else', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    const other = await signInAsGroup(there.h, 'writer')
    await there.ok(await there.send('DELETE', `${WORKSPACES}/${theirs}`), 204)
    expect(await there.link(theirs)).toMatchObject({
      workspace: { state: 'discarded' },
      link: null,
      ended: { how: 'discarded', name: 'Spring' },
    })
    expect(
      (await there.send('GET', `${WORKSPACES}/${theirs}/link`, undefined, undefined, other)).status,
    ).toBe(404)
    await here.ok(await here.send('DELETE', `${WORKSPACES}/${mine}`), 204)
    const ended = await here.h.json<{ items: Array<{ key: string; name: string }> }>(
      `${WORKSPACES}/linked/ended`,
    )
    expect(ended.items).toEqual([{ key: mine, name: 'Spring' }])
    expect(await other.json<unknown>(`${WORKSPACES}/linked/ended`)).toEqual({ items: [] })
    await here.ok(await here.send('DELETE', `${WORKSPACES}/${mine}/link`), 204)
    expect(await new LinkedWorkspaceRepository(here.db).of(mine)).toBeUndefined()
  }, 120_000)

  test('waiting for approval there, a push is refused naming who sent it, and nothing is staged', async () => {
    const { here, there, mine, theirs } = await linkedPair({ review: true })
    const accept = (
      await there.h.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${theirs}/publish`)
    ).findings.map((f) => f.id)
    await there.ok(await there.send('POST', `${WORKSPACES}/${theirs}/send`, { accept }), 201)
    await here.edit({ title: 'Later' }, mine)
    for (const query of ['check=true', 'stage=true']) {
      const refused = await exchange(here, mine, there, { query })
      expect(refused).toMatchObject({
        status: 409,
        refused: true,
        code: 'waiting-for-approval',
        sentBy: { you: true },
      })
    }
    expect(await there.field('title', theirs)).toBe('Spring')
    // It is read, so a pull from it is taken and recorded.
    expect(await exchange(there, theirs, here)).toMatchObject({ status: 200 })

    const groups = new UserGroupRepository(there.db)
    const admin = await groups.byAlias('admin')
    const colleague = await signInAsGroup(there.h, admin?.alias as string, 'sam@example.com')
    const userKey = (await colleague.json<{ id: string }>(`${V1}/user/current`)).id
    await there.ok(await there.send('POST', `${WORKSPACES}/${theirs}/members`, { userKey }))
    const other = await exchange(here, mine, there, { who: colleague })
    expect(other.sentBy?.you).toBe(false)
    expect(other.sentBy?.name).toBeTruthy()
  }, 120_000)

  test('only a member who may apply changes pushes into it; a missed answer is caught up with', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    await here.edit({ title: 'Later' }, mine)
    const writer = await signInAsGroup(there.h, 'writer')
    expect((await exchange(here, mine, there, { who: writer })).status).toBe(403)
    const admin = await signInAsGroup(there.h, 'admin', 'kim@example.com')
    expect((await exchange(here, mine, there, { who: admin })).status).toBe(404)
    expect(await there.field('title', theirs)).toBe('Spring')

    // The answer never reached this end: the next push says the other has moved on.
    await exchange(here, mine, there, { record: false })
    expect(await there.field('title', theirs)).toBe('Later')
    expect((await exchange(here, mine, there)).code).toBe('link-moved')
    const missed = (await (
      await there.send('GET', `${WORKSPACES}/${theirs}/link?agreed=true`)
    ).json()) as { link: { revision: number; toSend: number }; agreed: unknown }
    const record = (workspace: string) =>
      here.send('PUT', `${WORKSPACES}/${mine}/link`, {
        workspace,
        name: 'Spring',
        site: { name: 'staging.example' },
        revision: missed.link.revision,
        agreed: missed.agreed,
        toBring: missed.link.toSend,
      })
    expect((await record(crypto.randomUUID())).status).toBe(409)
    await here.ok(await record(theirs))
    expect(await counts(here, mine)).toEqual(EVEN)
    await here.edit({ title: 'Latest' }, mine)
    expect(await exchange(here, mine, there)).toMatchObject({ status: 200, conflicts: [] })
    expect(await there.field('title', theirs)).toBe('Latest')
  }, 120_000)

  test('someone who may not open all of it neither pushes into it, reads what was agreed nor settles it (story 902)', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    await here.edit({ title: 'Ours' }, mine)
    await there.edit({ title: 'Theirs' }, theirs)
    expect((await exchange(here, mine, there)).status).toBe(409)
    const elsewhere = '6b2f1f0e-3c1d-4a8e-9f00-000000000902'
    await there.make(elsewhere, 'Elsewhere', {})
    await there.ok(
      await there.send('POST', `${V1}/user-group`, {
        name: 'Limited',
        alias: 'limited',
        icon: 'icon-users',
        sections: ['Umb.Section.Content', 'Crombolo.Section.Pages', 'Umb.Section.Media'],
        languages: [],
        hasAccessToAllLanguages: true,
        documentRootAccess: false,
        documentStartNode: { id: elsewhere },
        mediaRootAccess: true,
        mediaStartNode: null,
        fallbackPermissions: [
          ...Object.values(DocumentPermissions),
          ...Object.values(RemotePermissions),
        ],
        permissions: [],
      }),
      201,
    )
    const limited = await signInAsGroup(there.h, 'limited')
    await there.ok(
      await there.send('POST', `${WORKSPACES}/${theirs}/members`, { email: 'limited@example.com' }),
    )
    const pushed = await exchange(here, mine, there, { who: limited, record: false })
    expect(pushed.status).toBe(403)
    expect(JSON.stringify(pushed)).toContain('Home')
    expect(JSON.stringify(pushed)).not.toContain('Theirs')
    const asked = (path: string, body?: unknown) =>
      there.send(body ? 'POST' : 'GET', `${WORKSPACES}/${theirs}/${path}`, body, undefined, limited)
    expect((await asked('link')).status).toBe(200)
    expect((await asked('link?agreed=true')).status).toBe(403)
    for (const side of ['mine', 'theirs']) {
      const answers = { 'title||': side }
      const settled = await asked('conflicts', { page: HOME, answers, linked: true })
      expect(settled.status, side).toBe(403)
    }
    expect(await counts(there, theirs)).toMatchObject({ conflicts: 1 })
  }, 120_000)

  test('a site that may not write now refuses a push, a check and an answer, with neither end changed (story 860)', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    await here.edit({ title: 'Mine', intro: 'New' }, mine)
    await here.make(crypto.randomUUID(), 'Prices', { title: 'From ten' }, mine)
    await there.edit({ title: 'Theirs' }, theirs)
    const standing = async () => ({
      title: await there.field('title', theirs),
      intro: await there.field('intro', theirs),
      link: await there.link(theirs),
      workspaces: await there.workspaces.all(),
    })
    const before = await standing()

    const failing = spyOn(DocumentRepository.prototype, 'make').mockImplementation(async () => {
      throw new WriteRejectedError(
        { version: '0.1.0', revision: '0' },
        { version: '9.0.0', revision: '0' },
      )
    })
    try {
      const partWay = await exchange(here, mine, there)
      expect(partWay).toMatchObject({ status: 503, code: 'server-behind' })
      expect(await standing()).toEqual(before)
    } finally {
      failing.mockRestore()
    }

    await pauseWrites(there.db, { reason: 'a restore' })
    for (const query of ['stage=true', 'check=true'])
      expect(await exchange(here, mine, there, { query })).toMatchObject({
        status: 503,
        code: 'editing-paused',
      })
    expect(await standing()).toEqual(before)
    await resumeWrites(there.db)

    expect((await exchange(here, mine, there)).conflicts).toHaveLength(1)
    const conflicted = await standing()
    await pauseWrites(there.db, { reason: 'a restore' })
    const [asked] = (await there.plan(theirs)).linked ?? []
    const answered = await there.settle(theirs, HOME, { [asked?.field as string]: 'theirs' })
    expect(answered.status).toBe(503)
    expect(await answered.json()).toEqual({
      code: 'editing-paused',
      message: 'Editing is paused, so nothing was changed: a restore',
    })
    expect(await standing()).toEqual(conflicted)
  }, 120_000)

  test('a check says what a push would bring and changes nothing; a bad link is refused', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    await here.edit({ title: 'Later' }, mine)
    const checked = await exchange(here, mine, there, { query: 'check=true' })
    expect(checked).toMatchObject({ status: 200, workspace: null, name: 'Spring' })
    expect(checked.pages).toMatchObject([{ name: 'Home', action: 'update' }])
    expect(await there.field('title', theirs)).toBe('Spring')
    const taken = await here.remote(`workspaces/${mine}/change?linked=true`)
    const bad = await there.remote('changes?stage=true&link=%7B%7D', {
      method: 'PUT',
      body: new Uint8Array(await taken.arrayBuffer()) as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': taken.headers.get('crombolo-sha256') as string },
    })
    expect(bad.status).toBe(400)
    const discovery = (await (
      await there.h.server.fetch(new Request(`${ORIGIN}/.well-known/crombolo-remote`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('workspace-links')
  }, 120_000)

  test.each([
    ['its own code', 'site/routes/a.ts', { codeFromHost: true }, 'installed elsewhere'],
    [
      'a user group',
      'schema/user-groups/desk.ts',
      { groups: { managedBy: ['a-client'] } },
      'defined outside it',
    ],
  ])(
    'a check refuses %s, held elsewhere there, as a push does (story 1220)',
    async (_what, path, held, says) => {
      const { here, there, mine, theirs } = await linkedPair()
      await here.write(mine, path, 'export default {}\n')
      await here.edit({ title: 'Later' }, mine)
      Object.assign(there.h.server.config, held)
      const checked = await exchange(here, mine, there, { query: 'check=true' })
      const pushed = await exchange(here, mine, there)
      for (const one of [pushed, checked]) {
        expect(one, JSON.stringify(one)).toMatchObject({ status: 409, refused: true })
        expect(one.conflicts).toMatchObject([{ says: expect.stringContaining(says) }])
      }
      expect(await there.field('title', theirs)).toBe('Spring')
      expect(await there.text(theirs, path)).toBeUndefined()
    },
    120_000,
  )
})

describe(`what is saved beside an exchange or an answer (${dialectUnderTest}, story 999)`, () => {
  const line = (text: string, at = 0) => view(KEPT.with(at, `// ${text}`))
  const resting = (ms: number) => new Promise((done) => setTimeout(done, ms))

  /** Starts `work` against a site that lets nothing write, does `then` once it waits, and lets go. */
  async function whileItWaits<T>(
    s: Site,
    work: () => Promise<T>,
    then: () => Promise<unknown>,
  ): Promise<T> {
    // As a request of its own, not one that holds the lock it is to wait for.
    const outside = AsyncLocalStorage.snapshot()
    let going: Promise<T> | undefined
    await s.db.locks.withLock(Locks.Schema, async () => {
      going = outside(work)
      going.catch(() => {})
      await resting(2_000)
      await then()
    })
    return going as Promise<T>
  }
  const linkedIn = async (s: Site, key: string) =>
    ((await s.plan(key)).linked ?? []) as Array<{ kind: string; against?: string }>

  test('a file and a page saved as a push arrives are conflicts, and stay as saved', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    await here.write(mine, VIEW, line('here'))
    await here.edit({ intro: 'Here' }, mine)
    const pushed = await whileItWaits(
      there,
      () => exchange(here, mine, there),
      async () => {
        await there.write(theirs, VIEW, line('there'))
        await there.edit({ intro: 'There' }, theirs)
      },
    )
    expect(pushed.conflicts).toHaveLength(2)
    expect(await there.text(theirs)).toBe(line('there'))
    expect(await there.field('intro', theirs)).toBe('There')
    expect((await linkedIn(there, theirs)).map((c) => c.kind).sort()).toEqual(['file', 'page'])
  }, 90_000)

  test('of two pushes at once, the later is told to try again and loses nothing', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    await here.edit({ intro: 'First' }, mine)
    let second: ReturnType<typeof exchange> | undefined
    const outside = AsyncLocalStorage.snapshot()
    const first = await whileItWaits(
      there,
      () => exchange(here, mine, there),
      async () => {
        await outside(() => here.edit({ title: 'Second' }, mine))
        second = outside(() => exchange(here, mine, there))
        await resting(2_000)
      },
    )
    const answers = [first, await (second as ReturnType<typeof exchange>)]
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409])
    expect(answers.find((a) => a.status === 409)).toMatchObject({ code: 'link-moved' })
    expect((await exchange(here, mine, there)).status).toBe(200)
    expect(await there.field('title', theirs)).toBe('Second')
    expect(await there.field('intro', theirs)).toBe('First')
    expect(await counts(here, mine)).toEqual(EVEN)
  }, 90_000)

  test('of two first pushes at once, one opens the workspace', async () => {
    const here = await site('dev.example')
    const there = await beside(() => site('staging.example'))
    const mine = await here.openWorkspace('Spring')
    await here.edit({ title: 'Spring' }, mine)
    const send = () => exchange(here, mine, there, { record: false })
    // Each asks whether the name is taken before the other has opened it.
    const { openNamed } = WorkspaceRepository.prototype
    const asked = spyOn(WorkspaceRepository.prototype, 'openNamed').mockImplementation(
      async function (this: WorkspaceRepository, name: string) {
        const taken = await openNamed.call(this, name)
        await resting(500)
        return taken
      },
    )
    const answers = await Promise.all([send(), send()]).finally(() => asked.mockRestore())
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409])
    const open = await there.db.q
      .selectFrom('workspace')
      .select('name')
      .where('state', '=', 'open')
      .execute()
    expect(open.map((w) => w.name)).toEqual(['Spring'])
  }, 90_000)

  test('what two exchanges that crossed agreed is not swapped', async () => {
    const { here, mine, theirs } = await linkedPair()
    const { link, agreed } = (await (
      await here.send('GET', `${WORKSPACES}/${mine}/link?agreed=true`)
    ).json()) as { link: { revision: number }; agreed: { files: object; pages: object } }
    const keep = (said: object) =>
      here.send('PUT', `${WORKSPACES}/${mine}/link`, {
        workspace: theirs,
        name: 'Spring',
        site: { name: 'staging.example', address: null, environment: 'production' },
        revision: link.revision,
        agreed: said,
        toBring: 0,
      })
    await here.ok(await keep(agreed))
    // It is no edit, so a pause doesn't refuse it.
    await pauseWrites(here.db, { reason: 'a restore' })
    await here.ok(await keep(agreed))
    await resumeWrites(here.db)
    expect((await keep({ files: { [VIEW]: line('other') }, pages: {} })).status).toBe(409)
  }, 90_000)

  test('an answer to a conflict with the other site is asked again once either side is another', async () => {
    const { here, there, mine, theirs } = await linkedPair()
    await here.write(mine, VIEW, line('here'))
    await here.edit({ intro: 'Here' }, mine)
    await there.write(theirs, VIEW, line('there'))
    await there.edit({ intro: 'There' }, theirs)
    expect((await exchange(here, mine, there)).conflicts).toHaveLength(2)
    const shown = await linkedIn(there, theirs)
    const against = (kind: string) => shown.find((c) => c.kind === kind)?.against
    const page = (given: string | undefined) =>
      there.send('POST', `${WORKSPACES}/${theirs}/conflicts`, {
        page: HOME,
        answers: { 'intro||': 'theirs' },
        against: { 'intro||': given },
        linked: true,
      })
    const file = (given: string | undefined) =>
      there.send('POST', `${WORKSPACES}/${theirs}/files/resolve`, {
        path: VIEW,
        side: 'theirs',
        against: given,
        linked: true,
      })
    await there.edit({ intro: 'There again' }, theirs)
    await there.write(theirs, VIEW, line('there again'))
    for (const refused of [await page(against('page')), await file(against('file'))]) {
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('changed again')
    }
    expect(await there.field('intro', theirs)).toBe('There again')
    const again = await linkedIn(there, theirs)
    await there.ok(await page(again.find((c) => c.kind === 'page')?.against))
    await there.ok(await file(again.find((c) => c.kind === 'file')?.against))
    expect(await there.field('intro', theirs)).toBe('Here')
    expect(await there.text(theirs)).toBe(line('here'))
  }, 90_000)

  describe('in one site', () => {
    /** Main's view changed by a workspace of its own, published. */
    const publishView = async (s: Site, text: string) => {
      const key = await s.openWorkspace(`Main ${crypto.randomUUID().slice(0, 8)}`)
      await s.write(key, VIEW, text)
      await s.merge(key)
    }

    test('an answer to a file’s conflict is asked again once Main has another text', async () => {
      const s = await site('dev.example')
      const key = await s.openWorkspace('Spring')
      await s.write(key, VIEW, line('spring'))
      await publishView(s, line('first'))
      const shown = async () => {
        const { items } = (await (
          await s.ok(await s.send('GET', `${WORKSPACES}/${key}/conflicts`))
        ).json()) as { items: Array<{ item: string; theirs: string; against?: string }> }
        return items.find((c) => c.item === VIEW)
      }
      const before = await shown()
      await publishView(s, line('second'))
      const answer = (given: string | undefined) =>
        s.send('POST', `${WORKSPACES}/${key}/files/resolve`, {
          path: VIEW,
          side: 'mine',
          against: given,
        })
      const refused = await answer(before?.against)
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('changed again')
      const now = await shown()
      expect(now?.theirs).toBe(line('second'))
      await s.ok(await answer(now?.against))
      expect(await shown()).toBeUndefined()
    }, 90_000)

    test('and so is one given as the file is updated from Main', async () => {
      const s = await site('dev.example')
      const key = await s.openWorkspace('Spring')
      await s.write(key, VIEW, line('spring'))
      await publishView(s, line('first'))
      const { clashes } = (await (
        await s.ok(
          await s.send('GET', `${WORKSPACES}/${key}/changes/diff?path=${encodeURIComponent(VIEW)}`),
        )
      ).json()) as { clashes: Array<{ id: string; against?: string }> }
      await publishView(s, line('second'))
      const refused = await s.send('POST', `${WORKSPACES}/${key}/changes/update`, {
        path: VIEW,
        answers: { [clashes[0]?.id as string]: 'mine' },
        against: { [clashes[0]?.id as string]: clashes[0]?.against },
      })
      expect(refused.status).toBe(409)
      expect(await refused.json()).toMatchObject({ clashes: [{ theirs: '// second' }] })
    }, 90_000)

    test('a file saved as it is updated from Main keeps what was saved', async () => {
      const s = await site('dev.example')
      const key = await s.openWorkspace('Spring')
      await s.write(key, VIEW, line('spring'))
      await publishView(s, line('main', 6))
      const saved = KEPT.with(0, '// spring').with(3, '// saved')
      await s.ok(
        await whileItWaits(
          s,
          () => s.send('POST', `${WORKSPACES}/${key}/changes/update`, { path: VIEW }),
          () => s.write(key, VIEW, view(saved)),
        ),
      )
      expect(await s.text(key)).toBe(view(saved.with(6, '// main')))
    }, 90_000)

    test('a file saved as it is copied is copied as saved', async () => {
      const s = await site('dev.example')
      const [from, to] = [await s.openWorkspace('From'), await s.openWorkspace('To')]
      await s.write(from, VIEW, line('first'))
      await s.ok(
        await whileItWaits(
          s,
          () => s.send('POST', `${WORKSPACES}/${from}/changes/copy`, { path: VIEW, to }),
          () => s.write(from, VIEW, line('saved')),
        ),
      )
      expect(await s.text(to)).toBe(line('saved'))
    }, 90_000)
  })
})
