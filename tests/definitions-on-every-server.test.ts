/**
 * Story 1066: what a publish, a save, an upload or an undo makes of Main's definitions on one
 * server is taken up by every other on its database, with no restart; a deployment's isn't.
 */

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { currentSchemaState } from '@crombolo/data'
import { type CromboloConfig, type ServerHandle, syncSchemaDirectory } from '@crombolo/server'
import { writeZip } from '../packages/server/src/zip.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, resumed, V1 } from './support/harness.ts'
import { writeFiles } from './support/schema-files.ts'
import { secondServer } from './support/second-server.ts'
import { undone } from './support/undone.ts'
import {
  ACCEPT,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

setDefaultTimeout(180_000)

const API = `${BACKOFFICE}/crombolo/api`
const TYPE_FILE = 'components/content-types/contentPage.type.ts'
const TEMPLATE = `export default ({ model }) => <main>{model.text('title')} | {model.text('summary')}</main>\n`

interface TypeModel extends Record<string, unknown> {
  name: string
  properties: Array<Record<string, unknown>>
}

describe(`definitions on every server (${dialectUnderTest}, story 1066)`, () => {
  let s: OperationsSite
  const others: ServerHandle[] = []
  const disks: string[] = []

  beforeEach(async () => {
    s = await operationsSite()
  })
  afterEach(async () => {
    for (const other of others.splice(0)) await other.close()
    for (const disk of disks.splice(0)) rmSync(disk, { recursive: true, force: true })
    await s.close()
  })

  const placed = (root: string): Partial<CromboloConfig> => ({
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    componentsCacheDir: join(root, '.cache', 'components'),
    mediaDir: join(root, 'media'),
  })
  const copied = () => {
    const disk = `${s.root}-${disks.length + 2}`
    cpSync(s.root, disk, { recursive: true })
    disks.push(disk)
    return disk
  }
  const joined = async (config: Partial<CromboloConfig> = {}) => {
    const server = await secondServer(s.h.server, config)
    others.push(server)
    return { server, h: resumed(server, s.h.cookie()) }
  }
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

  const field = (type: TypeModel, alias: string) => ({
    ...type,
    properties: [
      ...type.properties,
      { ...type.properties[0], id: crypto.randomUUID(), alias, name: alias, sortOrder: 9 },
    ],
  })
  /** The page type given a field, in a workspace or in Main. */
  const withField = async (h: Harness, alias: string, workspace?: string) => {
    const path = `${V1}/document-type/${s.pageType}`
    const now = (await (await send(h, 'GET', path, undefined, workspace)).json()) as TypeModel
    await taken(await send(h, 'PUT', path, field(now, alias), workspace))
  }
  const templated = (h: Harness, workspace?: string) =>
    send(h, 'PUT', `${API}/types/${s.pageType}/template`, { content: TEMPLATE }, workspace)
  const publish = (h: Harness, workspace: string) =>
    send(h, 'POST', `${WORKSPACES}/${workspace}/publish`, { accept: ACCEPT })
  /** A field published with its template, on this server. */
  const published = async (h: Harness = s.h, alias = 'summary') => {
    const workspace = await s.opened()
    await withField(h, alias, workspace)
    if (alias === 'summary') await taken(await templated(h, workspace))
    await taken(await publish(h, workspace))
  }
  /** A page live with the field filled in. */
  const page = async (h: Harness = s.h) => {
    const id = crypto.randomUUID()
    const value = (alias: string, value: string) => ({ alias, culture: null, segment: null, value })
    await taken(
      await send(h, 'POST', `${V1}/document`, {
        id,
        documentType: { id: s.pageType },
        parent: null,
        values: [value('title', 'Hello'), value('summary', 'In short')],
        variants: [{ culture: null, segment: null, name: 'Home' }],
      }),
    )
    await taken(
      await send(h, 'PUT', `${V1}/document/${id}/publish`, {
        publishSchedules: [{ culture: null }],
      }),
    )
    return id
  }
  const visit = async (server: ServerHandle) => {
    const answer = await server.fetch(new Request(`${ORIGIN}/`))
    return { status: answer.status, etag: answer.headers.get('etag'), html: await answer.text() }
  }
  const healthOf = async (server: ServerHandle) =>
    (await (await server.fetch(new Request(`${ORIGIN}/health`))).json()) as Record<string, unknown>
  const caughtUp = async (server: ServerHandle) => {
    const health = await healthOf(server)
    expect(health).toMatchObject({ ok: true, readOnly: false, content: { behind: false } })
    expect(health).not.toHaveProperty('restart')
  }
  /** It shows the field, takes a save of a page and a publish of types, and keeps what is there. */
  const followed = async ({ server, h }: { server: ServerHandle; h: Harness }) => {
    await server.poll()
    expect((await visit(server)).html).toContain('In short')
    await caughtUp(server)
    expect(server.schema.nodeState).toEqual(s.h.server.schema.nodeState)
    await page(h)
    await published(h, 'another')
    await s.h.server.poll()
    const type = await s.read<TypeModel>(`/document-type/${s.pageType}`)
    expect(type.properties.map((p) => p.alias)).toEqual(['title', 'summary', 'another'])
    expect((await visit(s.h.server)).html).toContain('In short')
  }

  test('a field published through one is shown by another on the same disk, which takes writes', async () => {
    const other = await joined()
    await published()
    await page()
    await followed(other)
  })

  test('one with a disk of its own follows, and publishes types without losing any', async () => {
    const disk = copied()
    const other = await joined(placed(disk))
    await published()
    writeFileSync(
      join(disk, 'components/content-types/contentPage.tsx'),
      readFileSync(join(s.root, 'components/content-types/contentPage.tsx')),
    )
    await page()
    await followed(other)
    expect(readFileSync(join(disk, TYPE_FILE), 'utf8')).toContain('summary')
  })

  test('one with a disk of its own started after it, on the files from before, follows', async () => {
    const disk = copied()
    await published()
    writeFileSync(
      join(disk, 'components/content-types/contentPage.tsx'),
      readFileSync(join(s.root, 'components/content-types/contentPage.tsx')),
    )
    await page()
    const before = await currentSchemaState(s.db)
    const other = await joined(placed(disk))
    expect(await currentSchemaState(s.db)).toEqual(before)
    await followed(other)
  })

  test('a file changed by hand there is neither taken in nor written over', async () => {
    const disk = copied()
    const other = await joined({ ...placed(disk), development: false, schemaWritable: true })
    const own = `${readFileSync(join(disk, TYPE_FILE), 'utf8')}// half finished\n`
    writeFileSync(join(disk, TYPE_FILE), own)
    await published()
    await page()
    await other.server.poll()
    expect((await visit(other.server)).status).toBe(200)
    await page(other.h)
    expect(readFileSync(join(disk, TYPE_FILE), 'utf8')).toBe(own)
    const workspace = await s.opened()
    await withField(s.h, 'another', workspace)
    const refused = await publish(other.h, workspace)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('contentPage.type.ts')
    // Nor is a type or a data type published from there, though a workspace takes each.
    const path = `${V1}/document-type/${s.pageType}`
    const now = (await (await send(other.h, 'GET', path)).json()) as TypeModel
    const languages = await s.read<{ total: number }>('/language')
    for (const [method, at, body] of [
      ['PUT', path, field(now, 'fromThere')],
      [
        'POST',
        `${V1}/data-type`,
        {
          name: 'There',
          editorAlias: 'Umbraco.TextBox',
          editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
          parent: null,
          values: [],
        },
      ],
    ] as const) {
      const within = await s.opened()
      await taken(await send(other.h, method, at, body, within))
      const stopped = await publish(other.h, within)
      expect([at, stopped.status]).toEqual([at, 409])
      expect(await stopped.text()).toContain('contentPage.type.ts')
    }
    // A language is Main's own, and isn't saved from there either.
    const spoken = await send(other.h, 'POST', `${V1}/language`, {
      isoCode: 'fr-FR',
      name: 'French',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    expect(spoken.status).toBe(409)
    expect(await spoken.text()).toContain('contentPage.type.ts')
    expect((await s.read<{ total: number }>('/language')).total).toBe(languages.total)
    await withField(other.h, 'fromThere', await s.opened())
    const type = await s.read<TypeModel>(`/document-type/${s.pageType}`)
    expect(type.properties.map((p) => p.alias)).toEqual(['title', 'summary'])
  })

  test('one started with no schema folder follows', async () => {
    await published()
    await page()
    const bare = await joined({ schemaDir: join(s.root, 'none') })
    await bare.server.poll()
    expect((await visit(bare.server)).html).toContain('In short')
    await caughtUp(bare.server)
    await published(s.h, 'another')
    await bare.server.poll()
    await caughtUp(bare.server)
    await page(bare.h)
  })

  test('a field removed goes from the other, and one undone', async () => {
    await published()
    const id = await page()
    const other = await joined()
    const read = async () => {
      const answer = await other.server.fetch(
        new Request(`${ORIGIN}/umbraco/delivery/api/v2/content/item/${id}`),
      )
      return Object.keys(((await answer.json()) as { properties: object }).properties)
    }
    expect(await read()).toEqual(['title', 'summary'])
    const workspace = await s.opened()
    const path = `${V1}/document-type/${s.pageType}`
    const now = (await (await send(s.h, 'GET', path, undefined, workspace)).json()) as TypeModel
    const less = { ...now, properties: now.properties.filter((p) => p.alias !== 'summary') }
    await taken(await send(s.h, 'PUT', path, less, workspace))
    await taken(await publish(s.h, workspace))
    await other.server.poll()
    expect(await read()).toEqual(['title'])
    await caughtUp(other.server)
    const changes = (await (await send(s.h, 'GET', `${API}/changes`)).json()) as {
      items: Array<{ id: string }>
    }
    const last = changes.items[0]?.id
    await undone(s.h, last as string)
    await other.server.poll()
    expect(await read()).toEqual(['title', 'summary'])
    await caughtUp(other.server)
  })

  test('a type saved in Main, and files uploaded and applied, are taken up', async () => {
    // In development it would read the first's own files as they change, and be the one to raise it.
    const other = await joined({ development: false, schemaWritable: true })
    await withField(s.h, 'summary')
    await taken(await templated(s.h))
    await page()
    await other.server.poll()
    expect((await visit(other.server)).html).toContain('In short')
    await caughtUp(other.server)

    const file = `import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const readers = userGroup({ name: 'Readers', icon: 'icon-users', sections: ['site'], permissions: ['Umb.Document.Read'], languages: 'all' })\n`
    const zip = writeZip([
      { path: 'schema/user-groups/readers.ts', bytes: new TextEncoder().encode(file) },
    ])
    const at = `${API}/schema-transfer/import`
    await taken(
      await s.h.call(`${at}?name=one.zip`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: new Blob([zip as Uint8Array<ArrayBuffer>]),
      }),
    )
    await taken(await send(s.h, 'POST', `${at}/apply`, {}))
    await other.server.poll()
    await caughtUp(other.server)
    await page(other.h)
  })

  test('a page seen before it has caught up isn’t kept, there or by a cache in front', async () => {
    const other = await joined({
      cache: { mode: 'check', validator: 'published' },
    })
    await published()
    await page()
    const early = await visit(other.server)
    await other.server.poll()
    const late = await visit(other.server)
    expect(late.html).toContain('In short')
    if (!early.html.includes('In short')) expect(late.etag).not.toBe(early.etag)
    const again = await other.server.fetch(
      new Request(`${ORIGIN}/`, { headers: { 'if-none-match': early.etag ?? '""' } }),
    )
    if (!early.html.includes('In short')) expect(again.status).toBe(200)
  })

  test('a deployment with newer files: the field stays pending there, and the server behind', async () => {
    const disk = copied()
    const other = await joined()
    writeFiles(disk, {
      'schema/schema.ts': readFileSync(join(disk, 'schema/schema.ts'), 'utf8').replace(
        /version: '[^']*'/,
        "version: '9.0.0'",
      ),
      [TYPE_FILE]: readFileSync(join(disk, TYPE_FILE), 'utf8').replace(
        "name: 'Title' }",
        "name: 'Title' }, summary: { type: textstring, name: 'Summary' }",
      ),
    })
    const { config } = s.h.server
    const report = await syncSchemaDirectory(
      s.db,
      { ...config, ...placed(disk) },
      { nodeId: 'deployed', revision: config.schemaRevision },
    )
    expect(report.action).toBe('applied')
    await other.server.poll()
    expect(other.server.health()).toMatchObject({ ok: false, readOnly: true })
    const type = await s.read<TypeModel>(`/document-type/${s.pageType}`)
    expect(type.properties.map((p) => p.name)).toEqual(['Title', expect.stringContaining('9.0.0')])
    const save = await send(
      other.h,
      'POST',
      `${V1}/document`,
      s.body('document', 'Late'),
      await s.opened(),
    )
    expect(save.status).toBe(409)
    const RESTART =
      'This server has to be restarted to take the types that were published, so nothing was changed.'
    expect(await save.json()).toMatchObject({ detail: RESTART })
    expect(await healthOf(other.server)).toMatchObject({ restart: true })
    // The first server's database is past it for good; what closes it looks for damage alone.
    expect(existsSync(join(s.root, TYPE_FILE))).toBe(true)
  })
})
