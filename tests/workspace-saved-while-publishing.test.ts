/**
 * Story 901: a workspace's types are saved whatever another workspace is publishing: against
 * Main as the publish left it, naming nothing of the other's.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import {
  ContentTypeRepository,
  DataTypeRepository,
  Locks,
  WorkspaceFileRepository,
} from '@crombolo/data'
import { MainMovedOn } from '../packages/server/src/definition-tree.ts'
import { definitionsRefusedResponse } from '../packages/server/src/definitions-refused.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  ADMIN,
  BACKOFFICE,
  bootServer,
  type Harness,
  signedInServer,
  signIn,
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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const TYPES = 'components/content-types'

const pageFile = (
  alias: string,
  title = 'Title',
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${alias}',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: '${title}' },
  },
})
`

type Model = Record<string, unknown> & { properties: Array<Record<string, unknown>> }

function folder(): string {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'saved-while-publishing-'))
  dirs.push(root)
  return root
}

const configOf = (root: string) => ({
  siteDir: root,
  schemaDir: join(root, 'schema'),
  componentsDir: join(root, 'components'),
  schemaWritable: true,
  workspaces: true,
})

const sender = (h: Harness) => (method: string, path: string, body?: unknown, workspace?: string) =>
  h.call(path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(workspace ? { 'crombolo-workspace': workspace } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

async function site() {
  const root = folder()
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    [`${TYPES}/contentPage.type.ts`]: pageFile('contentPage'),
    [`${TYPES}/contentPage.tsx`]: 'export default () => <main />\n',
  })
  const h = await signedInServer({ eachPublished: true, config: configOf(root) })
  open.push(h)
  const db = h.server.db
  const send = sender(h)
  const pageKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const opened = async (name: string) =>
    (await (await ok(await send('POST', WORKSPACES, { name }), 201)).json()) as { key: string }
  const typeModel = async (workspace?: string) =>
    (await (
      await ok(await send('GET', `${V1}/document-type/${pageKey}`, undefined, workspace))
    ).json()) as Model
  /** A type made in a workspace, and a page of it, as the publish that is held open has them. */
  const typeAndPage = async (workspace: string, alias: string) => {
    const id = crypto.randomUUID()
    const model = { ...(await typeModel(workspace)), id, alias, name: alias }
    await ok(
      await send(
        'POST',
        `${V1}/document-type`,
        { ...model, properties: [], containers: [] },
        workspace,
      ),
      201,
    )
    await ok(
      await send(
        'POST',
        `${V1}/document`,
        {
          documentType: { id },
          template: { id: typeTemplateKey(id) },
          parent: null,
          values: [],
          variants: [{ culture: null, segment: null, name: 'Secret plans' }],
        },
        workspace,
      ),
      201,
    )
    return id
  }
  /**
   * Publishes a workspace and makes `save` while it runs: the publish is held once it has the
   * definitions' lock, and let go when the save waits for that lock, or is over.
   */
  const whilePublishing = async (
    workspace: string,
    save: () => Promise<Response>,
    by: Harness = h,
  ) => {
    const held = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const waiting = Promise.withResolvers<void>()
    const spies: Array<{ mockRestore(): void }> = []
    let phase: 'starting' | 'held' | 'over' = 'starting'
    const watch = (locks: typeof db.locks) => {
      const take = locks.withLock.bind(locks)
      spies.push(
        spyOn(locks, 'withLock').mockImplementation(async (id, fn) => {
          if (phase === 'starting' && id === Locks.MediaTree) {
            phase = 'held'
            held.resolve()
            await release.promise
          } else if (phase === 'held' && id === Locks.Schema) {
            phase = 'over'
            waiting.resolve()
          }
          return take(id, fn) as never
        }),
      )
    }
    watch(db.locks)
    if (by !== h) watch(by.server.db.locks)
    try {
      const published = send('POST', `${WORKSPACES}/${workspace}/publish`, {})
      await Promise.race([
        held.promise,
        published.then(async (r) => {
          if (phase === 'starting') throw new Error(`Not held: ${r.status} ${await r.text()}`)
        }),
      ])
      const saved = save()
      await Promise.race([waiting.promise, saved])
      release.resolve()
      await ok(await published)
      return await saved
    } finally {
      release.resolve()
      for (const spy of spies) spy.mockRestore()
    }
  }
  const dataType = (name: string) => ({
    id: crypto.randomUUID(),
    name,
    editorAlias: 'Umbraco.TextBox',
    editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
    parent: null,
    values: [],
  })
  const newType = async (alias: string, extra: Record<string, unknown> = {}) => ({
    ...(await typeModel()),
    id: crypto.randomUUID(),
    alias,
    name: alias,
    properties: [],
    containers: [],
    ...extra,
  })
  return {
    h,
    db,
    root,
    pageKey,
    send,
    ok,
    opened,
    typeModel,
    typeAndPage,
    whilePublishing,
    dataType,
    newType,
  }
}

type Site = Awaited<ReturnType<typeof site>>

/** Each save that builds a workspace's types, or works on them, by what a person calls it. */
const SAVES: Record<string, (s: Site, workspace: string) => Promise<() => Promise<Response>>> = {
  'a data type': async (s, w) => () => s.send('POST', `${V1}/data-type`, s.dataType('Short'), w),
  'a page type': async (s, w) => {
    const model = await s.newType('mine')
    return () => s.send('POST', `${V1}/document-type`, model, w)
  },
  'a change to a page type': async (s, w) => {
    const model = { ...(await s.typeModel(w)), icon: 'icon-star' }
    return () => s.send('PUT', `${V1}/document-type/${s.pageKey}`, model, w)
  },
  'an element type': async (s, w) => {
    const model = await s.newType('myBlock', {
      isElement: true,
      allowedAsRoot: false,
      allowedTemplates: [],
      defaultTemplate: null,
    })
    return () => s.send('POST', `${V1}/document-type`, model, w)
  },
  'a media type': async (s, w) => () =>
    s.send(
      'POST',
      `${V1}/media-type`,
      {
        id: crypto.randomUUID(),
        alias: 'poster',
        name: 'Poster',
        icon: 'icon-picture',
        allowedAsRoot: true,
        variesByCulture: false,
        variesBySegment: false,
        isElement: false,
        properties: [],
        containers: [],
        allowedMediaTypes: [],
        compositions: [],
        collection: null,
      },
      w,
    ),
  'a language': async (s, w) => () =>
    s.send(
      'POST',
      `${V1}/language`,
      {
        isoCode: 'fr-FR',
        name: 'French',
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      },
      w,
    ),
  'a type moved to a folder': async (s, w) => () =>
    s.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/types/tree-move`,
      { alias: 'contentPage', folder: 'site' },
      w,
    ),
  "a type's template": async (s, w) => () =>
    s.send(
      'PUT',
      `${BACKOFFICE}/crombolo/api/types/${s.pageKey}/template`,
      { content: 'export default () => <main>Mine</main>\n' },
      w,
    ),
  'a workspace updated from Main': async (s, w) => () =>
    s.send('POST', `${WORKSPACES}/${w}/update`, {}),
  'a workspace opened': async (s) => () => s.send('POST', WORKSPACES, { name: 'Third' }),
}

describe(`a save while another workspace is published (${dialectUnderTest})`, () => {
  for (const [what, make] of Object.entries(SAVES))
    test(`${what} is saved, against Main as the publish left it`, async () => {
      const s = await site()
      const other = await s.opened('Other')
      const mine = await s.opened('Mine')
      await s.typeAndPage(other.key, 't2')
      const save = await make(s, mine.key)
      const saved = await s.whilePublishing(other.key, save)
      expect(saved.status, await saved.clone().text()).toBeLessThan(300)
      // What was saved goes with Main: another save, and the publish of it, are as ever.
      await s.ok(await s.send('POST', `${V1}/data-type`, s.dataType('After'), mine.key), 201)
      const all = await new ContentTypeRepository(s.db).all()
      expect(all.map((t) => t.alias)).toContain('t2')
      if (what !== 'a workspace opened') {
        await s.ok(await s.send('POST', `${WORKSPACES}/${mine.key}/publish`, {}))
        expect((await new ContentTypeRepository(s.db).all()).map((t) => t.alias)).toContain('t2')
      }
    }, 60_000)

  test('a workspace with types of its own built already keeps up as well', async () => {
    const s = await site()
    const other = await s.opened('Other')
    const mine = await s.opened('Mine')
    await s.ok(await s.send('POST', `${V1}/data-type`, s.dataType('First'), mine.key), 201)
    await s.typeAndPage(other.key, 't2')
    const saved = await s.whilePublishing(other.key, () =>
      s.send('POST', `${V1}/data-type`, s.dataType('Second'), mine.key),
    )
    expect(saved.status, await saved.clone().text()).toBe(201)
    const id = (await new ContentTypeRepository(s.db).byAlias('t2'))?.key
    await s.ok(await s.send('GET', `${V1}/document-type/${id}`, undefined, mine.key))
  }, 60_000)

  test("where Main's types and the workspace's do not go together, it is saved without Main's new ones, which stay", async () => {
    const s = await site()
    const other = await s.opened('Other')
    const mine = await s.opened('Mine')
    const { id } = await s.db.q
      .selectFrom('workspace')
      .select('id')
      .where('name', '=', 'Mine')
      .executeTakeFirstOrThrow()
    await s.typeAndPage(other.key, 't2')
    await s.typeAndPage(other.key, 't4')
    // The workspace has a file of its own that makes one of the same types, so both can't be used.
    await new WorkspaceFileRepository(s.db).write(
      Number(id),
      `${TYPES}/own/t4.type.ts`,
      pageFile('t4'),
    )
    const saved = await s.whilePublishing(other.key, () =>
      s.send('POST', `${V1}/data-type`, s.dataType('Short'), mine.key),
    )
    const text = await saved.text()
    expect(saved.status, text).toBe(201)
    for (const name of ['t2', 't4', 'Secret plans']) expect(text).not.toContain(name)
    const short = async () =>
      (await new DataTypeRepository(s.db).filter({ name: 'Short' }, { skip: 0, take: 5 })).total
    expect(await short()).toBe(0)

    // Publishing it takes nothing of Main's away, whatever it answers.
    const main = async () =>
      (await new ContentTypeRepository(s.db).all())
        .filter(({ alias }) => ['t2', 't4'].includes(alias))
        .map(({ alias, key }) => [alias, key])
        .sort()
    const was = await main()
    expect(was).toHaveLength(2)
    const published = await s.send('POST', `${WORKSPACES}/${mine.key}/publish`, {})
    expect(published.status, await published.clone().text()).toBe(409)
    expect(await main()).toEqual(was)
    expect(await short()).toBe(0)
  }, 60_000)

  test('one refused as Main has changed says to try again', async () => {
    const answer = definitionsRefusedResponse(new MainMovedOn())
    expect(answer?.status).toBe(409)
    expect(await answer?.json()).toMatchObject({
      operationStatus: 'MainChanged',
      detail: 'Main has changed. Update the workspace from Main, then try again.',
    })
  })

  test("types that can't be used are refused with why, as an answer", async () => {
    const s = await site()
    const mine = await s.opened('Mine')
    const { id } = await s.db.q
      .selectFrom('workspace')
      .select('id')
      .where('name', '=', 'Mine')
      .executeTakeFirstOrThrow()
    const files = new WorkspaceFileRepository(s.db)
    await files.write(Number(id), `${TYPES}/own/contentPage.type.ts`, pageFile('contentPage'))
    const twice = await s.send('POST', `${V1}/data-type`, s.dataType('Short'), mine.key)
    expect(twice.status).toBe(409)
    expect(((await twice.json()) as { detail: string }).detail).toContain('contentPage')

    // One the workspace itself took away while Main's pages use it.
    await files.write(Number(id), `${TYPES}/own/contentPage.type.ts`, null)
    await s.ok(
      await s.send('POST', `${V1}/document`, {
        documentType: { id: s.pageKey },
        template: { id: typeTemplateKey(s.pageKey) },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Home' }],
      }),
      201,
    )
    await files.write(Number(id), `${TYPES}/contentPage.type.ts`, null)
    const used = await s.send('POST', `${V1}/data-type`, s.dataType('Short'), mine.key)
    expect(used.status).toBe(409)
    expect(((await used.json()) as { detail: string }).detail).toBe(
      "contentPage is still in use, so it can't be removed.",
    )
  }, 60_000)
})

describe.skipIf(dialectUnderTest !== 'postgres')('a save on another server (postgres)', () => {
  test('is made while the first publishes, though its own files are behind', async () => {
    const s = await site()
    const root = folder()
    for (const part of ['schema', 'components'])
      cpSync(join(s.root, part), join(root, part), { recursive: true })
    const second = await signIn(
      await bootServer({
        eachPublished: true,
        keepDatabase: true,
        config: { ...configOf(root), nodeId: 'node-b' },
      }),
      ADMIN,
    )
    open.push(second)
    const there = sender(second)
    for (const [i, kind] of ['data-type', 'document-type'].entries()) {
      const other = await s.opened(`Other ${i}`)
      const mine = await s.opened(`Mine ${i}`)
      await s.typeAndPage(other.key, `t${i + 2}`)
      const body = kind === 'data-type' ? s.dataType('Short') : await s.newType('mine')
      const saved = await s.whilePublishing(
        other.key,
        () => there('POST', `${V1}/${kind}`, body, mine.key),
        second,
      )
      expect(saved.status, await saved.clone().text()).toBe(201)
    }
  }, 120_000)
})
