/**
 * Story 381: every change to a site is recorded. A merged workspace is a change,
 * with each file's text before and after and its pages, by its author; edits
 * written straight to Main are one change per person until ten minutes pass; a file's versions are the changes that touched it, compared
 * with it now; and an undo is a change of its own, which is published, refused where something later
 * touched the same file, and able to reopen the work as a workspace.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ChangeRepository,
  ComponentRepository,
  ContentTypeRepository,
  fileHash,
  SITE_DICTIONARY_FILE,
  SiteFileRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  reconcileSiteFiles,
  recoverPublishes,
  siteFileDifferences,
  siteFileSourceFor,
} from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { SCHEMA_TS, schemaTs } from './support/schema-files.ts'
import { undo, undone } from './support/undone.ts'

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

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const enc = encodeURIComponent

async function site(options: { components?: number } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'changes-'))
  dirs.push(root)
  for (const dir of ['schema', 'components/content-types', 'components/parts', 'css', 'scripts'])
    mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
  writeFileSync(join(root, 'components', 'content-types', 'contentPage.type.ts'), PAGE)
  writeFileSync(
    join(root, 'components', 'content-types', 'contentPage.tsx'),
    "import Heading from '../parts/heading.tsx'\nexport default () => <main><Heading /></main>\n",
  )
  writeFileSync(
    join(root, 'components', 'parts', 'heading.tsx'),
    'export default () => <h1>Welcome</h1>\n',
  )
  for (let n = 0; n < (options.components ?? 0); n++)
    writeFileSync(
      join(root, 'components', 'parts', `part-${n}.tsx`),
      `export default () => <p>${n}</p>\n`,
    )
  writeFileSync(join(root, 'css', 'site.css'), 'body { color: black; }\n')
  writeFileSync(join(root, 'package.json'), '{ "name": "site" }\n')
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const componentKey = (await new ComponentRepository(db).byAlias('contentPage'))?.key as string
  const created = await send('POST', `${V1}/document`, {
    documentType: { id: typeKey },
    template: { id: componentKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(created.status).toBe(201)
  const home = created.headers.get('umb-generated-resource') as string
  expect(
    (await send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] }))
      .status,
  ).toBe(200)
  const sharedPage = async () => (await h.server.fetch(new Request('http://localhost/'))).text()
  const rendered = async (workspace: string) =>
    (await (await send('GET', `${WORKSPACES}/${workspace}/render?path=/`)).json()) as {
      status: string
      html?: string
      views: string
    }
  const saveView = (path: string, content: string, workspace?: string) =>
    send('PUT', `${V1}/partial-view/${enc(path)}`, { content }, workspace)
  return { h, db, root, send, opened, sharedPage, rendered, saveView, home, typeKey }
}

type ChangeView = {
  id: string
  kind: string
  name: string | null
  madeBy: string | null
  files: Array<{ path: string; before: string | null; after: string | null; class: string }>
  pageChanges: Array<{
    key: string
    action: string
    kind: string
    name: string | null
    live: boolean
    wasLive: boolean
    did?: string
    path?: string[]
  }>
  pageEdits?: number
}

const list = async (h: Harness) =>
  (
    await h.json<{
      items: Array<{ id: string; kind: string; name: string | null; items: number }>
    }>(CHANGES)
  ).items
const detail = (h: Harness, id: string) => h.json<ChangeView>(`${CHANGES}/${id}`)

describe(`changes (${dialectUnderTest})`, () => {
  test('a merged workspace is a change, each file before and after, and its pages', async () => {
    const { h, send, opened, saveView, home } = await site()
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', 'export default () => <h1>Sale on</h1>\n', sale.key)
    const document = (await (
      await send('GET', `${V1}/document/${home}`, undefined, sale.key)
    ).json()) as Record<string, unknown>
    expect(
      (
        await send(
          'PUT',
          `${V1}/document/${home}`,
          { ...document, variants: [{ culture: null, segment: null, name: 'Sale home' }] },
          sale.key,
        )
      ).status,
    ).toBe(200)
    expect(
      (await send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${sale.key}/publish`, {})).status,
    ).toBe(200)

    const [latest] = await list(h)
    expect(latest).toMatchObject({ kind: 'published-workspace', name: 'Spring sale' })
    const change = await detail(h, latest?.id as string)
    expect(change.files).toEqual([
      expect.objectContaining({
        path: 'components/parts/heading.tsx',
        before: expect.stringContaining('Welcome'),
        after: expect.stringContaining('Sale on'),
      }),
    ])
    expect(change.pageChanges).toEqual([
      {
        key: home,
        action: 'update',
        did: 'edited',
        kind: 'document',
        name: 'Sale home',
        live: true,
        wasLive: true,
        path: [],
      },
    ])
  })

  test('a type and a file changed in one workspace are one change by its author, each file once', async () => {
    const { h, send, opened, typeKey } = await site()
    const me = (await h.json<{ id: string }>(`${V1}/user/current`)).id
    const { key } = await opened('Icons')
    const type = (await (await send('GET', `${V1}/document-type/${typeKey}`)).json()) as Record<
      string,
      unknown
    >
    const changed = [
      await send('PUT', `${V1}/document-type/${typeKey}`, { ...type, icon: 'icon-star' }, key),
    ]
    for (const colour of ['red', 'blue'])
      changed.push(
        await send(
          'PUT',
          `${V1}/stylesheet/${encodeURIComponent('/site.css')}`,
          { content: `body { color: ${colour}; }\n` },
          key,
        ),
      )
    changed.push(await send('POST', `${WORKSPACES}/${key}/publish`, {}))
    expect(changed.map((answer) => answer.status)).toEqual([200, 200, 200, 200])

    const [latest] = await list(h)
    const change = await detail(h, latest?.id as string)
    expect(change).toMatchObject({ kind: 'published-workspace', name: 'Icons', madeBy: me })
    expect(change.files).toHaveLength(2)
    expect(change.files.find((f) => f.path === 'stylesheets/site.css')).toMatchObject({
      before: 'body { color: black; }\n',
      after: 'body { color: blue; }\n',
    })
    const page = change.files.find((f) => f.path === 'components/content-types/contentPage.type.ts')
    expect(page?.after).toContain('icon-star')
    expect(page?.before).not.toContain('icon-star')
  })

  test('a person’s later edits, after ten minutes without, are a change of their own', async () => {
    const { h } = await site()
    const changes = new ChangeRepository(h.server.db)
    const at = new Date('2026-11-20T09:00:00Z')
    const first = await changes.recordEdit(
      'a',
      { path: 'stylesheets/a.css', kind: 'file-changed', class: 'none', before: 'x', after: 'y' },
      at,
    )
    const again = await changes.recordEdit(
      'a',
      { path: 'stylesheets/a.css', kind: 'file-changed', class: 'none', before: 'y', after: 'z' },
      new Date(at.getTime() + 5 * 60_000),
    )
    const later = await changes.recordEdit(
      'a',
      { path: 'stylesheets/a.css', kind: 'file-changed', class: 'none', before: 'z', after: 'w' },
      new Date(at.getTime() + 20 * 60_000),
    )
    expect(again).toBe(first)
    expect(later).not.toBe(first)
    expect((await changes.itemsOf(first))[0]).toMatchObject({ before: 'x', after: 'z' })
    expect((await changes.byId(first))?.closedAt).not.toBeNull()
  })

  test('a file’s versions are the changes that touched it, compared with it now', async () => {
    const { h, send, opened, saveView } = await site()
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', 'export default () => <h1>Sale on</h1>\n', sale.key)
    await send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${sale.key}/publish`, {})
    await saveView('/parts/heading.tsx', 'export default () => <h1>Hello</h1>\n')
    const versions = await h.json<{ versions: Array<{ changeId: string; kind: string }> }>(
      `${CHANGES}/versions?path=${encodeURIComponent('components/parts/heading.tsx')}`,
    )
    expect(versions.versions.map((v) => v.kind)).toEqual([
      'published-workspace',
      'published-workspace',
    ])
    const compared = await h.json<{ version: string; current: string; same: boolean }>(
      `${CHANGES}/${versions.versions[0]?.changeId}/compare?path=${encodeURIComponent('components/parts/heading.tsx')}`,
    )
    expect(compared).toMatchObject({ same: false })
    expect(compared.version).toContain('Sale on')
    expect(compared.current).toContain('Hello')
  })

  test('a revert puts each file back as a change of its own, refused where something later touched it', async () => {
    const { h, root, send, opened, saveView } = await site()
    const heading = () => readFileSync(join(root, 'components', 'parts', 'heading.tsx'), 'utf8')
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', 'export default () => <h1>Sale on</h1>\n', sale.key)
    await send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${sale.key}/publish`, {})
    const merged = (await list(h))[0]?.id as string
    await saveView('/parts/heading.tsx', 'export default () => <h1>Hello</h1>\n')
    const edit = (await list(h))[0]?.id as string

    const refused = await send('POST', `${CHANGES}/${merged}/revert`, {})
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { files: string[] }).files).toEqual([
      'components/parts/heading.tsx',
    ])

    const { change, revertId } = await undo(h, edit)
    expect(revertId).toBeNull()
    expect(heading()).toContain('Hello')
    await publishedAsMade(h, change?.key as string)
    expect(heading()).toContain('Sale on')
    const [undoing] = await list(h)
    expect(undoing).toMatchObject({ kind: 'published-workspace' })
    // With the later edit undone, the earlier one can be too.
    await undone(h, merged)
    expect(heading()).toContain('Welcome')
  })

  test('a change undone has its work reopened as a workspace', async () => {
    const { h, root, send, opened, saveView } = await site()
    const heading = () => readFileSync(join(root, 'components', 'parts', 'heading.tsx'), 'utf8')
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', 'export default () => <h1>Sale on</h1>\n', sale.key)
    await send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${sale.key}/publish`, {})
    const merged = (await list(h))[0]?.id as string
    const reopened = await send('POST', `${CHANGES}/${merged}/revert`, { toWorkspace: true })
    expect(reopened.status).toBe(200)
    expect(heading()).toContain('Welcome')
    const { workspace } = (await reopened.json()) as { workspace: string }
    const read = await send(
      'GET',
      `${V1}/partial-view/${encodeURIComponent('/parts/heading.tsx')}`,
      undefined,
      workspace,
    )
    expect(((await read.json()) as { content: string }).content).toContain('Sale on')
  })

  test('a revert stays made, and one a server was stopped in is finished or put back whole', async () => {
    const { h, root, saveView } = await site()
    const target = join(root, 'components', 'parts', 'heading.tsx')
    const [before, after] = ['Hello', 'Welcome'].map(
      (w) => `export default () => <h1>${w}</h1>\n`,
    ) as [string, string]
    await saveView('/parts/heading.tsx', before)
    const edit = (await list(h))[0]?.id as string
    const { revertId } = await undone(h, edit)
    const site_ = { siteDir: root, schemaDir: join(root, 'schema') }
    expect(await recoverPublishes(h.server.db, site_, 'test')).toBe(0)
    expect(readFileSync(target, 'utf8')).toBe(after)

    // As 0.117.0 left it: nothing writes one any more.
    const folder = join(root, '.crombolo', 'publishing')
    expect(existsSync(folder)).toBe(false)
    mkdirSync(folder, { recursive: true })
    for (const [change, start, end] of [
      [revertId, before, after],
      [crypto.randomUUID(), after, before],
    ] as const) {
      writeFileSync(target, start)
      writeFileSync(
        join(folder, 'left.json'),
        JSON.stringify({ workspaces: [], change, files: [{ target, before, after }] }),
      )
      expect(await recoverPublishes(h.server.db, site_, 'test')).toBe(1)
      expect(readFileSync(target, 'utf8')).toBe(end)
    }

    // One noted for another database on this folder may still be running there: left to it.
    const left = join(folder, 'left.json')
    writeFileSync(target, after)
    writeFileSync(
      left,
      JSON.stringify({
        database: crypto.randomUUID(),
        workspaces: [1],
        files: [{ target, before, after }],
      }),
    )
    expect(await recoverPublishes(h.server.db, site_, 'test')).toBe(0)
    expect(readFileSync(target, 'utf8')).toBe(after)
    expect(existsSync(left)).toBe(true)
  })

  test('someone who may not change code does not revert a change to it', async () => {
    const { h, saveView } = await site()
    await saveView('/parts/heading.tsx', 'export default () => <h1>Hello</h1>\n')
    const edit = (await list(h))[0]?.id as string
    const editor = await signInAsGroup(h, 'editor')
    const refused = await editor.call(`${CHANGES}/${edit}/revert`, { method: 'POST', body: '{}' })
    expect(refused.status).toBe(403)
  })

  test('in a workspace, a type is changed only by whom its permissions allow', async () => {
    const { h, send, opened, typeKey } = await site()
    const type = (await (await send('GET', `${V1}/document-type/${typeKey}`)).json()) as Record<
      string,
      unknown
    >
    const mine = await opened('Types')
    expect(
      (
        await send(
          'PUT',
          `${V1}/document-type/${typeKey}`,
          { ...type, icon: 'icon-star' },
          mine.key,
        )
      ).status,
    ).toBe(200)
    const writer = await signInAsGroup(h, 'writer')
    const theirs = (await (
      await writer.call(WORKSPACES, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Writer types' }),
      })
    ).json()) as { key: string }
    const refused = await writer.call(`${V1}/document-type/${typeKey}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': theirs.key },
      body: JSON.stringify({ ...type, icon: 'icon-heart' }),
    })
    expect(refused.status).toBe(403)
  })
})

describe(`story 493: the site's files are listed by hash (${dialectUnderTest})`, () => {
  const startUp = async (h: Harness) =>
    reconcileSiteFiles(h.server.db, await siteFileSourceFor(h.server.db, h.server.config), {
      by: h.server.config.nodeId,
    })
  const differences = async (h: Harness) =>
    siteFileDifferences(h.server.db, await siteFileSourceFor(h.server.db, h.server.config))

  test('the first start lists every file a workspace copies, and records no change', async () => {
    const { h, db } = await site()
    const files = new SiteFileRepository(db)
    const listed = await files.list()
    expect([...listed.keys()].sort()).toEqual(
      expect.arrayContaining([
        'components/content-types/contentPage.tsx',
        'components/content-types/contentPage.type.ts',
        'components/parts/heading.tsx',
        'stylesheets/site.css',
      ]),
    )
    expect(listed.get('stylesheets/site.css')).toBe(fileHash('body { color: black; }\n'))
    expect(listed.has('site/package.json')).toBe(false)
    expect((await list(h)).filter((c) => c.kind === 'outside')).toEqual([])
    expect(await files.currentTree()).toBeDefined()
    expect(await differences(h)).toEqual([])
  })

  test('a file changed, added and removed while stopped is one change made outside', async () => {
    const { h, db, root } = await site()
    writeFileSync(join(root, 'css', 'site.css'), 'body { color: navy; }\n')
    writeFileSync(join(root, 'css', 'print.css'), '@media print {}\n')
    rmSync(join(root, 'components', 'parts', 'heading.tsx'))
    writeFileSync(join(root, 'css', 'logo.png'), 'not listed')

    const recorded = await startUp(h)
    expect(recorded.taken).toBe(false)
    const [latest] = await list(h)
    expect(latest).toMatchObject({ kind: 'outside', name: 'Changed outside the back office' })
    const change = await detail(h, latest?.id as string)
    expect(change.files.map((f) => [f.path, f.before, f.after])).toEqual([
      ['components/parts/heading.tsx', 'export default () => <h1>Welcome</h1>\n', null],
      ['stylesheets/print.css', null, '@media print {}\n'],
      ['stylesheets/site.css', 'body { color: black; }\n', 'body { color: navy; }\n'],
    ])
    const listed = await new SiteFileRepository(db).list()
    expect(listed.get('stylesheets/site.css')).toBe(fileHash('body { color: navy; }\n'))
    expect(listed.has('components/parts/heading.tsx')).toBe(false)

    // Nothing changed since: nothing is recorded.
    const again = await startUp(h)
    expect(again.differences).toEqual([])
    expect((await list(h)).filter((c) => c.kind === 'outside')).toHaveLength(1)
  })

  test('a direct edit and a merge each leave the list at what is on disk', async () => {
    const { h, db, root, opened, saveView, send } = await site()
    expect(
      (await saveView('/parts/heading.tsx', 'export default () => <h1>Hello</h1>\n')).status,
    ).toBe(200)
    const files = new SiteFileRepository(db)
    expect((await files.list()).get('components/parts/heading.tsx')).toBe(
      fileHash(readFileSync(join(root, 'components', 'parts', 'heading.tsx'), 'utf8')),
    )
    expect(await differences(h)).toEqual([])

    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', 'export default () => <h1>Sale</h1>\n', sale.key)
    expect(
      (await send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${sale.key}/publish`, {})).status,
    ).toBe(200)
    expect((await files.list()).get('components/parts/heading.tsx')).toBe(
      fileHash('export default () => <h1>Sale</h1>\n'),
    )
    expect(await differences(h)).toEqual([])
    expect((await list(h)).some((c) => c.kind === 'outside')).toBe(false)
  })

  test('a save on disk while the site runs is its own change, not the merge’s', async () => {
    const { h, root, opened, saveView, send } = await site()
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', 'export default () => <h1>Sale</h1>\n', sale.key)
    writeFileSync(join(root, 'css', 'site.css'), 'body { color: navy; }\n')
    expect(
      (await send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${sale.key}/publish`, {})).status,
    ).toBe(200)
    const changes = await list(h)
    const merge = await detail(
      h,
      changes.find((c) => c.kind === 'published-workspace')?.id as string,
    )
    expect(merge.files.map((f) => f.path)).toEqual(['components/parts/heading.tsx'])
    const outside = await detail(h, changes.find((c) => c.kind === 'outside')?.id as string)
    expect(outside.files.map((f) => f.path)).toEqual(['stylesheets/site.css'])
  })

  test('a workspace opens with each file at the hash the site lists', async () => {
    const { db, opened } = await site()
    const sale = await opened('Spring sale')
    const workspace = await new WorkspaceRepository(db).byKey(sale.key)
    const copied = await new WorkspaceFileRepository(db).files(workspace?.id as number)
    expect(copied.get('components/parts/heading.tsx')).toBe(
      'export default () => <h1>Welcome</h1>\n',
    )
    expect(copied.get('stylesheets/site.css')).toBe('body { color: black; }\n')
    expect([...copied.keys()].sort()).toEqual(
      [...(await new SiteFileRepository(db).list()).keys()]
        .filter((path) => path !== SITE_DICTIONARY_FILE)
        .sort(),
    )
  })

  test('changes that touch no file name the same tree; one that does names another', async () => {
    const { db, saveView } = await site()
    const changes = new ChangeRepository(db)
    const files = new SiteFileRepository(db)
    const first = await changes.begin({ kind: 'merge', name: 'One', madeBy: 'a' })
    const second = await changes.begin({ kind: 'merge', name: 'Two', madeBy: 'a' })
    const tree = await files.treeOf(first)
    expect(tree).toBeDefined()
    expect(await files.treeOf(second)).toBe(tree)
    expect((await files.at(tree as string)).get('stylesheets/site.css')).toBe(
      fileHash('body { color: black; }\n'),
    )

    await saveView('/parts/heading.tsx', 'export default () => <h1>Hello</h1>\n')
    const after = await files.currentTree()
    expect(after).not.toBe(tree)
    expect((await files.at(after as string)).get('components/parts/heading.tsx')).toBe(
      fileHash('export default () => <h1>Hello</h1>\n'),
    )
    // The earlier tree is kept as it was.
    expect((await files.at(tree as string)).get('components/parts/heading.tsx')).toBe(
      fileHash('export default () => <h1>Welcome</h1>\n'),
    )
  })

  test('a server on older files than the database records nothing and leaves the list', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'changes-'))
    dirs.push(root)
    for (const dir of ['schema', 'components/content-types', 'css'])
      mkdirSync(join(root, dir), { recursive: true })
    const version = (v: string) => writeFileSync(join(root, 'schema', 'schema.ts'), schemaTs(v))
    version('1.1.0')
    writeFileSync(join(root, 'components', 'content-types', 'contentPage.type.ts'), PAGE)
    writeFileSync(
      join(root, 'components', 'content-types', 'contentPage.tsx'),
      'export default () => <main />\n',
    )
    writeFileSync(join(root, 'css', 'site.css'), 'body { color: black; }\n')
    const boot = async (keepDatabase: boolean) => {
      const h = await signedInServer({
        eachPublished: true,
        keepDatabase,
        config: {
          siteDir: root,
          schemaDir: join(root, 'schema'),
          componentsDir: join(root, 'components'),
          stylesheetsDir: join(root, 'css'),
          componentsCacheDir: join(root, '.cache', 'components'),
          sqliteFile: join(root, 'site.sqlite'),
          workspaces: true,
        },
      })
      open.push(h)
      return h
    }
    const stop = async (h: Harness) => {
      open.splice(open.indexOf(h), 1)
      await h.db.close()
    }
    const css = async (h: Harness) =>
      (await new SiteFileRepository(h.server.db).list()).get('stylesheets/site.css')
    const outside = async (h: Harness) => (await list(h)).filter((c) => c.kind === 'outside')

    const first = await boot(false)
    expect(await css(first)).toBe(fileHash('body { color: black; }\n'))
    await stop(first)

    // An older server restarts midway through a rollout: its files are behind the database.
    version('1.0.0')
    writeFileSync(join(root, 'css', 'site.css'), 'body { color: grey; }\n')
    const older = await boot(true)
    expect(await outside(older)).toEqual([])
    expect(await css(older)).toBe(fileHash('body { color: black; }\n'))
    await stop(older)

    // A server at the database's version records what is on its disk.
    version('1.1.0')
    const current = await boot(true)
    expect(await outside(current)).toHaveLength(1)
    expect(await css(current)).toBe(fileHash('body { color: grey; }\n'))
  }, 30_000)
})
