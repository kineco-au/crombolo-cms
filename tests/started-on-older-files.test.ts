/**
 * Story 1245: a server started on the site's files as they were before a template was published
 * in the back office, with the same types: what its start records of the files it hasn't.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { currentSchemaState, SiteFileRepository } from '@crombolo/data'
import {
  type CromboloConfig,
  reconcileSiteFiles,
  type ServerHandle,
  siteFileSourceFor,
} from '@crombolo/server'
import { selectCodeFiles } from '@crombolo/transfer'
import type { Io } from '../packages/cli/src/support/site.ts'
import { recordFiles } from '../packages/cli/src/support/types.ts'
import { noteFiles, sayOnce } from '../packages/server/src/folder-note.ts'
import { type NextForOutside, nextForOutside } from '../packages/server/src/outside-decisions.ts'
import { command } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  CARD,
  deployedFolder,
  deployingSite,
  deployment,
  LONE,
  sha256,
} from './support/deploying-site.ts'
import { BACKOFFICE, type Harness, ORIGIN, resumed, V1 } from './support/harness.ts'
import { localSite, serveSite, withSiteDb } from './support/local-site.ts'
import { secondServer } from './support/second-server.ts'
import {
  ACCEPT,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

setDefaultTimeout(180_000)

const CHANGED = 'components/content-types/contentPage.tsx'
const PART = 'components/parts/added.tsx'
const STYLES = 'stylesheets/site.css'
const SCRIPT = 'scripts/site.js'
const NOTE = '.crombolo/files.json'
const NEW = `export default ({ model }) => <main>Published {model.text('title')}</main>\n`

describe(`a server started on older files (${dialectUnderTest}, story 1245)`, () => {
  let s: OperationsSite
  let older: string
  const others: ServerHandle[] = []

  beforeEach(async () => {
    s = await operationsSite()
    older = `${s.root}-older`
    cpSync(s.root, older, { recursive: true })
  })
  afterEach(async () => {
    for (const other of others.splice(0)) await other.close()
    rmSync(older, { recursive: true, force: true })
    await s.close()
  })

  const send = (h: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const taken = async (answer: Response) => {
    expect(answer.status, answer.ok ? '' : await answer.clone().text()).toBeLessThan(300)
    return answer
  }
  /** A component added and the page type's template changed, published on the first server. */
  const published = async () => {
    const workspace = await s.opened('Template')
    await taken(
      await send(
        s.h,
        'POST',
        `${V1}/partial-view`,
        { name: 'added.tsx', parent: { path: '/parts' }, content: 'export default () => <i />\n' },
        workspace,
      ),
    )
    const template = `${BACKOFFICE}/crombolo/api/types/${s.pageType}/template`
    await taken(await send(s.h, 'PUT', template, { content: NEW }, workspace))
    await taken(await send(s.h, 'POST', `${WORKSPACES}/${workspace}/publish`, { accept: ACCEPT }))
  }
  const startedOnOlder = async (config: Partial<CromboloConfig> = {}) => {
    const server = await secondServer(s.h.server, {
      siteDir: older,
      schemaDir: join(older, 'schema'),
      componentsDir: join(older, 'components'),
      componentsCacheDir: join(older, '.cache', 'components'),
      mediaDir: join(older, 'media'),
      stylesheetsDir: join(older, 'css'),
      scriptsDir: join(older, 'scripts'),
      development: false,
      schemaWritable: true,
      ...config,
    })
    others.push(server)
    return { server, h: resumed(server, s.h.cookie()) }
  }
  /** What is recorded as changed outside the back office: each file as it was and is. */
  const outside = async () => {
    const api = `${BACKOFFICE}/crombolo/api/changes`
    const { items } = (await (await taken(await send(s.h, 'GET', api))).json()) as {
      items: Array<{ id: string; kind: string }>
    }
    const found: Array<[string, string | null, string | null]> = []
    for (const { id } of items.filter((c) => c.kind === 'outside')) {
      const { files } = (await (await taken(await send(s.h, 'GET', `${api}/${id}`))).json()) as {
        files: Array<{ path: string; before: string | null; after: string | null }>
      }
      for (const { path, before, after } of files) found.push([path, before, after])
    }
    return found
  }
  /** Main's list of its files: whether it has the component, and the template as published. */
  const listed = async () => {
    const files = new SiteFileRepository(s.db)
    const list = await files.list()
    const texts = await files.texts([...list.values()])
    return {
      component: list.has(PART),
      template: texts.get(list.get(CHANGED) ?? '') === NEW,
    }
  }
  const onDisk = (root: string) => ({
    component: existsSync(join(root, PART)),
    template: readFileSync(join(root, CHANGED), 'utf8') === NEW,
  })
  const visited = async (server: ServerHandle) =>
    (await (await server.fetch(new Request(`${ORIGIN}/`))).text()).includes('Published')
  /** What a new workspace's copy of the site has. */
  const copied = async (h: Harness, name: string) => {
    const { key } = (await (await taken(await send(h, 'POST', WORKSPACES, { name }))).json()) as {
      key: string
    }
    const part = `${V1}/partial-view/${encodeURIComponent('/parts/added.tsx')}`
    const template = `${V1}/template/${typeTemplateKey(s.pageType)}`
    const read = (await (await send(h, 'GET', template, undefined, key)).json()) as {
      content?: string
    }
    return {
      component: (await send(h, 'GET', part, undefined, key)).status === 200,
      template: read.content === NEW,
    }
  }

  const BOTH = { component: true, template: true }

  for (const [says, config] of [
    ['a second server', { nodeId: 'second' }],
    ['the same server started again', {}],
  ] as const)
    test(`${says}: what was published since is not recorded as taken away`, async () => {
      await published()
      await s.make('document', 'Home')
      const types = await currentSchemaState(s.db)
      expect([await outside(), await listed(), onDisk(s.root), onDisk(older)]).toEqual([
        [],
        BOTH,
        BOTH,
        { component: false, template: false },
      ])
      const first = s.h.server.config.nodeId
      const other = await startedOnOlder('nodeId' in config ? config : { nodeId: first })
      const atStart = { outside: await outside(), listed: await listed() }
      await other.server.poll()
      await s.h.server.poll()
      expect(atStart).toEqual({ outside: [], listed: BOTH })
      expect((await currentSchemaState(s.db)).hash).toBe(types.hash)
      expect(onDisk(s.root)).toEqual(BOTH)
      expect(await visited(s.h.server)).toBe(true)
      expect(await copied(other.h, 'From the other')).toEqual(BOTH)
      expect(await copied(s.h, 'From the first')).toEqual(BOTH)
      expect([await outside(), await listed()]).toEqual([[], BOTH])
    })

  const field = async (workspace: string) => {
    const path = `${V1}/document-type/${s.pageType}`
    const now = (await (await send(s.h, 'GET', path, undefined, workspace)).json()) as {
      properties: Array<Record<string, unknown>>
    }
    const added = { id: crypto.randomUUID(), alias: 'summary', name: 'Summary', sortOrder: 9 }
    const properties = [...now.properties, { ...now.properties[0], ...added }]
    await taken(await send(s.h, 'PUT', path, { ...now, properties }, workspace))
  }

  test('one that goes on running on a disk of its own, as a workspace is opened there', async () => {
    const other = await startedOnOlder({ nodeId: 'second' })
    await published()
    await other.server.poll()
    expect([await outside(), await listed()]).toEqual([[], BOTH])
    await copied(other.h, 'From the other')
    expect([await outside(), await listed()]).toEqual([[], BOTH])
  })

  test('one started on older files and older types, and as a workspace is opened there', async () => {
    const workspace = await s.opened('Type')
    await field(workspace)
    await taken(await send(s.h, 'POST', `${WORKSPACES}/${workspace}/publish`, { accept: ACCEPT }))
    await published()
    const other = await startedOnOlder({ nodeId: 'second' })
    expect([await outside(), await listed()]).toEqual([[], BOTH])
    await other.server.poll()
    await copied(other.h, 'From the other')
    expect([await outside(), await listed()]).toEqual([[], BOTH])
  })

  test('a stylesheet and a script published since, the same', async () => {
    const workspace = await s.opened('Styles')
    for (const [area, name, content] of [
      ['stylesheet', 'site.css', 'body { color: navy; }\n'],
      ['script', 'site.js', 'console.log(2)\n'],
    ] as const) {
      const path = `${V1}/${area}/${encodeURIComponent(`/${name}`)}`
      await taken(await send(s.h, 'PUT', path, { content }, workspace))
    }
    await taken(await send(s.h, 'POST', `${WORKSPACES}/${workspace}/publish`, { accept: ACCEPT }))
    const files = new SiteFileRepository(s.db)
    const now = await files.list()
    const other = await startedOnOlder({ nodeId: 'second' })
    await copied(other.h, 'From the other')
    expect(await outside()).toEqual([])
    const after = await files.list()
    for (const path of [STYLES, SCRIPT])
      expect([path, after.get(path)]).toEqual([path, now.get(path)])
  })

  test('a file the server is behind on is asked about as it is published there, and others are not', async () => {
    await published()
    const other = await startedOnOlder({ nodeId: 'second' })
    const publishing = async (path: string, content: string) => {
      const { key } = (await (
        await taken(await send(other.h, 'POST', WORKSPACES, { name: path }))
      ).json()) as { key: string }
      await taken(await send(other.h, 'PUT', path, { content }, key))
      return send(other.h, 'POST', `${WORKSPACES}/${key}/publish`, { accept: ACCEPT })
    }
    const styles = `${V1}/stylesheet/${encodeURIComponent('/site.css')}`
    expect((await publishing(styles, 'body { color: olive; }\n')).status).toBe(200)
    const template = `${BACKOFFICE}/crombolo/api/types/${s.pageType}/template`
    const refused = await publishing(template, `${NEW}// more\n`)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain(`The file ${CHANGED} was changed in both`)
    expect((await listed()).template).toBe(true)
  })

  test('a public file published since is on no list, so nothing is recorded of one missing or older', async () => {
    const files = { 'logo.png': [2], 'new.png': [3] }
    for (const root of [s.root, older]) {
      mkdirSync(join(root, 'public'), { recursive: true })
      writeFileSync(join(root, 'public/logo.png'), new Uint8Array([1]))
    }
    const workspace = await s.opened('Logo')
    for (const [path, content] of Object.entries(files)) {
      const bytes = new Uint8Array(content)
      const put = `${WORKSPACES}/${workspace}/public-files?path=${path}`
      await taken(
        await s.h.call(put, {
          method: 'PUT',
          headers: {
            'content-type': 'application/octet-stream',
            'crombolo-sha256': sha256(bytes),
          },
          body: new Blob([bytes]),
        }),
      )
    }
    await taken(await send(s.h, 'POST', `${WORKSPACES}/${workspace}/publish`, { accept: ACCEPT }))
    const has = (root: string, path: string) => [...readFileSync(join(root, 'public', path))]
    for (const [path, content] of Object.entries(files)) expect(has(s.root, path)).toEqual(content)
    const list = [...(await new SiteFileRepository(s.db).list()).keys()]
    expect(list.filter((path) => path.startsWith('public/'))).toEqual([])

    const other = await startedOnOlder({ nodeId: 'second', publicDir: join(older, 'public') })
    await taken(await send(other.h, 'POST', WORKSPACES, { name: 'There' }))
    expect(await outside()).toEqual([])
    expect(has(older, 'logo.png')).toEqual([1])
    expect(existsSync(join(older, 'public/new.png'))).toBe(false)
  })

  test('workspaces opened on each in turn record nothing', async () => {
    await published()
    const other = await startedOnOlder({ nodeId: 'second' })
    for (const name of ['One', 'Two', 'Three']) {
      expect(await copied(other.h, `${name} there`)).toEqual(BOTH)
      expect(await copied(s.h, `${name} here`)).toEqual(BOTH)
    }
    expect([await outside(), await listed()]).toEqual([[], BOTH])
  })

  const noNote = () => rmSync(join(older, '.crombolo'), { recursive: true })
  for (const [says, prepare] of [
    [
      'with the note of the machine it was built on',
      () => expect(existsSync(join(older, NOTE))).toBe(true),
    ],
    ['with no note', noNote],
    [
      'that can’t be written to',
      () => {
        noNote()
        writeFileSync(join(older, '.crombolo'), '')
      },
    ],
  ] as const)
    test(`an older folder ${says} is behind`, async () => {
      prepare()
      await published()
      const other = await startedOnOlder({ nodeId: 'second' })
      await copied(other.h, 'From the other')
      expect([await outside(), await listed()]).toEqual([[], BOTH])
    })

  /** Another server started on the first one's folder, or the first one started again. */
  const startedAgain = (nodeId = s.h.server.config.nodeId) =>
    startedOnOlder({
      nodeId,
      siteDir: s.root,
      schemaDir: join(s.root, 'schema'),
      componentsDir: join(s.root, 'components'),
      componentsCacheDir: join(s.root, '.cache', 'components'),
      mediaDir: join(s.root, 'media'),
      stylesheetsDir: join(s.root, 'css'),
      scriptsDir: join(s.root, 'scripts'),
    })
  const changed = async () => (await outside()).map(([path, , after]) => [path, after])
  const ADDED = 'export default () => <i />\n'

  test('a file put back or taken away by hand is recorded, and one deleted and brought back', async () => {
    const before = readFileSync(join(s.root, CHANGED), 'utf8')
    await published()
    writeFileSync(join(s.root, CHANGED), before)
    rmSync(join(s.root, PART))
    await startedAgain()
    expect(await changed()).toEqual([
      [CHANGED, before],
      [PART, null],
    ])
    expect(await listed()).toEqual({ component: false, template: false })
    writeFileSync(join(s.root, PART), ADDED)
    await startedAgain()
    expect(await changed()).toContainEqual([PART, ADDED])
    expect((await listed()).component).toBe(true)
  })

  test('the first start with no note records what is new, leaves the rest, and writes it', async () => {
    const before = readFileSync(join(s.root, CHANGED), 'utf8')
    await published()
    rmSync(join(s.root, NOTE))
    writeFileSync(join(s.root, CHANGED), before)
    rmSync(join(s.root, PART))
    const css = join(s.root, 'css', 'site.css')
    writeFileSync(css, 'body { color: teal; }\n')
    await startedAgain()
    expect(await changed()).toEqual([[STYLES, 'body { color: teal; }\n']])
    expect(await listed()).toEqual(BOTH)
    expect(existsSync(join(s.root, NOTE))).toBe(true)
    writeFileSync(css, 'body { color: black; }\n')
    await startedAgain()
    expect(await changed()).toContainEqual([STYLES, 'body { color: black; }\n'])
  })

  test('two servers on one folder keep one note, and a file taken away is recorded once', async () => {
    const other = await startedAgain('second')
    await published()
    await other.server.poll()
    expect(await copied(other.h, 'There')).toEqual(BOTH)
    expect(await outside()).toEqual([])
    rmSync(join(s.root, PART))
    await copied(other.h, 'There again')
    await copied(s.h, 'Here')
    expect(await changed()).toEqual([[PART, null]])
  })

  test('a deploy step in an older folder records what is new there, and loses nothing', async () => {
    await published()
    writeFileSync(join(older, 'css', 'site.css'), 'body { color: teal; }\n')
    const { server } = await startedOnOlder({ nodeId: 'web', syncSchemaAtBoot: false })
    expect(await outside()).toEqual([])
    const lines: string[] = []
    const io = { say: (line: string) => lines.push(line) } as unknown as Io
    await recordFiles(io, s.db, server.config)
    expect(lines).toEqual(['  recorded 1 file(s) changed outside the back office'])
    expect(await changed()).toEqual([[STYLES, 'body { color: teal; }\n']])
    expect(await listed()).toEqual(BOTH)
    await recordFiles(io, s.db, server.config)
    expect(lines).toHaveLength(1)
  })

  test('a folder taken whole, as an import takes it: a file taken away, and one put back', async () => {
    await published()
    const { server } = await startedOnOlder({ nodeId: 'second' })
    expect(await listed()).toEqual(BOTH)
    await reconcileSiteFiles(s.db, await siteFileSourceFor(s.db, server.config), {
      by: 'import',
      start: true,
      whole: true,
    })
    expect((await changed()).map(([path]) => path)).toEqual([CHANGED, PART])
    expect(await listed()).toEqual({ component: false, template: false })
  })
})

describe(`a deploy from an older folder (${dialectUnderTest}, story 1245)`, () => {
  const LATER = 'export const Card = () => <p>Later</p>\n'

  test('`site deploy` puts a text back, and takes no file away by leaving it out', async () => {
    const d = await deployingSite()
    try {
      const before = d.text(CARD)
      const older = await deployment(d.h, (files) => files.delete(LONE))
      const { key } = (await (await d.send('POST', d.workspaces, { name: 'Card' })).json()) as {
        key: string
      }
      const card = `${V1}/partial-view/${encodeURIComponent('/shared/card.tsx')}`
      await d.ok(await d.send('PUT', card, { content: LATER }, key))
      expect((await d.publish(key)).status).toBe(200)
      expect(d.text(CARD)).toBe(LATER)
      const { status, body } = await d.apply(older, { aside: true, replaceFiles: true })
      expect(status).toBe(200)
      expect((await d.publish(body.workspace?.key as string)).status).toBe(200)
      expect(d.text(CARD)).toBe(before)
      expect((await new SiteFileRepository(d.h.server.db).list()).has(LONE)).toBe(true)
    } finally {
      await d.close()
    }
  })
})

/** The command runs in a process of its own, so its site is in a SQLite file. */
describe('`crombolo types sync` in an older folder (story 1245)', () => {
  test('records what is new there, and nothing it is behind on', async () => {
    const here = localSite('older-sync')
    const behind = `${here.dir}-older`
    try {
      deployedFolder({}, here.dir)
      const config = { workspaces: true, schemaWritable: true }
      const h = await serveSite(here, config, {}, { eachPublished: true })
      cpSync(here.dir, behind, { recursive: true })
      mkdirSync(join(here.dir, 'components/parts'), { recursive: true })
      writeFileSync(join(here.dir, PART), 'export default () => <i />\n')
      await h.db.close()
      const run = (dir: string, ...args: string[]) => {
        const env = here.env({
          CROMBOLO_SCHEMA_DIR: join(dir, 'schema'),
          CROMBOLO_COMPONENTS_DIR: join(dir, 'components'),
          CROMBOLO_WORKSPACES: 'true',
        })
        const done = command(args, { cwd: dir, env })
        expect(done.code, done.err).toBe(0)
        return done.out
      }
      const has = () =>
        withSiteDb(here, async (db) => (await new SiteFileRepository(db).list()).has(PART))
      expect(run(here.dir, 'types', 'sync')).toContain('recorded 1 file(s)')
      expect(await has()).toBe(true)
      run(behind, 'workspace', 'open', 'There')
      expect(await has()).toBe(true)
      expect(run(behind, 'types', 'sync')).not.toContain('recorded')
      expect(await has()).toBe(true)
    } finally {
      for (const dir of [here.dir, behind]) rmSync(dir, { recursive: true, force: true })
    }
  })
})

test('the note is in no package of the site’s code, whatever its patterns name', () => {
  const dir = localSite('note-stays').dir
  try {
    noteFiles(
      { siteDir: dir, schemaDir: join(dir, 'schema'), componentsDir: join(dir, 'components') },
      [[PART, 'export default 1\n']],
    )
    expect(existsSync(join(dir, NOTE))).toBe(true)
    const { paths } = selectCodeFiles(dir, ['**/*', '.crombolo/**'])
    expect(paths).toContain('crombolo.config.ts')
    expect(paths.filter((path) => path.startsWith('.crombolo'))).toEqual([])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('what is made of a file found otherwise than Main has it', () => {
  type Case = [
    says: string,
    folder: string | null,
    main: string | null,
    wasMains: boolean,
    had: string | null | undefined,
    next: NextForOutside,
  ]
  const cases: Case[] = [
    ['a text Main never had', 'other', 'now', false, undefined, 'record'],
    ['the same, where the folder had Main’s', 'other', 'now', false, 'now', 'record'],
    ['a new file', 'other', null, false, null, 'record'],
    ['an earlier text, nothing known', 'earlier', 'now', true, undefined, 'behind'],
    ['an earlier text, there all along', 'earlier', 'now', true, 'earlier', 'behind'],
    ['an earlier text of a file never there', 'earlier', 'now', true, null, 'behind'],
    ['an earlier text put back over Main’s', 'earlier', 'now', true, 'now', 'record'],
    ['a file Main deleted, nothing known', 'earlier', null, true, undefined, 'behind'],
    ['a file Main deleted, there all along', 'earlier', null, true, 'earlier', 'behind'],
    ['a file Main deleted, brought back', 'earlier', null, true, null, 'record'],
    ['a file missing, nothing known', null, 'now', false, undefined, 'missing'],
    ['a file missing, never there', null, 'now', false, null, 'missing'],
    ['a file taken away', null, 'now', false, 'now', 'record'],
    ['a file taken away while behind', null, 'now', false, 'earlier', 'record'],
  ]
  test.each(cases)('%s', (_, folder, main, wasMains, had, next) => {
    expect(nextForOutside({ folder, main, wasMains, had })).toBe(next)
  })

  test('is logged once for each site, however often it is found', () => {
    const dirs = { siteDir: '/one', schemaDir: '/one/schema', componentsDir: '/one/components' }
    const said = ['Older', { files: 'a' }] as const
    expect([sayOnce(dirs, ...said), sayOnce(dirs, ...said)]).toEqual([true, false])
    expect(sayOnce({ ...dirs, siteDir: '/two' }, ...said)).toBe(true)
    expect(sayOnce(dirs, 'Older', { files: 'b' })).toBe(true)
  })
})
