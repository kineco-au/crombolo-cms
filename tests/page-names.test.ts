/**
 * Story 739: two pages of one name beside each other. A site never takes a change that a copy
 * of it with the same history must refuse, so a page made, renamed or moved beside one of its
 * name takes a free one. Two sites cannot share one Postgres schema in a test, so the source
 * runs first and its changes are taken as bytes.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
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
interface Staged {
  workspace: string | null
  conflicts: Array<{ says: string }>
}

/** One copy of the site, with no pages. */
async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'page-names-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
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
  const send = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const response = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(response.ok, `${method} ${path} ${await response.clone().text()}`).toBe(true)
    return response
  }
  const remote = async (path: string, init: RequestInit = {}) => {
    const response = await h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
    return response
  }
  const make = (
    name: string,
    options: { workspace?: string; parent?: string; title?: string; live?: boolean } = {},
  ) => {
    const id = crypto.randomUUID()
    return send(
      'POST',
      `${V1}/document`,
      {
        id,
        documentType: { id: typeKey },
        parent: options.parent ? { id: options.parent } : null,
        values: options.title
          ? [{ alias: 'title', culture: null, segment: null, value: options.title }]
          : [],
        variants: [{ culture: null, segment: null, name }],
      },
      options.workspace,
    ).then(async (response) => {
      if (options.live !== false) await publish(id, options.workspace)
      return { id, response }
    })
  }
  const publish = (id: string, workspace?: string) =>
    send(
      'PUT',
      `${V1}/document/${id}/publish`,
      { publishSchedules: [{ culture: null }] },
      workspace,
    )
  const read = async (id: string, workspace?: string) =>
    (await (await send('GET', `${V1}/document/${id}`, undefined, workspace)).json()) as {
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ culture: string | null; name: string; state: string }>
    }
  const nameOf = async (id: string, workspace?: string) =>
    (await read(id, workspace)).variants[0]?.name
  const rename = async (id: string, name: string, workspace?: string) => {
    const page = await read(id, workspace)
    return send(
      'PUT',
      `${V1}/document/${id}`,
      { ...page, variants: page.variants.map(({ culture }) => ({ culture, segment: null, name })) },
      workspace,
    )
  }
  const move = (id: string, target: string | null, workspace?: string) =>
    send('PUT', `${V1}/document/${id}/move`, { target: target ? { id: target } : null }, workspace)
  const opened = async (name: string) =>
    ((await (await send('POST', WORKSPACES, { name })).json()) as { key: string }).key
  const merge = async (key: string, accept: string[] = []) =>
    (await (await send('POST', `${WORKSPACES}/${key}/merge`, { accept })).json()) as {
      changeId: string
      merged: Array<{ key: string; name: string }>
    }
  /** A change made here, as its bundle's bytes. */
  const take = async (id: string): Promise<Bytes> => {
    const response = await remote(`changes/${id}/bundle`)
    expect(response.status, await response.clone().text()).toBe(200)
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      sha: response.headers.get('crombolo-sha256') as string,
    }
  }
  const stage = async (change: Bytes): Promise<Staged> => {
    const response = await remote('changes?stage=true', {
      method: 'PUT',
      body: change.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': change.sha, 'content-type': 'application/gzip' },
    })
    return (await response.json()) as Staged
  }
  const documents = new DocumentRepository(db)
  /** The names below a page, or at the top level, in order. */
  const below = async (parent: string | null = null) =>
    (await documents.children(parent, 0, 100)).items.map((node) => node.text)
  const close = async () => {
    open.splice(open.indexOf(h), 1)
    await h.db.close()
  }
  return {
    h,
    db,
    documents,
    typeKey,
    send,
    remote,
    make,
    publish,
    read,
    nameOf,
    rename,
    move,
    opened,
    merge,
    take,
    stage,
    below,
    close,
  }
}

describe(`two pages of one name (${dialectUnderTest})`, () => {
  test('two merged on one site: the second one’s change is refused on a copy with the same history', async () => {
    const source = await site()
    const changes: Bytes[] = []
    for (const called of ['One', 'Two']) {
      const workspace = await source.opened(called)
      await source.make('Team', { workspace })
      changes.push(await source.take((await source.merge(workspace)).changeId))
    }
    expect(await source.below()).toEqual(['Team', 'Team'])
    await source.close()

    const copy = await site()
    const first = await copy.stage(changes[0] as Bytes)
    expect(first.conflicts).toEqual([])
    await copy.merge(first.workspace as string)
    expect(await copy.below()).toEqual(['Team'])
    const second = await copy.stage(changes[1] as Bytes)
    expect(second.conflicts.map((c) => c.says).join()).toContain(
      '"Team" was made here too, as "Team", at the same address.',
    )
  }, 30_000)
})
