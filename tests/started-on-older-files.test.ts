/**
 * Story 1245: a server started on the site's files as they were before a template was published
 * in the back office, with the same types: what its start records of the files it hasn't.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { currentSchemaState, SiteFileRepository } from '@crombolo/data'
import type { CromboloConfig, ServerHandle } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, resumed, V1 } from './support/harness.ts'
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
})
