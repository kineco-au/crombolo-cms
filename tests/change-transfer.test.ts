/**
 * Story 383: a change moves from one site to another. Exported from where it was
 * made, it applies to another copy of the site: only what it altered is written,
 * a field the target changed since is a conflict that leaves a workspace holding
 * the change, and a change is applied once. Staged, it waits in a workspace
 * nobody edits, and is applied by that workspace's merge.
 *
 * Two sites cannot share one Postgres schema in a test, so each test runs the
 * source first, takes its change as bytes, and then the target.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  normaliseUuid,
  RemotePermissions,
  SYSTEM_MEDIA_TYPE_KEYS,
  typeTemplateKey,
} from '@crombolo/core'
import {
  ChangeRepository,
  ContentTypeRepository,
  DataTypeRepository,
  NodeRepository,
  PublicAccessRepository,
  UserGroupRepository,
} from '@crombolo/data'
import {
  checkBundleContent,
  encodePng,
  exportSite,
  extractTarball,
  installBundleContent,
  REMOTE_API_PATH,
} from '@crombolo/server'
import { type ChangeBundle, revertRun } from '@crombolo/transfer'
import { packChange } from '../packages/server/src/remote-changes.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { changedInTheBin, takenOut } from './support/out-of-the-bin.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { untar } from './support/tar.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
  // Closing each test's sites outlasts the default under a full run's load.
}, 30_000)

/** The page type; with `children: false` it allows nothing under it. */
const pageTypeTs = (children = true) =>
  `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { tags } from '../../components/data-types/tags.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,${children ? '\n  get allowChildren() {\n    return [contentPage]\n  },' : ''}
  properties: {
    title: { type: textstring, name: 'Title' },
    intro: { type: textstring, name: 'Intro' },
    tags: { type: tags, name: 'Tags' },
  },
})
`
const PAGE_TS = pageTypeTs()

const TAG = '6b2f1f0e-3c1d-4a8e-9f00-000000000456'
const TAG_TS = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const tag = blockType({
  key: '${TAG}',
  name: 'Tag',
  properties: { label: { type: textstring, name: 'Label' } },
})
`
const TAGS_TS = `import { dataType } from '@crombolo/crombolo/schema'
import { tag } from '../../components/content-types/tag.type.ts'

export const tags = dataType({
  name: 'Tags',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: tag }],
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000383'

const POST_TS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

// Kept by every save.
export const post = pageType({
  name: 'Post',
  allowAtRoot: true,
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`

interface Bytes {
  bytes: Uint8Array
  sha: string
}

/** One copy of the site, holding Home as both copies began; with `styles`, a stylesheet too. */
async function site(
  options: {
    styles?: string
    pageType?: string
    files?: Record<string, string>
    maxUpload?: number
    /** Story 494: the live site, which holds this one's members (545). */
    liveSite?: { address: string; client: { id: string; secret: string } }
    /** Story 669: its pages made in Main though a workflow covers them, as before. */
    asBefore669?: boolean
  } = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': options.pageType ?? PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/tag.type.ts': TAG_TS,
    'components/data-types/tags.type.ts': TAGS_TS,
    ...options.files,
  })
  if (options.styles !== undefined) {
    mkdirSync(join(root, 'css'), { recursive: true })
    writeFileSync(join(root, 'css', 'site.css'), options.styles)
  }
  const h = await signedInServer({
    ...(options.asBefore669 ? { server: { asBefore669: true } } : {}),
    config: {
      // Every folder a replace may clear is the test's own: the defaults are this repository's.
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
      ...(options.liveSite ? { liveSite: options.liveSite } : {}),
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: options.maxUpload ?? 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = (method: string, path: string, body?: unknown, headers = {}) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const remote = (path: string, init: RequestInit = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  const page = async (
    name: string,
    values: Record<string, string>,
    options: { key?: string; parent?: string | null; workspace?: string } = {},
  ) => {
    const created = await send(
      'POST',
      `${V1}/document`,
      {
        ...(options.key ? { id: options.key } : {}),
        documentType: { id: typeKey },
        parent: options.parent ? { id: options.parent } : null,
        values: Object.entries(values).map(([alias, value]) => ({
          alias,
          culture: null,
          segment: null,
          value,
        })),
        variants: [{ culture: null, segment: null, name }],
      },
      options.workspace ? { 'crombolo-workspace': options.workspace } : {},
    )
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    if (options.workspace) return key
    const published = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
    return key
  }
  const read = async (key: string, workspace?: string) =>
    (await (
      await h.call(`${V1}/document/${key}`, {
        headers: workspace ? { 'crombolo-workspace': workspace } : {},
      })
    ).json()) as Record<string, unknown> & {
      values: Array<{ alias: string; value: unknown }>
    }
  const fieldValue = async (key: string, alias: string, workspace?: string) =>
    (await read(key, workspace)).values.find((v) => v.alias === alias)?.value
  /** Saves values on a page, in a workspace when one is named. */
  const edit = async (key: string, values: Record<string, string>, workspace?: string) => {
    const document = await read(key, workspace)
    const merged = document.values.map((v) =>
      v.alias in values ? { ...v, value: values[v.alias] } : v,
    )
    for (const [alias, value] of Object.entries(values))
      if (!merged.some((v) => v.alias === alias))
        merged.push({ alias, culture: null, segment: null, value } as never)
    const headers = workspace ? { 'crombolo-workspace': workspace } : {}
    const saved = await send(
      'PUT',
      `${V1}/document/${key}`,
      { ...document, values: merged },
      headers,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    if (workspace) return
    const published = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
  }
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  const merge = async (key: string, accept: string[] = []) => {
    const response = await send('POST', `${WORKSPACES}/${key}/publish`, { accept })
    expect(response.status, await response.clone().text()).toBe(200)
  }
  const changes = async () =>
    (
      (await (await remote('changes')).json()) as {
        items: Array<{
          id: string
          key: string
          kind: string
          name: string | null
          status?: string
        }>
      }
    ).items
  /** A change taken from this site as its bundle's bytes. */
  const take = async (path: string): Promise<Bytes> => {
    const response = await remote(path)
    expect(response.status, await response.clone().text()).toBe(200)
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      sha: response.headers.get('crombolo-sha256') as string,
    }
  }
  /** A change sent here: applied, or staged with `?stage=true`. */
  const put = async (change: Bytes, query = '') =>
    remote(`changes${query}`, {
      method: 'PUT',
      body: change.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': change.sha, 'content-type': 'application/gzip' },
    })
  const held = async (keys: string[]) =>
    ((await (await remote(`changes/held?keys=${keys.join(',')}`)).json()) as { held: string[] })
      .held
  const close = async () => {
    open.splice(open.indexOf(h), 1)
    await h.db.close()
  }
  /** An image made, in a workspace when one is named: its key and its file's address. */
  const image = async (name: string, workspace?: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set(
      'File',
      new File(
        [
          encodePng({
            width: 2,
            height: 2,
            data: new Uint8Array(16).fill(200),
          }) as Uint8Array<ArrayBuffer>,
        ],
        `${name}.png`,
      ),
    )
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    const made = await send(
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
        variants: [{ culture: null, segment: null, name }],
      },
      workspace ? { 'crombolo-workspace': workspace } : {},
    )
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const media = (await (
      await h.call(`${V1}/media/${key}`, {
        headers: workspace ? { 'crombolo-workspace': workspace } : {},
      })
    ).json()) as { values: Array<{ alias: string; value: { src: string } }> }
    return { key, src: media.values.find((v) => v.alias === 'umbracoFile')?.value.src as string }
  }
  /** Story 458: the stylesheet saved, in a workspace when one is named, and read back. */
  const styles = async (content: string, workspace?: string) => {
    const saved = await send(
      'PUT',
      `${V1}/stylesheet/${encodeURIComponent('/site.css')}`,
      { content },
      workspace ? { 'crombolo-workspace': workspace } : {},
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const stylesheet = async () =>
    (
      (await (await send('GET', `${V1}/stylesheet/${encodeURIComponent('/site.css')}`)).json()) as {
        content: string
      }
    ).content
  await page('Home', { title: 'Welcome', intro: 'Hello' }, { key: HOME })
  return {
    root,
    styles,
    stylesheet,
    image,
    h,
    typeKey,
    send,
    remote,
    page,
    read,
    fieldValue,
    edit,
    opened,
    merge,
    changes,
    take,
    put,
    held,
    close,
  }
}

/** The source: a change made there by a workspace's merge, taken as bytes. */
async function madeThere(
  work: (s: Awaited<ReturnType<typeof site>>, w: string) => Promise<void>,
  accept: string[] = [],
  before: (s: Awaited<ReturnType<typeof site>>) => Promise<void> = async () => {},
) {
  const source = await site()
  await before(source)
  const workspace = await source.opened('Spring sale')
  await work(source, workspace.key)
  await source.merge(workspace.key, accept)
  const made = (await source.changes())[0] as { id: string; key: string }
  const bundle = await source.take(`changes/${made.id}/bundle`)
  await source.close()
  return { key: made.key, bundle }
}

describe(`a change moved between sites (${dialectUnderTest})`, () => {
  test('a change exported from one site applies to another, and is applied once', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    expect(made.key).toMatch(/^[0-9a-f-]{36}$/)
    const target = await site()
    const applied = await target.put(made.bundle)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
    expect(await target.held([made.key])).toEqual([made.key])

    const again = await target.put(made.bundle)
    expect(((await again.json()) as { skipped: string[] }).skipped).toEqual([made.key])
  }, 20_000)

  test('a change reverted where it was applied is not held, and staged again applies again', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    expect((await target.put(made.bundle)).status).toBe(200)
    const applied = (await target.changes()).find((c) => c.key === made.key)
    expect(applied).toBeDefined()
    const reverted = await target.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${applied?.id}/revert`,
      {},
    )
    expect(reverted.status, await reverted.clone().text()).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Welcome')
    expect(await target.held([made.key])).toEqual([])

    const staged = await target.put(made.bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const body = (await staged.json()) as { workspace?: string; skipped: string[] }
    expect(body.skipped).toEqual([])
    await target.merge(body.workspace as string)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
  }, 20_000)

  test('a change applied, reverted and applied again three times is held as the latest left it', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    const revert = async () => {
      const applied = (await target.changes()).find(
        (c) => c.key === made.key && c.status === 'applied',
      )
      const reverted = await target.send(
        'POST',
        `${BACKOFFICE}/crombolo/api/changes/${applied?.id}/revert`,
        {},
      )
      expect(reverted.status, await reverted.clone().text()).toBe(200)
      expect(await target.held([made.key])).toEqual([])
    }
    const apply = async () => {
      const staged = await target.put(made.bundle, '?stage=true')
      const body = (await staged.json()) as { workspace?: string; skipped: string[] }
      expect(body.skipped).toEqual([])
      await target.merge(body.workspace as string)
      expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
      expect(await target.held([made.key])).toEqual([made.key])
    }
    await apply()
    await revert()
    await apply()
    await revert()
    await apply()
    const again = await target.put(made.bundle)
    expect(((await again.json()) as { skipped: string[] }).skipped).toEqual([made.key])
  }, 30_000)

  test('a change whose revert is reverted is held again, so staged again it is skipped', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    expect((await target.put(made.bundle)).status).toBe(200)
    const applied = (await target.changes()).find((c) => c.key === made.key)
    const reverted = await target.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${applied?.id}/revert`,
      {},
    )
    expect(reverted.status, await reverted.clone().text()).toBe(200)
    const { revertId } = (await reverted.json()) as { revertId: string }
    expect(await target.held([made.key])).toEqual([])

    const undone = await target.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${revertId}/revert`,
      {},
    )
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
    expect(await target.held([made.key])).toEqual([made.key])
    expect((await target.changes()).find((c) => c.id === applied?.id)?.status).toBe('applied')

    const again = await target.put(made.bundle, '?stage=true')
    expect(((await again.json()) as { skipped: string[] }).skipped).toEqual([made.key])
  }, 30_000)

  test('a change that moves a field to another type, keeping its key, moves it here (story 928)', async () => {
    const partTs = `import { composition } from '@crombolo/crombolo/schema'

export const part = composition({ name: 'Part', properties: {} })
`
    const files = {
      'components/content-types/part.type.ts': partTs,
      'components/content-types/contentPage.type.ts': PAGE_TS.replace(
        "'../../components/data-types/tags.type.ts'",
        "'../../components/data-types/tags.type.ts'\nimport { part } from './part.type.ts'",
      ).replace('  allowAtRoot: true,', '  allowAtRoot: true,\n  compositions: [part],'),
    }
    const fieldsOf = async (s: Awaited<ReturnType<typeof site>>) => {
      const types = new ContentTypeRepository(s.h.server.db)
      const of = async (alias: string) =>
        (await types.byAlias(alias))?.properties.map((p) => p.alias)
      return { page: await of('contentPage'), part: await of('part') }
    }
    const source = await site({ files })
    const types = new ContentTypeRepository(source.h.server.db)
    const partKey = (await types.byAlias('part'))?.key as string
    const { key: here } = await source.opened('Moves')
    const at = { 'crombolo-workspace': here }
    type Type = { properties: Array<{ alias: string }> }
    const typeOf = async (key: string) =>
      (await (await source.send('GET', `${V1}/document-type/${key}`, undefined, at)).json()) as Type
    const [page, part] = [await typeOf(source.typeKey), await typeOf(partKey)]
    const intro = page.properties.filter((p) => p.alias === 'intro')
    for (const [key, type] of [
      [source.typeKey, { ...page, properties: page.properties.filter((p) => p.alias !== 'intro') }],
      [partKey, { ...part, properties: intro.map((p) => ({ ...p, container: null })) }],
    ] as const) {
      const saved = await source.send('PUT', `${V1}/document-type/${key}`, type, at)
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    await source.merge(here, ['property-retired'])
    const made = (await source.changes())[0] as { id: string; key: string }
    const bundle = await source.take(`changes/${made.id}/bundle`)
    await source.close()

    const target = await site({ files })
    await giveAdminsInstallCode(target.h)
    const applied = await target.put(bundle, '?accept=property-retired')
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await fieldsOf(target)).toEqual({ page: ['title', 'tags'], part: ['intro'] })
    expect(await target.fieldValue(HOME, 'intro')).toBe('Hello')

    const id = (await target.changes()).find((c) => c.key === made.key)?.id
    const reverted = await target.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${id}/revert`,
      {},
    )
    expect(reverted.status, await reverted.clone().text()).toBe(200)
    expect(await fieldsOf(target)).toEqual({ page: ['title', 'intro', 'tags'], part: [] })
    expect(await target.fieldValue(HOME, 'intro')).toBe('Hello')
  }, 30_000)

  test('a change made here and reverted is still held, so it does not come back', async () => {
    const source = await site()
    const workspace = await source.opened('Spring sale')
    await source.edit(HOME, { title: 'Spring sale' }, workspace.key)
    await source.merge(workspace.key)
    const made = (await source.changes())[0] as { id: string; key: string }
    const bundle = await source.take(`changes/${made.id}/bundle`)
    const reverted = await source.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${made.id}/revert`,
      {},
    )
    expect(reverted.status, await reverted.clone().text()).toBe(200)
    expect(await source.held([made.key])).toEqual([made.key])
    const again = await source.put(bundle, '?stage=true')
    expect(((await again.json()) as { skipped: string[] }).skipped).toEqual([made.key])
    expect(await source.fieldValue(HOME, 'title')).toBe('Welcome')
    await source.close()
  }, 20_000)

  test('a language, a dictionary item and a blueprint made in a workspace travel with its change', async () => {
    const greeting = crypto.randomUUID()
    const blueprint = crypto.randomUUID()
    let typeKey = ''
    const made = await madeThere(async (s, w) => {
      typeKey = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))
        ?.key as string
      const at = { 'crombolo-workspace': w }
      const sent = [
        await s.send(
          'POST',
          `${V1}/language`,
          {
            isoCode: 'da-DK',
            name: 'Danish',
            isDefault: false,
            isMandatory: false,
            fallbackIsoCode: null,
          },
          at,
        ),
        await s.send(
          'POST',
          `${V1}/dictionary`,
          {
            id: greeting,
            name: 'Greeting',
            parent: null,
            translations: [{ isoCode: 'en-US', translation: 'Hello' }],
          },
          at,
        ),
        await s.send(
          'POST',
          `${V1}/document-blueprint`,
          {
            id: blueprint,
            documentType: { id: typeKey },
            parent: null,
            values: [{ alias: 'title', culture: null, segment: null, value: 'Sale' }],
            variants: [{ culture: null, segment: null, name: 'Sale page' }],
          },
          at,
        ),
      ]
      for (const response of sent) expect(response.status, await response.clone().text()).toBe(201)
    })
    const target = await site()
    const applied = await target.put(made.bundle)
    expect(applied.status, await applied.clone().text()).toBe(200)
    const isos = (
      (await (await target.send('GET', `${V1}/language?skip=0&take=50`)).json()) as {
        items: Array<{ isoCode: string }>
      }
    ).items.map((l) => l.isoCode)
    expect(isos).toContain('da-DK')
    expect((await target.send('GET', `${V1}/dictionary/${greeting}`)).status).toBe(200)
    expect((await target.send('GET', `${V1}/document-blueprint/${blueprint}`)).status).toBe(200)
  }, 30_000)

  test('a property the change did not touch keeps the target’s edit', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    await target.edit(HOME, { intro: 'Edited here' })
    expect((await target.put(made.bundle)).status).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
    expect(await target.fieldValue(HOME, 'intro')).toBe('Edited here')
  }, 20_000)

  test('a field the target changed since is refused, named, and the change waits in a workspace', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    await target.edit(HOME, { title: 'Ours' })
    const refused = await target.put(made.bundle)
    expect(refused.status).toBe(409)
    const body = (await refused.json()) as {
      conflicts: Array<{ says: string }>
      workspace: string
    }
    expect(body.conflicts.map((c) => c.says).join(' ')).toContain('title')
    expect(await target.fieldValue(HOME, 'title')).toBe('Ours')
    // Story 457: left locked, settled only once someone opens it to work in.
    const locked = await target.send('POST', `${WORKSPACES}/${body.workspace}/conflicts`, {
      page: HOME,
      answers: { 'title||': 'mine' },
    })
    expect(locked.status).toBe(409)
    expect(((await locked.json()) as { message: string }).message).toContain('applied whole')
    const opened = await target.send('POST', `${WORKSPACES}/${body.workspace}/editable`)
    expect(opened.status, await opened.clone().text()).toBe(200)
    expect(((await opened.json()) as { staged: boolean }).staged).toBe(false)
    // Left to settle: edited there, the edit kept as its answer, and merged.
    await target.edit(HOME, { title: 'Spring sale, ours' }, body.workspace)
    expect(
      (
        await target.send('POST', `${WORKSPACES}/${body.workspace}/conflicts`, {
          page: HOME,
          answers: { 'title||': 'mine' },
        })
      ).status,
    ).toBe(200)
    await target.merge(body.workspace)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale, ours')
    expect(await target.held([made.key])).toEqual([made.key])
  }, 20_000)

  test('story 456: a change leaving blocks a save would refuse is refused, naming the page and path', async () => {
    const tags = (...labels: string[]) => {
      const data = labels.map((label) => ({
        key: crypto.randomUUID(),
        contentTypeKey: TAG,
        values: [
          {
            alias: 'label',
            editorAlias: 'Umbraco.TextBox',
            culture: null,
            segment: null,
            value: label,
          },
        ],
      }))
      return {
        layout: { 'Umbraco.BlockList': data.map((d) => ({ contentKey: d.key })) },
        contentData: data,
        settingsData: [],
      }
    }
    const made = await madeThere((s, w) =>
      s.edit(HOME, { tags: tags('Spring', 'Sale') as never }, w),
    )
    const target = await site()
    // The target allows one tag at most: the change would leave Home holding two.
    const dataTypes = new DataTypeRepository(target.h.server.db)
    const type = await dataTypes.byAlias('tags')
    if (!type) throw new Error('no tags data type')
    await dataTypes.save({
      ...type,
      values: [...type.values, { alias: 'validationLimit', value: { max: 1 } }],
    })
    const refused = await target.put(made.bundle)
    expect(refused.status).toBe(409)
    const says = ((await refused.json()) as { conflicts: Array<{ says: string }> }).conflicts
      .map((c) => c.says)
      .join(' ')
    expect(says).toContain('"Home" holds what a save refuses')
    expect(says).toContain(
      "at $.values[?(@.alias == 'tags' && @.culture == null && @.segment == null)].value: Maximum 1 entries, 1 too many.",
    )
    expect(await target.fieldValue(HOME, 'tags')).toBeFalsy()
  }, 20_000)

  test('story 439: the field the target changed since is held with both values, and answered either way', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    for (const [answer, kept] of [
      ['mine', 'Spring sale'],
      ['theirs', 'Ours'],
    ] as const) {
      const target = await site()
      await target.edit(HOME, { title: 'Ours' })
      const staged = await target.put(made.bundle, '?stage=true')
      expect(staged.status).toBe(409)
      const { workspace } = (await staged.json()) as { workspace: string }
      // The merge asks, with what each side has; until answered it is refused, naming it.
      const plan = (await (
        await target.send('GET', `${WORKSPACES}/${workspace}/publish`)
      ).json()) as {
        conflicts: Array<{ key: string; field: string; mine: unknown; theirs: unknown }>
      }
      expect(plan.conflicts).toMatchObject([
        { key: HOME, field: 'title||', mine: 'Spring sale', theirs: 'Ours' },
      ])
      const refused = await target.send('POST', `${WORKSPACES}/${workspace}/publish`, {
        accept: [],
      })
      expect(refused.status).toBe(409)
      expect(await target.fieldValue(HOME, 'title')).toBe('Ours')

      // Story 457: answered only once opened to work in.
      const locked = { page: HOME, answers: { 'title||': answer } }
      expect(
        (await target.send('POST', `${WORKSPACES}/${workspace}/conflicts`, locked)).status,
      ).toBe(409)
      expect((await target.send('POST', `${WORKSPACES}/${workspace}/editable`)).status).toBe(200)
      const answered = await target.send('POST', `${WORKSPACES}/${workspace}/conflicts`, {
        page: HOME,
        answers: { 'title||': answer },
      })
      expect(answered.status, await answered.clone().text()).toBe(200)
      await target.merge(workspace)
      expect(await target.fieldValue(HOME, 'title')).toBe(kept)
      expect(await target.held([made.key])).toEqual([made.key])
    }
  }, 40_000)

  test('a staged change is looked at in a workspace nobody edits, and applied by its merge', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    const staged = await target.put(made.bundle, '?stage=true')
    expect(staged.status).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    expect(await target.fieldValue(HOME, 'title')).toBe('Welcome')
    expect(await target.fieldValue(HOME, 'title', workspace)).toBe('Spring sale')
    const document = await target.read(HOME, workspace)
    const edited = await target.send('PUT', `${V1}/document/${HOME}`, document, {
      'crombolo-workspace': workspace,
    })
    expect(edited.status).toBe(409)
    await target.merge(workspace)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
    expect(await target.held([made.key])).toEqual([made.key])
    // Applied as it came, it is recorded as the staged change itself (story 681).
    expect((await target.changes())[0]?.key).toBe(made.key)
  }, 20_000)

  test('story 1039: a page the change moved into what is below it here is said, and stays', async () => {
    const [below, moved] = [crypto.randomUUID(), crypto.randomUUID()]
    const made = await madeThere(
      async (s, w) => {
        await s.edit(moved, { title: 'Moved' }, w)
        const into = { target: { id: below } }
        const headers = { 'crombolo-workspace': w }
        expect((await s.send('PUT', `${V1}/document/${moved}/move`, into, headers)).status).toBe(
          200,
        )
      },
      [],
      async (s) => {
        await s.page('Below', { title: 'Below' }, { key: below })
        await s.page('Moved', { title: 'First' }, { key: moved })
      },
    )
    const target = await site()
    await target.page('Moved', { title: 'First' }, { key: moved })
    await target.page('Below', { title: 'Below' }, { key: below, parent: moved })
    const answer = await target.put(made.bundle)
    expect(answer.status).toBe(409)
    const { conflicts } = (await answer.json()) as { conflicts: Array<{ says: string }> }
    expect(conflicts.map((c) => c.says).join(' ')).toContain('"Moved" could not be moved here.')
  }, 20_000)

  test('several changes staged together are applied together', async () => {
    const source = await site()
    const first = await source.opened('First')
    await source.edit(HOME, { title: 'One' }, first.key)
    await source.merge(first.key)
    const second = await source.opened('Second')
    await source.edit(HOME, { intro: 'Two' }, second.key)
    await source.merge(second.key)
    const all = await source.changes()
    const one = all.find((c) => c.name === 'First')
    const two = all.find((c) => c.name === 'Second')
    const bundles = [
      await source.take(`changes/${one?.id}/bundle`),
      await source.take(`changes/${two?.id}/bundle`),
    ]
    await source.close()

    const target = await site()
    const staged = (await (await target.put(bundles[0] as Bytes, '?stage=true')).json()) as {
      workspace: string
    }
    expect(
      (await target.put(bundles[1] as Bytes, `?stage=true&into=${staged.workspace}`)).status,
    ).toBe(200)
    expect(await target.fieldValue(HOME, 'intro', staged.workspace)).toBe('Two')
    await target.merge(staged.workspace)
    expect(await target.fieldValue(HOME, 'title')).toBe('One')
    expect(await target.fieldValue(HOME, 'intro')).toBe('Two')
    expect((await target.held([one?.key as string, two?.key as string])).sort()).toEqual(
      [one?.key as string, two?.key as string].sort(),
    )
  }, 30_000)

  test('a file two changes edit, staged together, is applied as the last left it', async () => {
    const source = await site()
    type Language = { isoCode: string; name: string; isDefault: boolean } & Record<string, unknown>
    const languages = async (s: Awaited<ReturnType<typeof site>>) =>
      (
        (await (await s.send('GET', `${V1}/language?skip=0&take=10`)).json()) as {
          items: Language[]
        }
      ).items
    const { isoCode, ...language } = (await languages(source)).find((l) => l.isDefault) as Language
    const renameIn = async (change: string, name: string) => {
      const workspace = await source.opened(change)
      const saved = await source.send(
        'PUT',
        `${V1}/language/${isoCode}`,
        { ...language, name },
        { 'crombolo-workspace': workspace.key },
      )
      expect(saved.status, await saved.text()).toBeLessThan(300)
      await source.merge(workspace.key)
    }
    // The languages file, which both sites hold: edited by one change, then by the next.
    await renameIn('First rename', 'First name')
    await renameIn('Second rename', 'Second name')
    const all = await source.changes()
    const bundles = [
      await source.take(`changes/${all.find((c) => c.name === 'First rename')?.id}/bundle`),
      await source.take(`changes/${all.find((c) => c.name === 'Second rename')?.id}/bundle`),
    ]
    await source.close()

    const target = await site()
    const staged = (await (await target.put(bundles[0] as Bytes, '?stage=true')).json()) as {
      workspace: string
    }
    expect(
      (await target.put(bundles[1] as Bytes, `?stage=true&into=${staged.workspace}`)).status,
    ).toBe(200)
    // The file keeps the base the target gave it, so the merge brings both edits.
    await target.merge(staged.workspace)
    expect((await languages(target)).find((l) => l.isDefault)?.name).toBe('Second name')
  }, 30_000)

  test('story 457: a file a staged change found otherwise is merged three ways against its before', async () => {
    const source = await site()
    type Language = { isoCode: string; name: string; isDefault: boolean } & Record<string, unknown>
    const languages = async (s: Awaited<ReturnType<typeof site>>) =>
      (
        (await (await s.send('GET', `${V1}/language?skip=0&take=10`)).json()) as {
          items: Language[]
        }
      ).items
    const { isoCode, ...language } = (await languages(source)).find((l) => l.isDefault) as Language
    const renameIn = async (change: string, name: string) => {
      const workspace = await source.opened(change)
      const saved = await source.send(
        'PUT',
        `${V1}/language/${isoCode}`,
        { ...language, name },
        { 'crombolo-workspace': workspace.key },
      )
      expect(saved.status, await saved.text()).toBeLessThan(300)
      await source.merge(workspace.key)
      const made = (await source.changes()).find((c) => c.name === change) as { id: string }
      return source.take(`changes/${made.id}/bundle`)
    }
    // The first makes the languages file, which both sites then hold; the second edits it.
    const first = await renameIn('First rename', 'First name')
    const second = await renameIn('Second rename', 'Second name')
    await source.close()

    const target = await site()
    expect((await target.put(first)).status).toBe(200)
    // The target adds a language since: its languages file is not as the second change found it.
    const added = await target.send('POST', `${V1}/language`, {
      isoCode: 'fr-FR',
      name: 'French',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    expect(added.status, await added.text()).toBeLessThan(300)
    const staged = await target.put(second, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    await target.merge(((await staged.json()) as { workspace: string }).workspace)
    const after = await languages(target)
    expect(after.find((l) => l.isDefault)?.name).toBe('Second name')
    expect(after.some((l) => l.isoCode === 'fr-FR')).toBe(true)
  }, 30_000)

  test('story 457: a staged workspace is taken whole: locked when it conflicts, rejected whole', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    await target.edit(HOME, { title: 'Ours' })
    const refused = await target.put(made.bundle)
    expect(refused.status).toBe(409)
    const { workspace } = (await refused.json()) as { workspace: string }
    const view = (await (await target.send('GET', `${WORKSPACES}/${workspace}`)).json()) as {
      staged: boolean
    }
    expect(view.staged).toBe(true)
    // Nothing is edited, updated from Main or settled in it.
    const document = await target.read(HOME, workspace)
    const edited = await target.send('PUT', `${V1}/document/${HOME}`, document, {
      'crombolo-workspace': workspace,
    })
    expect(edited.status).toBe(409)
    expect((await target.send('POST', `${WORKSPACES}/${workspace}/update`)).status).toBe(409)
    // Rejected, it is gone whole: nothing of it reached Main, and the change is not held.
    expect((await target.send('DELETE', `${WORKSPACES}/${workspace}`)).status).toBeLessThan(300)
    expect(await target.fieldValue(HOME, 'title')).toBe('Ours')
    expect(await target.held([made.key])).toEqual([])
    // Opening one to work in is a choice only a staged workspace has.
    const own = await target.opened('Mine')
    expect((await target.send('POST', `${WORKSPACES}/${own.key}/editable`)).status).toBe(409)
  }, 30_000)

  test('story 457: nothing is staged into a workspace opened to work in, and its edits stand', async () => {
    const first = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const second = await madeThere((s, w) => s.edit(HOME, { intro: 'Come in' }, w))
    const target = await site()
    const staged = (await (await target.put(first.bundle, '?stage=true')).json()) as {
      workspace: string
    }
    // Opened through the remote protocol, as a host would.
    const opened = await target.remote(`workspaces/${staged.workspace}/editable`, {
      method: 'POST',
    })
    expect(opened.status, await opened.clone().text()).toBe(200)
    await target.edit(HOME, { title: 'Spring sale, ours' }, staged.workspace)
    expect((await target.put(second.bundle, `?stage=true&into=${staged.workspace}`)).status).toBe(
      404,
    )
    expect(await target.fieldValue(HOME, 'title', staged.workspace)).toBe('Spring sale, ours')
    expect(await target.fieldValue(HOME, 'intro', staged.workspace)).toBe('Hello')
  }, 30_000)

  test('a change without the earlier change it depends on is refused, naming it', async () => {
    const source = await site()
    const first = await source.opened('Make it')
    const promo = await source.page('Promo', { title: 'New', intro: 'x' }, { workspace: first.key })
    await source.merge(first.key)
    const second = await source.opened('Change it')
    await source.edit(promo, { title: 'Newer' }, second.key)
    await source.merge(second.key)
    const all = await source.changes()
    const later = all.find((c) => c.name === 'Change it')
    const earlier = all.find((c) => c.name === 'Make it')
    const bundle = await source.take(`changes/${later?.id}/bundle`)
    await source.close()

    const target = await site()
    const refused = await target.put(bundle)
    expect(refused.status).toBe(409)
    expect(JSON.stringify(await refused.json())).toContain(earlier?.key as string)
  }, 30_000)

  test('an open workspace is exported, and its later merge at the source is the same change', async () => {
    const source = await site()
    const workspace = await source.opened('Spring sale')
    await source.edit(HOME, { title: 'Spring sale' }, workspace.key)
    const bundle = await source.take(`workspaces/${workspace.key}/change`)
    await source.merge(workspace.key)
    expect((await source.changes())[0]?.key).toBe(workspace.key)
    await source.close()

    const target = await site()
    expect((await target.put(bundle)).status).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
    expect(await target.held([workspace.key])).toEqual([workspace.key])
  }, 20_000)

  test('a workspace is taken only by someone it is shared with, or an administrator (story 660)', async () => {
    const source = await site()
    const workspace = await source.opened('Spring sale')
    await source.edit(HOME, { title: 'Spring sale' }, workspace.key)
    const groups = new UserGroupRepository(source.h.server.db)
    const editors = await groups.byAlias('editor')
    await groups.save({
      ...(editors as NonNullable<typeof editors>),
      permissions: [...(editors?.permissions ?? []), RemotePermissions.Pull],
    })
    const editor = await signInAsGroup(source.h, 'editor')
    const pull = (as: Harness) =>
      as.server.fetch(
        new Request(
          `${ORIGIN}${REMOTE_API_PATH}/environments/production/workspaces/${workspace.key}/change`,
          { headers: { cookie: as.cookie() } },
        ),
      )
    const outside = await pull(editor)
    expect(outside.status).toBe(404)
    expect(((await outside.json()) as { title: string }).title).toBe(
      'There is no such open workspace here',
    )
    expect((await pull(source.h)).status).toBe(200)
    const shared = await source.send('POST', `${WORKSPACES}/${workspace.key}/members`, {
      email: 'editor@example.com',
    })
    expect(shared.status, await shared.clone().text()).toBeLessThan(300)
    expect((await pull(editor)).status).toBe(200)
    await source.close()
  }, 20_000)

  test('a new page arrives; one made separately at the same address is a conflict', async () => {
    const made = await madeThere(async (s, w) => {
      await s.page('Offers', { title: 'Theirs', intro: '' }, { workspace: w })
    })
    const fresh = await site()
    expect((await fresh.put(made.bundle)).status).toBe(200)
    await fresh.close()

    const target = await site()
    await target.page('Offers', { title: 'Ours', intro: '' })
    const refused = await target.put(made.bundle)
    expect(refused.status).toBe(409)
    expect(JSON.stringify(await refused.json())).toContain('same address')
  }, 30_000)

  test('deleting a page the target edited since is a conflict, not a delete', async () => {
    const made = await madeThere(
      async (s, w) => {
        const deleted = await s.send('DELETE', `${V1}/document/${HOME}`, undefined, {
          'crombolo-workspace': w,
        })
        expect(deleted.status).toBe(200)
      },
      ['page-deleted'],
    )
    const target = await site()
    await target.edit(HOME, { intro: 'Kept here' })
    const refused = await target.put(made.bundle)
    expect(refused.status).toBe(409)
    expect(JSON.stringify(await refused.json())).toContain('not deleted')
    expect(await target.fieldValue(HOME, 'intro')).toBe('Kept here')
  }, 20_000)

  test('a lossy item is counted against the target, and applies once accepted there', async () => {
    const made = await madeThere(
      async (s, w) => {
        const deleted = await s.send('DELETE', `${V1}/document/${HOME}`, undefined, {
          'crombolo-workspace': w,
        })
        expect(deleted.status).toBe(200)
      },
      ['page-deleted'],
    )
    const target = await site()
    const refused = await target.put(made.bundle)
    expect(refused.status).toBe(409)
    expect(JSON.stringify(await refused.json())).toContain('page-deleted')
    expect((await target.read(HOME)).values).toBeDefined()
    const accepted = await target.put(made.bundle, '?accept=page-deleted')
    expect(accepted.status, await accepted.clone().text()).toBe(200)
    expect((await target.read(HOME)).isTrashed).toBe(true)
  }, 20_000)

  test('media the change added arrives with its file; what it never touched is unchanged', async () => {
    let src = ''
    const made = await madeThere(async (s, w) => {
      src = (await s.image('Banner', w)).src
    })
    const target = await site()
    const own = await target.image('Ours')
    expect((await target.put(made.bundle)).status).toBe(200)
    const served = await target.h.server.fetch(new Request(`http://localhost${src}`))
    expect(served.status).toBe(200)
    expect((await target.h.server.fetch(new Request(`http://localhost${own.src}`))).status).toBe(
      200,
    )
    expect((await target.h.call(`${V1}/media/${own.key}`)).status).toBe(200)
  }, 20_000)

  test('page edits since a point are taken and applied as one', async () => {
    const source = await site()
    await Bun.sleep(20)
    const point = new Date()
    await Bun.sleep(20)
    await source.edit(HOME, { title: 'Edited directly' })
    const bundle = await source.take(`changes/since?at=${encodeURIComponent(point.toISOString())}`)
    await source.close()
    const target = await site()
    expect((await target.put(bundle)).status).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Edited directly')
  }, 20_000)

  test('a change that was altered on the way is refused', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    const response = await target.put({ ...made.bundle, sha: 'f'.repeat(64) })
    expect(response.status).toBe(400)
    expect(await target.fieldValue(HOME, 'title')).toBe('Welcome')
  }, 20_000)

  test('an administrator lists every pending workspace, staged ones included, and clears the idle', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    const own = await target.opened('Mine')
    const staged = (await (await target.put(made.bundle, '?stage=true')).json()) as {
      workspace: string
    }
    const listed = (await (await target.send('GET', `${WORKSPACES}/pending`)).json()) as {
      items: Array<{ key: string; staged: unknown; lastActivity: string; ownerName: string }>
    }
    expect(listed.items.map((w) => w.key).sort()).toEqual([own.key, staged.workspace].sort())
    expect(listed.items.find((w) => w.key === staged.workspace)?.staged).toEqual([
      expect.objectContaining({ key: made.key }),
    ])
    const kept = await target.send('POST', `${WORKSPACES}/pending/discard`, { olderThanDays: 1 })
    expect(((await kept.json()) as { discarded: string[] }).discarded).toEqual([])
    const cleared = await target.send('POST', `${WORKSPACES}/pending/discard`, { olderThanDays: 0 })
    expect(((await cleared.json()) as { discarded: string[] }).discarded.sort()).toEqual(
      [own.key, staged.workspace].sort(),
    )
  }, 20_000)

  test('story 505: a type in TypeScript changed in a workspace travels with its change, as code', async () => {
    const files = {
      'components/content-types/post.type.ts': POST_TS,
      'components/content-types/post.tsx': 'export default () => <article />\n',
    }
    const source = await site({ files })
    const workspace = await source.opened('Rename')
    const id = (await new ContentTypeRepository(source.h.server.db).byAlias('post'))?.key as string
    const model = (await (await source.send('GET', `${V1}/document-type/${id}`)).json()) as object
    const saved = await source.send(
      'PUT',
      `${V1}/document-type/${id}`,
      { ...model, name: 'Article' },
      { 'crombolo-workspace': workspace.key },
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    await source.merge(workspace.key)
    const made = await newest(source)
    await source.close()
    const file = carried(made.bundle).files?.find(
      (f) => f.path === 'components/content-types/post.type.ts',
    )
    expect(file?.after).toBe(POST_TS.replace("name: 'Post'", "name: 'Article'"))

    const target = await site({ files })
    const refused = await target.put(made.bundle)
    expect(refused.status).toBe(403)
    expect(await refused.text()).toContain('components/content-types/post.type.ts')
    await giveAdminsInstallCode(target.h)
    const applied = await target.put(made.bundle)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(
      readFileSync(join(target.root, 'components/content-types/post.type.ts'), 'utf8'),
    ).toContain("// Kept by every save.\nexport const post = pageType({\n  name: 'Article',")
    expect((await new ContentTypeRepository(target.h.server.db).byAlias('post'))?.name).toBe(
      'Article',
    )
  }, 60_000)

  test('applying needs Apply changes; discovery says changes', async () => {
    const target = await site()
    const discovery = (await (
      await target.h.server.fetch(new Request(`${ORIGIN}/.well-known/crombolo-remote`))
    ).json()) as { environments: Array<{ capabilities: string[] }> }
    expect(JSON.stringify(discovery)).toContain('"changes"')
  })
})

// Story 416: a staged change read by the site's editors, when whoever staged it says so.
describe(`a staged change read by the site’s editors (${dialectUnderTest}, story 416)`, () => {
  const ask = (h: Harness, method: string, path: string, body?: unknown) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  test('shown to editors, an editor reads it, checks it and opens it, and changes nothing', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    const staged = await target.put(made.bundle, '?stage=true&visibility=editors')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    const editor = await signInAsGroup(target.h, 'writer')
    const at = `${WORKSPACES}/${workspace}`

    const listed = (await (await ask(editor, 'GET', WORKSPACES)).json()) as {
      items: Array<{ key: string; staged: boolean; member: boolean }>
    }
    expect(listed.items.find((w) => w.key === workspace)).toMatchObject({
      staged: true,
      member: false,
    })
    for (const read of ['', '/changes', '/diff', '/publish', '/conflicts', '/pages', '/errors'])
      expect((await ask(editor, 'GET', `${at}${read}`)).status, read).toBe(200)
    expect((await ask(editor, 'POST', `${at}/check`, {})).status).toBe(200)
    expect((await ask(editor, 'GET', `${at}/render?path=/`)).status).toBe(200)
    const opened = await ask(editor, 'POST', `${at}/open`, { path: '/' })
    expect(opened.status, await opened.clone().text()).toBe(200)

    expect((await ask(editor, 'POST', `${at}/publish`, {})).status).toBeGreaterThanOrEqual(400)
    expect((await ask(editor, 'DELETE', at)).status).toBe(404)
    expect((await ask(editor, 'PATCH', at, { name: 'Mine' })).status).toBeGreaterThanOrEqual(400)
    expect((await ask(editor, 'POST', `${at}/links`, { days: 1 })).status).toBeGreaterThanOrEqual(
      400,
    )
    expect(await target.fieldValue(HOME, 'title')).toBe('Welcome')
  }, 30_000)

  test('not shown to editors, or to someone without Content, it is no workspace at all', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    const hidden = (await (await target.put(made.bundle, '?stage=true')).json()) as {
      workspace: string
    }
    const editor = await signInAsGroup(target.h, 'writer')
    expect((await ask(editor, 'GET', `${WORKSPACES}/${hidden.workspace}`)).status).toBe(404)
    await target.h.server.db.q
      .updateTable('workspace')
      .set({ visibility: 'editors' })
      .where('key', '=', hidden.workspace)
      .execute()
    const outsider = await signInAsGroup(target.h, 'sensitiveData')
    // Refused before the workspace is looked at, or answered as none.
    expect([403, 404]).toContain(
      (await ask(outsider, 'GET', `${WORKSPACES}/${hidden.workspace}`)).status,
    )
  }, 30_000)

  test('a page the editor may not read in Main is left out, and refused by render and open', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await site()
    const { workspace } = (await (
      await target.put(made.bundle, '?stage=true&visibility=editors')
    ).json()) as { workspace: string }
    const writers = await target.h.server.db.q
      .selectFrom('user_group')
      .select('key')
      .where('alias', '=', 'writer')
      .executeTakeFirst()
    await target.h.server.db.q
      .deleteFrom('user_group_permission')
      .where('user_group_key', '=', String(writers?.key))
      .where('permission', '=', 'Umb.Document.Read')
      .execute()
    const editor = await signInAsGroup(target.h, 'writer')
    const at = `${WORKSPACES}/${workspace}`
    const changes = (await (await ask(editor, 'GET', `${at}/changes`)).json()) as {
      items: Array<{ key: string }>
    }
    expect(changes.items.map((c) => c.key)).not.toContain(HOME)
    expect((await ask(editor, 'GET', `${at}/render?path=/`)).status).toBe(404)
    expect((await ask(editor, 'POST', `${at}/open`, { path: '/' })).status).toBe(404)
  }, 30_000)
})

// Story 421: a change staged after another, into one workspace, builds on it.
describe(`changes staged one by one into one workspace (${dialectUnderTest}, story 421)`, () => {
  const OFFERS = '6b2f1f0e-3c1d-4a8e-9f00-000000000421'

  /** A source where each workspace merged is a change: made, then changed, then renamed, then deleted. */
  async function promotion() {
    const source = await site()
    const step = async (name: string, work: (w: string) => Promise<void>) => {
      const w = await source.opened(name)
      await work(w.key)
      await source.merge(w.key, ['page-deleted'])
      const made = (await source.changes())[0] as { id: string; key: string }
      return { key: made.key, bundle: await source.take(`changes/${made.id}/bundle`) }
    }
    const made = await step('Made', async (w) => {
      await source.page(
        'Offers',
        { title: 'Offers', intro: 'First' },
        { key: OFFERS, workspace: w },
      )
    })
    const changed = await step('Changed', (w) => source.edit(OFFERS, { intro: 'Second' }, w))
    const renamed = await step('Renamed', async (w) => {
      const document = await source.read(OFFERS, w)
      const saved = await source.send(
        'PUT',
        `${V1}/document/${OFFERS}`,
        { ...document, variants: [{ culture: null, segment: null, name: 'Deals' }] },
        { 'crombolo-workspace': w },
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
    })
    const deleted = await step('Deleted', async (w) => {
      expect(
        (
          await source.send('DELETE', `${V1}/document/${OFFERS}`, undefined, {
            'crombolo-workspace': w,
          })
        ).status,
      ).toBeLessThan(300)
    })
    await source.close()
    return { made, changed, renamed, deleted }
  }

  test('each staged into the workspace the one before left, merged as one, each then held', async () => {
    const { made, changed, renamed } = await promotion()
    const target = await site()
    const first = await target.put(made.bundle, '?stage=true')
    expect(first.status, await first.clone().text()).toBe(200)
    const { workspace } = (await first.json()) as { workspace: string }
    for (const next of [changed, renamed]) {
      const staged = await target.put(next.bundle, `?stage=true&into=${workspace}`)
      expect(staged.status, await staged.clone().text()).toBe(200)
      expect(((await staged.json()) as { conflicts: unknown[] }).conflicts).toEqual([])
    }
    expect(await target.fieldValue(OFFERS, 'intro', workspace)).toBe('Second')
    expect(
      ((await target.read(OFFERS, workspace)).variants as Array<{ name: string }>)[0]?.name,
    ).toBe('Deals')

    // Staged again, it is skipped and changes nothing.
    const again = (await (
      await target.put(changed.bundle, `?stage=true&into=${workspace}`)
    ).json()) as { skipped: string[]; conflicts: unknown[] }
    expect(again.skipped).toEqual([changed.key])
    expect(again.conflicts).toEqual([])

    await target.merge(workspace)
    expect(await target.fieldValue(OFFERS, 'intro')).toBe('Second')
    expect(await target.held([made.key, changed.key, renamed.key])).toEqual(
      expect.arrayContaining([made.key, changed.key, renamed.key]),
    )
  }, 60_000)

  test('a change whose dependency is neither held nor staged is told what it needs', async () => {
    const { renamed } = await promotion()
    const target = await site()
    // Nothing of the earlier two is here, staged or held: the page it renames is not either.
    const staged = await target.put(renamed.bundle, '?stage=true')
    expect(staged.status).toBe(409)
    expect(await staged.text()).toContain('which this site does not have')
  }, 60_000)

  test('a change deleting a page an earlier staged change made leaves it to the bin at the merge', async () => {
    const { made, changed, renamed, deleted } = await promotion()
    const target = await site()
    const { workspace } = (await (await target.put(made.bundle, '?stage=true')).json()) as {
      workspace: string
    }
    for (const next of [changed, renamed, deleted]) {
      const staged = await target.put(
        next.bundle,
        `?stage=true&into=${workspace}&accept=page-deleted`,
      )
      expect(staged.status, await staged.clone().text()).toBe(200)
    }
    // Story 606: kept until then, as a change staged later may bring it back.
    await target.merge(workspace, ['page-deleted'])
    expect((await target.read(OFFERS)).isTrashed).toBe(true)
  }, 60_000)

  test('story 931: a deletion names the item at the top alone, and undone there after the bin is emptied, all below it is back', async () => {
    const [below, deep] = [crypto.randomUUID(), crypto.randomUUID()]
    const deletes = async (s: Awaited<ReturnType<typeof site>>, w: string) => {
      const deleted = await s.send('DELETE', `${V1}/document/${OFFERS}`, undefined, {
        'crombolo-workspace': w,
      })
      expect(deleted.status).toBe(200)
    }
    const branch = async (s: Awaited<ReturnType<typeof site>>) => {
      await s.page('Offers', { title: 'Offers', intro: '' }, { key: OFFERS })
      await s.page('Below', { title: 'Below', intro: '' }, { key: below, parent: OFFERS })
      await s.page('Deep', { title: 'Deep', intro: '' }, { key: deep, parent: below })
      expect((await s.send('POST', `${V1}/member-group`, { name: 'Trade only' })).status).toBe(201)
      const closed = await s.send('POST', `${V1}/document/${OFFERS}/public-access`, {
        memberUserNames: [],
        memberGroupNames: ['Trade only'],
        loginDocument: { id: HOME },
        errorDocument: { id: HOME },
      })
      expect(closed.status, await closed.clone().text()).toBeLessThan(300)
    }
    const source = await site()
    await branch(source)
    const w = await source.opened('Deleted')
    await deletes(source, w.key)
    await source.merge(w.key, ['page-deleted'])
    const made = (await source.changes())[0] as { id: string; key: string }
    const bundle = await source.take(`changes/${made.id}/bundle`)
    await source.close()
    const sent = untar(bundle.bytes as Uint8Array<ArrayBuffer>).get('change.json')
    expect(JSON.parse(new TextDecoder().decode(sent)).pages).toMatchObject([
      { key: OFFERS, action: 'delete' },
    ])
    expect(new TextDecoder().decode(sent)).not.toContain(below)
    expect(new TextDecoder().decode(sent)).not.toContain('Trade only')

    const target = await site()
    await branch(target)
    const applied = await target.put(bundle, '?accept=page-deleted')
    expect(applied.status, await applied.clone().text()).toBe(200)
    const [change] = await target.changes()
    expect((await target.send('DELETE', `${V1}/recycle-bin/document`)).status).toBe(200)
    expect((await target.send('GET', `${V1}/document/${deep}`)).status).toBe(404)
    const undone = await target.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${change?.id}/revert`,
      {},
    )
    expect(undone.status, await undone.clone().text()).toBe(200)
    for (const key of [OFFERS, below, deep]) expect((await target.read(key)).isTrashed).toBe(false)
    const rule = await target.send('GET', `${V1}/document/${OFFERS}/public-access`)
    expect(await rule.json()).toMatchObject({ groups: [{ name: 'Trade only' }] })
  }, 60_000)

  test('story 934: a move to the bin taken to another site is undone there with all below it live', async () => {
    const below = crypto.randomUUID()
    const branch = async (s: Awaited<ReturnType<typeof site>>) => {
      await s.page('Offers', { title: 'Offers', intro: '' }, { key: OFFERS })
      await s.page('Below', { title: 'Below', intro: '' }, { key: below, parent: OFFERS })
      for (const key of [OFFERS, below])
        expect(
          (
            await s.send('PUT', `${V1}/document/${key}/publish`, {
              publishSchedules: [{ culture: null }],
            })
          ).status,
        ).toBe(200)
    }
    const source = await site()
    await branch(source)
    const w = await source.opened('Tidy')
    const binned = await source.send(
      'PUT',
      `${V1}/document/${OFFERS}/move-to-recycle-bin`,
      undefined,
      { 'crombolo-workspace': w.key },
    )
    expect(binned.status).toBe(200)
    await source.merge(w.key, ['page-deleted'])
    const made = (await source.changes())[0] as { id: string; key: string }
    const bundle = await source.take(`changes/${made.id}/bundle`)
    await source.close()
    const sent = untar(bundle.bytes as Uint8Array<ArrayBuffer>).get('change.json')
    expect(new TextDecoder().decode(sent)).not.toContain(below)

    const target = await site()
    await branch(target)
    const applied = await target.put(bundle, '?accept=page-deleted')
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect((await target.read(below)).isTrashed).toBe(true)
    const [change] = await target.changes()
    const undone = await target.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${change?.id}/revert`,
      {},
    )
    expect(undone.status, await undone.clone().text()).toBe(200)
    for (const key of [OFFERS, below])
      expect(await target.read(key)).toMatchObject({
        isTrashed: false,
        variants: [{ state: 'Published' }],
      })
  }, 60_000)
})

describe('story 434: workspaces that make the same page, and a type staged elsewhere', () => {
  /** A type made and merged, then a page of it made, published and merged in another. */
  async function typeThenPage() {
    const source = await site()
    const shared = (await (await source.send('GET', `${V1}/document/${HOME}`)).json()) as {
      documentType: { id: string }
    }
    const own = (await (
      await source.send('GET', `${V1}/document-type/${shared.documentType.id}`)
    ).json()) as Record<string, unknown>
    const types = await source.opened('Proof type')
    const typeKey = crypto.randomUUID()
    const madeType = await source.send(
      'POST',
      `${V1}/document-type`,
      {
        ...own,
        id: typeKey,
        alias: 'proofPage',
        name: 'Proof page',
        properties: [],
        containers: [],
      },
      { 'crombolo-workspace': types.key },
    )
    expect(madeType.status, await madeType.clone().text()).toBe(201)
    await source.merge(types.key)
    const pages = await source.opened('Proof page')
    const proof = await source.send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: typeKey },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Proof page X' }],
      },
      { 'crombolo-workspace': pages.key },
    )
    expect(proof.status, await proof.clone().text()).toBe(201)
    const pageKey = proof.headers.get('umb-generated-resource') as string
    await source.merge(pages.key)
    const listed = (await source.changes()).slice().reverse()
    const typeChange = listed.find((c) => c.name === 'Proof type')
    const pageChange = listed.find((c) => c.name === 'Proof page')
    const bundles = {
      type: await source.take(`changes/${typeChange?.id}/bundle`),
      page: await source.take(`changes/${pageChange?.id}/bundle`),
    }
    await source.close()
    return { bundles, typeKey, pageKey }
  }
  /** Story 729: a staged workspace renamed, so the same change can open another. */
  const renameFirst = async (target: Awaited<ReturnType<typeof site>>, key: string) => {
    const answer = await target.send('PATCH', `${WORKSPACES}/${key}`, { name: 'First' })
    expect(answer.status, await answer.clone().text()).toBe(200)
  }
  const stage = async (target: Awaited<ReturnType<typeof site>>, bundle: Bytes, into?: string) => {
    const answer = await target.put(bundle, into ? `?stage=true&into=${into}` : '?stage=true')
    return {
      status: answer.status,
      ...((await answer.json()) as {
        workspace: string
        conflicts: Array<{ item: string; says: string }>
      }),
    }
  }

  test('a page whose type is in neither Main nor the workspace is a conflict, never another workspace’s type', async () => {
    const { bundles, typeKey } = await typeThenPage()
    const target = await site()
    // The type's change carries its file under components/, which needs Install code (story 509).
    await giveAdminsInstallCode(target.h)
    const typeHeld = await stage(target, bundles.type)
    expect(typeHeld.status).toBe(200)
    const alone = await stage(target, bundles.page)
    expect(alone.status).toBe(409)
    expect(alone.conflicts[0]?.says).toContain(
      'needs the document type "proofPage", which this site does not have',
    )
    // Nothing of it uses the type the other workspace staged, so that one discards.
    const gone = await target.send('DELETE', `${WORKSPACES}/${typeHeld.workspace}`)
    expect(gone.status, await gone.clone().text()).toBe(204)
    const left = await target.h.server.db.q
      .selectFrom('node')
      .select('unique_id')
      .where('unique_id', '=', typeKey)
      .execute()
    expect(left).toEqual([])
  }, 30_000)

  test('staged after the change that makes its type, into one workspace, it builds on it, and both discard', async () => {
    const { bundles, pageKey } = await typeThenPage()
    const target = await site()
    await giveAdminsInstallCode(target.h)
    const first = await stage(target, bundles.type)
    const second = await stage(target, bundles.page, first.workspace)
    expect(second.status, JSON.stringify(second)).toBe(200)
    const gone = await target.send('DELETE', `${WORKSPACES}/${first.workspace}`)
    expect(gone.status, await gone.clone().text()).toBe(204)
    const left = await target.h.server.db.q
      .selectFrom('node')
      .select('unique_id')
      .where('unique_id', '=', pageKey)
      .execute()
    expect(left).toEqual([])
  }, 30_000)

  test('story 436: the same change staged into two workspaces stages in both, and both merge', async () => {
    const { bundles, pageKey } = await typeThenPage()
    const target = await site()
    await giveAdminsInstallCode(target.h)
    const first = await stage(target, bundles.type)
    expect((await stage(target, bundles.page, first.workspace)).status).toBe(200)
    // Story 729: an open workspace's name is refused, so the first is renamed.
    await renameFirst(target, first.workspace)
    const second = await stage(target, bundles.type)
    // The type change made its type in the second workspace too; the page is its own copy.
    const again = await stage(target, bundles.page, second.workspace)
    expect(again.status, JSON.stringify(again)).toBe(200)
    await target.merge(first.workspace)
    // The second holds the same change: it merges as a change to Main's, with nothing to ask.
    await target.merge(second.workspace)
    const left = await target.h.server.db.q
      .selectFrom('node')
      .select(['workspace_id'])
      .where('unique_id', '=', pageKey)
      .execute()
    expect(left).toEqual([{ workspace_id: null }])
  }, 30_000)

  test('story 436: a second workspace’s different copy of a page merges field by field', async () => {
    const { bundles, pageKey } = await typeThenPage()
    const target = await site()
    await giveAdminsInstallCode(target.h)
    const first = await stage(target, bundles.type)
    await stage(target, bundles.page, first.workspace)
    await renameFirst(target, first.workspace)
    const second = await stage(target, bundles.type)
    const again = await stage(target, bundles.page, second.workspace)
    // Opened to edit, its copy renamed: the name is what the two disagree on.
    await target.h.server.db.q
      .updateTable('workspace')
      .set({ staged_changes: null })
      .where('key', '=', again.workspace)
      .execute()
    const read = await target.read(pageKey, again.workspace)
    const renamed = await target.send(
      'PUT',
      `${V1}/document/${pageKey}`,
      { ...read, variants: [{ culture: null, segment: null, name: 'Proof page Y' }] },
      { 'crombolo-workspace': again.workspace },
    )
    expect(renamed.status, await renamed.clone().text()).toBe(200)
    await target.merge(first.workspace)
    const refused = await target.send('POST', `${WORKSPACES}/${again.workspace}/publish`, {})
    expect(refused.status).toBe(409)
    expect(JSON.stringify(await refused.json())).toContain('Proof page Y')
  }, 30_000)
})

/** The runs' databases a second site was given one beside, each dropped once the file is done. */
const besides: string[] = []
afterAll(async () => {
  for (const base of besides) {
    const url = new URL(base)
    const admin = new Bun.SQL({ url: base, max: 1 })
    await admin
      .unsafe(`DROP DATABASE IF EXISTS "${url.pathname.slice(1)}_beside" WITH (FORCE)`)
      .catch(() => {})
      .finally(() => admin.close().catch(() => {}))
  }
  // Postgres is slow to drop a database under a full run's load.
}, 120_000)

/**
 * Story 458: a second site running beside the first. On Postgres each test's site resets the
 * run's one database, so the second is given a database of its own on the same server.
 */
async function siteBeside(options: Parameters<typeof site>[0] = {}) {
  return dialectUnderTest === 'postgres' ? postgresBeside(options) : site(options)
}

/** The second site on a database of its own beside the run's, on the same Postgres server. */
async function postgresBeside(options: Parameters<typeof site>[0]) {
  const url = new URL(Bun.env.CROMBOLO_POSTGRES_URL ?? Bun.env.DATABASE_URL ?? '')
  const beside = `${url.pathname.slice(1)}_beside`
  const admin = new Bun.SQL({ url: url.toString(), max: 1 })
  try {
    const found = await admin.unsafe(`SELECT 1 FROM pg_database WHERE datname = '${beside}'`)
    if (found.length === 0) await admin.unsafe(`CREATE DATABASE "${beside}"`)
  } finally {
    await admin.close()
  }
  if (!besides.includes(url.toString())) besides.push(url.toString())
  const was = Bun.env.CROMBOLO_POSTGRES_URL
  Bun.env.CROMBOLO_POSTGRES_URL = Object.assign(new URL(url), { pathname: `/${beside}` }).toString()
  try {
    return await site(options)
  } finally {
    if (was === undefined) delete Bun.env.CROMBOLO_POSTGRES_URL
    else Bun.env.CROMBOLO_POSTGRES_URL = was
  }
}

type Site = Awaited<ReturnType<typeof site>>

/** What a change bundle's bytes carry, read back. */
function carried(bundle: Bytes) {
  const json = untar(bundle.bytes as Uint8Array<ArrayBuffer>).get('change.json')
  return JSON.parse(new TextDecoder().decode(json)) as {
    key: string
    kind: string
    includes?: string[]
    files?: Array<{ path: string; after: string | null }>
    pages?: Array<{ key: string; action: string }>
    leftOut?: string[]
  }
}

/** A response's bundle, as bytes to send on. */
async function bytesOf(response: Response): Promise<Bytes> {
  expect(response.status, await response.clone().text()).toBe(200)
  return {
    bytes: new Uint8Array(await response.arrayBuffer()),
    sha: response.headers.get('crombolo-sha256') as string,
  }
}

/** The site's newest change, as bytes, with its key. */
async function newest(s: Site) {
  const made = (await s.changes())[0] as { id: string; key: string; name: string | null }
  return { ...made, bundle: await s.take(`changes/${made.id}/bundle`) }
}

/** Changes staged into one workspace, the first opening it, then merged: the merge's answer. */
async function promote(s: Site, bundles: Bytes[]) {
  const first = await s.put(bundles[0] as Bytes, '?stage=true')
  const { workspace } = (await first.json()) as { workspace: string }
  for (const bundle of bundles.slice(1)) {
    const staged = await s.put(bundle, `?stage=true&into=${workspace}`)
    expect([200, 409], await staged.clone().text()).toContain(staged.status)
  }
  const merged = await s.send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] })
  return { workspace, merged }
}

/** A send-back staged where the change was made: its workspace, opened to work in. */
async function stagedBack(s: Site, bundle: Bytes) {
  const staged = await s.put(bundle, '?stage=true')
  expect([200, 409], await staged.clone().text()).toContain(staged.status)
  const { workspace } = (await staged.json()) as { workspace: string }
  return workspace
}

/** Answers a page's conflicts in a workspace. */
async function answer(s: Site, workspace: string, answers: Record<string, 'mine' | 'theirs'>) {
  const answered = await s.send('POST', `${WORKSPACES}/${workspace}/conflicts`, {
    page: HOME,
    answers,
  })
  expect(answered.status, await answered.clone().text()).toBe(200)
}

const STYLES = 'a { color: black; }\nb { color: black; }\nc { color: black; }\n'

/**
 * Both sites, with Home's title (and, with `styles`, the stylesheet's first line) changed on
 * each: A on the source, H on the target, and A staged on the target in conflict with H.
 */
async function conflicting(options: { styles?: boolean } = {}) {
  const css = options.styles ? { styles: STYLES } : {}
  const source = await site(css)
  const target = await siteBeside(css)
  const work = await source.opened('Spring sale')
  await source.edit(HOME, { title: 'Spring sale' }, work.key)
  if (options.styles)
    await source.styles(STYLES.replace('a { color: black; }', 'a { color: blue; }'), work.key)
  await source.merge(work.key)
  const a = await newest(source)
  if (options.styles)
    await target.styles(
      STYLES.replace('a { color: black; }', 'a { color: red; }').replace(
        'c { color: black; }',
        'c { color: green; }',
      ),
    )
  await target.edit(HOME, { title: 'Ours', intro: 'Ours too' })
  const h = (await target.changes())[0] as { id: string; key: string }
  const staged = await target.put(a.bundle, '?stage=true')
  expect(staged.status).toBe(409)
  const { workspace } = (await staged.json()) as { workspace: string }
  return { source, target, a, h, workspace }
}

describe(`a staged change that conflicts goes back to where it was made (${dialectUnderTest}, story 458)`, () => {
  test('a page and a file changed on both sites go round the trip and apply, keeping both sites’ edits', async () => {
    const { source, target, a, h, workspace } = await conflicting({ styles: true })
    // The merge report names the change here behind each conflict.
    const report = (await (
      await target.send('GET', `${WORKSPACES}/${workspace}/publish`)
    ).json()) as {
      conflicts: Array<{ key: string; lastChange: { key: string } | null }>
      files: { conflicts: Array<{ path: string; lastChange: { key: string } | null }> }
    }
    expect(report.conflicts.map((c) => [c.key, c.lastChange?.key])).toEqual([[HOME, h.key]])
    expect(report.files.conflicts.map((c) => [c.path, c.lastChange?.key])).toEqual([
      ['stylesheets/site.css', h.key],
    ])

    // Rejected and sent back: one change naming H, and the staged workspace gone.
    const back = await bytesOf(await target.send('POST', `${WORKSPACES}/${workspace}/send-back`))
    const k = carried(back)
    expect(k.kind).toBe('send-back')
    expect(k.includes).toEqual([h.key])
    expect((await target.send('GET', `${WORKSPACES}/${workspace}`)).status).toBe(404)

    // At the source: a workspace of its own, to work in; one open there is left alone.
    const drafts = await source.opened('Drafts')
    await source.edit(HOME, { intro: 'Draft' }, drafts.key)
    expect((await source.put(back, `?stage=true&into=${drafts.key}`)).status).toBeGreaterThan(399)
    const there = await stagedBack(source, back)
    expect(there).not.toBe(drafts.key)
    const view = (await (await source.send('GET', `${WORKSPACES}/${there}`)).json()) as {
      staged: boolean
    }
    expect(view.staged).toBe(false)
    // Settled there: both titles, and the stylesheet's first line both ways, its last as H left it.
    await source.edit(HOME, { title: 'Spring sale, ours' }, there)
    await answer(source, there, { 'title||': 'mine' })
    const settled = STYLES.replace('a { color: black; }', 'a { color: purple; }').replace(
      'c { color: black; }',
      'c { color: green; }',
    )
    const resolved = await source.send('POST', `${WORKSPACES}/${there}/files/resolve`, {
      path: 'stylesheets/site.css',
      text: settled,
    })
    expect(resolved.status, await resolved.clone().text()).toBe(200)
    await source.merge(there)
    expect(await source.fieldValue(HOME, 'intro', drafts.key)).toBe('Draft')
    expect(await source.held([k.key, h.key])).toEqual(expect.arrayContaining([k.key, h.key]))
    const s = await newest(source)
    expect(s.key).toBe(there)
    expect(carried(s.bundle).includes).toEqual([h.key, k.key].sort())

    // Back at the target, A and what settled it apply together, keeping both sites' edits.
    const { merged } = await promote(target, [a.bundle, s.bundle])
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale, ours')
    expect(await target.fieldValue(HOME, 'intro')).toBe('Ours too')
    expect(await target.stylesheet()).toBe(settled)
    expect(await target.held([a.key, s.key, k.key])).toEqual(
      expect.arrayContaining([a.key, s.key, k.key]),
    )
  }, 90_000)

  test('a target edit after the one sent back still conflicts', async () => {
    const { source, target, a, workspace } = await conflicting()
    const back = await bytesOf(await target.send('POST', `${WORKSPACES}/${workspace}/send-back`))
    await target.edit(HOME, { title: 'Ours, later' })
    const there = await stagedBack(source, back)
    await answer(source, there, { 'title||': 'mine' })
    await source.merge(there)
    const s = await newest(source)
    const { merged } = await promote(target, [a.bundle, s.bundle])
    expect(merged.status).toBe(409)
    expect(await merged.text()).toContain('title')
    expect(await target.fieldValue(HOME, 'title')).toBe('Ours, later')
  }, 60_000)

  test('a change bundle names what it includes; one the site holds already is left', async () => {
    const { source, target, a, h, workspace } = await conflicting()
    const back = await bytesOf(await target.send('POST', `${WORKSPACES}/${workspace}/send-back`))
    const there = await stagedBack(source, back)
    await answer(source, there, { 'title||': 'theirs' })
    await source.merge(there)
    // Settled as the source had it, S leaves Home alone, and A's title is taken whole.
    const s = await newest(source)
    expect(carried(s.bundle).includes).toEqual([h.key, carried(back).key].sort())
    const { merged } = await promote(target, [a.bundle, s.bundle])
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
    expect(await target.fieldValue(HOME, 'intro')).toBe('Ours too')
    // H was made here: it is held as itself, never recorded again as applied from elsewhere.
    const rows = await target.h.server.db.q
      .selectFrom('applied_change')
      .select('change_key')
      .where('change_key', '=', h.key)
      .execute()
    expect(rows).toEqual([])
  }, 60_000)
})

describe(`no merge loops (${dialectUnderTest}, story 458)`, () => {
  test('rounds end: an edit during the round trip goes back alone, and the promotion after it applies', async () => {
    const { source, target, a, h, workspace } = await conflicting()
    const first = await bytesOf(await target.send('POST', `${WORKSPACES}/${workspace}/send-back`))
    await target.edit(HOME, { title: 'Ours again' })
    const h2 = (await target.changes())[0] as { key: string }
    let there = await stagedBack(source, first)
    await answer(source, there, { 'title||': 'mine' })
    await source.merge(there)
    const s1 = await newest(source)

    const round = await promote(target, [a.bundle, s1.bundle])
    expect(round.merged.status).toBe(409)
    // The second, through the remote protocol, carries the edit made since and nothing more.
    const second = await bytesOf(
      await target.remote(`workspaces/${round.workspace}/send-back`, { method: 'POST' }),
    )
    expect(carried(second).includes).toEqual([h2.key])
    expect(carried(second).includes).not.toContain(h.key)
    there = await stagedBack(source, second)
    await source.merge(there)
    const s2 = await newest(source)

    const last = await promote(target, [a.bundle, s1.bundle, s2.bundle])
    expect(last.merged.status, await last.merged.clone().text()).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Ours again')
  }, 90_000)

  test('nothing to send: the same change again conflicts, and send-back is refused naming what settled it', async () => {
    const { source, target, a, workspace } = await conflicting()
    const back = await bytesOf(await target.send('POST', `${WORKSPACES}/${workspace}/send-back`))
    const k = carried(back)
    const there = await stagedBack(source, back)
    await answer(source, there, { 'title||': 'mine' })
    await source.merge(there)
    const s = await newest(source)

    // A again, without what settled it: the same conflict, and nothing the source lacks.
    const again = await target.put(a.bundle, '?stage=true')
    expect(again.status).toBe(409)
    const { workspace: waiting } = (await again.json()) as { workspace: string }
    const refused = await target.send('POST', `${WORKSPACES}/${waiting}/send-back`)
    expect(refused.status).toBe(409)
    const says = ((await refused.json()) as { message: string }).message
    expect(says).toContain(k.key)
    expect(says).toContain('opened to work in')
    expect((await target.send('GET', `${WORKSPACES}/${waiting}`)).status).toBe(200)

    // What settled it, staged with it, ends it.
    expect((await target.put(s.bundle, `?stage=true&into=${waiting}`)).status).toBe(200)
    await target.merge(waiting)
    expect(await target.fieldValue(HOME, 'title')).toBe('Ours')
  }, 60_000)

  test('a conflict whose cause came from the source is not sent back; opened to work in, it is settled', async () => {
    const source = await site()
    const target = await siteBeside()
    const draft = await source.opened('Draft')
    await source.edit(HOME, { title: 'Draft title' }, draft.key)
    const open = await source.take(`workspaces/${draft.key}/change`)
    const work = await source.opened('Spring sale')
    await source.edit(HOME, { title: 'Spring sale' }, work.key)
    await source.merge(work.key)
    const a = await newest(source)

    expect((await target.put(a.bundle)).status).toBe(200)
    const staged = await target.put(open, '?stage=true')
    expect(staged.status).toBe(409)
    const { workspace } = (await staged.json()) as { workspace: string }
    const refused = await target.send('POST', `${WORKSPACES}/${workspace}/send-back`)
    expect(refused.status).toBe(409)
    const says = ((await refused.json()) as { message: string }).message
    expect(says).toContain(a.key)
    expect(says).toContain('came from there')

    expect((await target.send('POST', `${WORKSPACES}/${workspace}/editable`)).status).toBe(200)
    // Opened to work in, it is settled here and no longer sent back.
    expect((await target.send('POST', `${WORKSPACES}/${workspace}/send-back`)).status).toBe(409)
    await answer(target, workspace, { 'title||': 'mine' })
    await target.merge(workspace)
    expect(await target.fieldValue(HOME, 'title')).toBe('Draft title')

    // Merged where it was made, it is held here already, so its promotion changes nothing.
    await answer(source, draft.key, { 'title||': 'mine' })
    await source.merge(draft.key)
    const d = await newest(source)
    expect(d.key).toBe(draft.key)
    const promoted = await target.put(d.bundle)
    expect(promoted.status).toBe(200)
    expect(((await promoted.json()) as { skipped: string[] }).skipped).toEqual([draft.key])
  }, 60_000)

  test('sent back twice: the second staging at the source is skipped as held', async () => {
    const { source, target, a, workspace } = await conflicting()
    const back = await bytesOf(await target.send('POST', `${WORKSPACES}/${workspace}/send-back`))
    const there = await stagedBack(source, back)
    await answer(source, there, { 'title||': 'mine' })
    await source.merge(there)
    const s = await newest(source)
    const twice = await source.put(back, '?stage=true')
    expect(twice.status).toBe(200)
    expect(await twice.json()).toMatchObject({ workspace: null, skipped: [carried(back).key] })

    const { merged } = await promote(target, [a.bundle, s.bundle])
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Ours')
  }, 60_000)

  test('the source moving meanwhile is a conflict settled in the send-back’s workspace, never a refusal', async () => {
    const { source, target, a, workspace } = await conflicting()
    const back = await bytesOf(await target.send('POST', `${WORKSPACES}/${workspace}/send-back`))
    const there = await stagedBack(source, back)
    await source.edit(HOME, { title: 'Spring sale!' })
    const x = await newest(source)
    const refused = await source.send('POST', `${WORKSPACES}/${there}/publish`, { accept: [] })
    expect(refused.status).toBe(409)
    await answer(source, there, { 'title||': 'mine' })
    await source.merge(there)
    const s = await newest(source)

    const { merged } = await promote(target, [a.bundle, x.bundle, s.bundle])
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Ours')
  }, 60_000)
})

const OFFERS = '6b2f1f0e-3c1d-4a8e-9f00-000000000459'
const EXTRA = 'p { margin: 0; }\n'
const EXTRA_V2 = 'p { margin: 0; }\nq { margin: 1px; }\n'

/** What an install makes on a site: a page under its key and a stylesheet; in a workspace when named. */
async function install(s: Site, workspace?: string) {
  const headers = workspace ? { 'crombolo-workspace': workspace } : {}
  await s.page(
    'Offers',
    { title: 'Offers', intro: 'Shipped' },
    { key: OFFERS, parent: HOME, ...(workspace ? { workspace } : {}) },
  )
  const made = await s.send(
    'POST',
    `${V1}/stylesheet`,
    { name: 'extra.css', parent: null, content: EXTRA },
    headers,
  )
  expect(made.status, await made.clone().text()).toBe(201)
}

const extra = async (s: Site) => {
  const found = await s.send('GET', `${V1}/stylesheet/${encodeURIComponent('/extra.css')}`)
  return found.status === 200 ? ((await found.json()) as { content: string }).content : null
}

/** A change made on a source site: `before` in Main, then `work` in a workspace, merged. */
async function changeFrom(
  before: (s: Site) => Promise<void>,
  work: (s: Site, workspace: string) => Promise<void>,
  accept: string[] = [],
) {
  const source = await site({ styles: STYLES })
  await before(source)
  const workspace = await source.opened('Extension')
  await work(source, workspace.key)
  await source.merge(workspace.key, accept)
  const made = await newest(source)
  await source.close()
  return made
}

/** A change staged on a site: its status, its conflicts' texts and its workspace. */
async function staging(s: Site, bundle: Bytes) {
  const staged = await s.put(bundle, '?stage=true')
  const body = (await staged.json()) as {
    workspace: string
    conflicts?: Array<{ says: string }>
  }
  return {
    status: staged.status,
    says: (body.conflicts ?? []).map((c) => c.says),
    workspace: body.workspace,
  }
}

describe(`an item already here as a change leaves it is held (${dialectUnderTest}, story 459)`, () => {
  test('a page and a file the change makes, held here as it leaves them, stage with no conflict and merge', async () => {
    const made = await changeFrom(
      async () => {},
      (s, w) => install(s, w),
    )
    const target = await site({ styles: STYLES })
    await install(target)
    const staged = await staging(target, made.bundle)
    expect([staged.status, staged.says]).toEqual([200, []])
    await target.merge(staged.workspace)
    expect(await target.fieldValue(OFFERS, 'intro')).toBe('Shipped')
    expect(await extra(target)).toBe(EXTRA)
    expect(await target.held([made.key])).toEqual([made.key])
  }, 60_000)

  test('a change carrying an edit besides what is held applies the edit', async () => {
    const made = await changeFrom(install, async (s, w) => {
      await s.edit(OFFERS, { title: 'Offers v2', intro: 'Edited there' }, w)
      const saved = await s.send(
        'PUT',
        `${V1}/stylesheet/${encodeURIComponent('/extra.css')}`,
        { content: EXTRA_V2 },
        { 'crombolo-workspace': w },
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
    })
    const target = await site({ styles: STYLES })
    await install(target)
    await target.edit(OFFERS, { title: 'Offers v2' })
    const saved = await target.send('PUT', `${V1}/stylesheet/${encodeURIComponent('/extra.css')}`, {
      content: EXTRA_V2,
    })
    expect(saved.status).toBe(200)
    const staged = await staging(target, made.bundle)
    expect([staged.status, staged.says]).toEqual([200, []])
    await target.merge(staged.workspace)
    expect(await target.fieldValue(OFFERS, 'title')).toBe('Offers v2')
    expect(await target.fieldValue(OFFERS, 'intro')).toBe('Edited there')
    expect(await extra(target)).toBe(EXTRA_V2)
  }, 60_000)

  test('an edit to a field this site changed too still conflicts, and only there', async () => {
    const made = await changeFrom(install, (s, w) =>
      s.edit(OFFERS, { title: 'Offers v2', intro: 'Edited there' }, w),
    )
    const target = await site({ styles: STYLES })
    await install(target)
    await target.edit(OFFERS, { title: 'Offers v2', intro: 'Edited here' })
    const staged = await staging(target, made.bundle)
    expect(staged.status).toBe(409)
    expect(staged.says.some((s) => s.includes('intro was changed here since'))).toBe(true)
    expect(staged.says.some((s) => s.includes('title'))).toBe(false)
  }, 60_000)

  test('a delete of a page and a file already gone here is held', async () => {
    const made = await changeFrom(
      install,
      async (s, w) => {
        const binned = await s.send(
          'PUT',
          `${V1}/document/${OFFERS}/move-to-recycle-bin`,
          {},
          { 'crombolo-workspace': w },
        )
        expect(binned.status, await binned.clone().text()).toBe(200)
        const deleted = await s.send(
          'DELETE',
          `${V1}/stylesheet/${encodeURIComponent('/extra.css')}`,
          undefined,
          { 'crombolo-workspace': w },
        )
        expect(deleted.status, await deleted.clone().text()).toBe(200)
      },
      ['page-deleted', 'file-removed'],
    )
    const target = await site({ styles: STYLES })
    await install(target)
    expect(
      (await target.send('PUT', `${V1}/document/${OFFERS}/move-to-recycle-bin`, {})).status,
    ).toBe(200)
    expect(
      (await target.send('DELETE', `${V1}/stylesheet/${encodeURIComponent('/extra.css')}`)).status,
    ).toBe(200)
    const staged = await staging(target, made.bundle)
    expect([staged.status, staged.says]).toEqual([200, []])
    await target.merge(staged.workspace)
    expect(await extra(target)).toBe(null)
    expect(await target.held([made.key])).toEqual([made.key])
  }, 60_000)
})

const LOGIN = '6b2f1f0e-3c1d-4a8e-9f00-000000000460'
const DENIED = '6b2f1f0e-3c1d-4a8e-9f00-000000000461'

/** Story 460: who may see Home, set with a sign-in and an error page, in a workspace if named. */
async function protect(s: Site, groups: string[], workspace?: string, method = 'POST') {
  const set = await s.send(
    method,
    `${V1}/document/${HOME}/public-access`,
    {
      memberUserNames: [],
      memberGroupNames: groups,
      loginDocument: { id: LOGIN },
      errorDocument: { id: DENIED },
    },
    workspace ? { 'crombolo-workspace': workspace } : {},
  )
  return set.status
}

/** Story 460: the groups who may see Home, or null for none. */
async function homeGroups(s: Site) {
  const read = await s.send('GET', `${V1}/document/${HOME}/public-access`)
  if (read.status === 404) return null
  return ((await read.json()) as { groups: Array<{ name: string }> }).groups.map((g) => g.name)
}

/** Story 460: the sign-in and error pages, and the member groups, made straight on a site. */
async function membersArea(s: Site, groups = ['Gold', 'Subscribers']) {
  await s.page('Login', {}, { key: LOGIN })
  await s.page('Denied', {}, { key: DENIED })
  for (const name of groups)
    expect((await s.send('POST', `${V1}/member-group`, { name })).status).toBe(201)
}

/** What a change bundle carries of a page's rule, before and after. */
function accessCarried(bundle: Bytes, key: string) {
  const json = untar(bundle.bytes as Uint8Array<ArrayBuffer>).get('change.json')
  const change = JSON.parse(new TextDecoder().decode(json)) as {
    pages: Array<{
      key: string
      before: { access?: unknown } | null
      after: { access?: unknown } | null
    }>
  }
  const page = change.pages.find((p) => p.key === key)
  return { before: page?.before?.access, after: page?.after?.access }
}

describe(`who may see a page moves with its changes (${dialectUnderTest}, story 460)`, () => {
  test('set straight in Main, it is recorded as a change to the page', async () => {
    const source = await site()
    await membersArea(source)
    expect(await protect(source, ['Gold'])).toBe(201)
    const made = await newest(source)
    expect(accessCarried(made.bundle, HOME)).toEqual({
      before: null,
      after: {
        loginNode: LOGIN,
        errorNode: DENIED,
        memberGroups: ['Gold'],
        memberUserNames: [],
      },
    })
  }, 30_000)

  test('a change carries the rule and pages it names; staged on a locked site it applies, and a visitor signed out gets the sign-in page', async () => {
    const source = await site()
    for (const name of ['Gold'])
      expect((await source.send('POST', `${V1}/member-group`, { name })).status).toBe(201)
    const work = await source.opened('Members only')
    await source.page('Login', {}, { key: LOGIN, workspace: work.key })
    await source.page('Denied', {}, { key: DENIED, workspace: work.key })
    expect(await protect(source, ['Gold'], work.key)).toBe(201)
    await source.merge(work.key)
    const a = await newest(source)
    expect(accessCarried(a.bundle, HOME).after).toMatchObject({ memberGroups: ['Gold'] })

    const target = await siteBeside()
    expect((await target.send('POST', `${V1}/member-group`, { name: 'Gold' })).status).toBe(201)
    target.h.server.config.contentEditing = 'locked'
    // Who may see a page is a page write, refused here as one.
    expect(await protect(target, ['Gold'])).toBe(409)
    const staged = await target.put(a.bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace, notes } = (await staged.json()) as { workspace: string; notes?: unknown[] }
    expect(notes).toBeUndefined()
    await target.merge(workspace)
    expect(await homeGroups(target)).toEqual(['Gold'])
    const page = await target.h.server.fetch(new Request(`${ORIGIN}/`))
    // The sign-in page answers in Home's place, drawn by its type's template (story 498).
    const body = await page.text()
    expect(body).toBe('<main></main>')
    expect(((await target.read(LOGIN)) as { template?: { id: string } | null }).template?.id).toBe(
      typeTemplateKey(target.typeKey),
    )
  }, 60_000)

  test('a rule naming a sign-in page the target lacks is refused, naming it', async () => {
    const source = await site()
    await membersArea(source)
    const work = await source.opened('Members only')
    expect(await protect(source, ['Gold'], work.key)).toBe(201)
    await source.merge(work.key)
    const a = await newest(source)
    const target = await siteBeside()
    const checked = await target.put(a.bundle, '?check=true')
    expect(checked.status).toBe(409)
    const said = (await checked.json()) as { refused: boolean; conflicts: Array<{ says: string }> }
    expect(said.refused).toBe(true)
    expect(said.conflicts.map((c) => c.says).join(' ')).toContain(LOGIN)
    expect((await target.put(a.bundle, '?stage=true')).status).toBe(409)
    expect(await homeGroups(target)).toBeNull()
  }, 60_000)

  test('a group the target lacks is staged all the same, and said in the preview', async () => {
    const source = await site()
    await membersArea(source, ['Platinum'])
    const work = await source.opened('Platinum')
    expect(await protect(source, ['Platinum'], work.key)).toBe(201)
    await source.merge(work.key)
    const a = await newest(source)
    const target = await siteBeside()
    await membersArea(target, [])
    const checked = await target.put(a.bundle, '?check=true')
    expect(checked.status, await checked.clone().text()).toBe(200)
    const said = (await checked.json()) as { notes?: Array<{ item: string; says: string }> }
    expect(said.notes?.map((n) => n.item)).toEqual([HOME])
    expect(said.notes?.[0]?.says).toContain('"Platinum"')
    const staged = await target.put(a.bundle, '?stage=true')
    const { workspace } = (await staged.json()) as { workspace: string }
    const view = (await (
      await target.send('GET', `${WORKSPACES}/${workspace}/publish`)
    ).json()) as {
      notes?: Array<{ group: string }>
    }
    expect(view.notes?.map((n) => n.group)).toEqual(['Platinum'])
    await target.merge(workspace)
    expect(await homeGroups(target)).toEqual([])
  }, 60_000)

  test('story 494: where another site holds the members, a staged rule is asked of that site', async () => {
    const client = { id: 'crombolo-back-office-content-site', secret: 'a-content-site-secret-1' }
    const holding = await signedInServer({
      config: {
        dialect: 'sqlite',
        sqliteFile: ':memory:',
        apiClient: client,
        // Story 542: another site reaches its members over its remote protocol.
        remote: {
          enabled: true,
          environment: 'live',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          access: 'content',
        },
      },
    })
    open.push(holding)
    let up = true
    const front = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: (request) =>
        up ? holding.server.fetch(request) : new Response('Service Unavailable', { status: 503 }),
    })
    try {
      const held = `http://127.0.0.1:${front.port}`
      expect((await holding.post(`${V1}/member-group`, { name: 'Gold' })).status).toBe(201)
      const source = await site()
      await membersArea(source, ['Gold', 'Platinum'])
      const work = await source.opened('Gold and Platinum')
      expect(await protect(source, ['Gold', 'Platinum'], work.key)).toBe(201)
      await source.merge(work.key)
      const a = await newest(source)
      const target = await siteBeside({ liveSite: { address: held, client } })
      await membersArea(target, [])
      const checked = await target.put(a.bundle, '?check=true')
      expect(checked.status, await checked.clone().text()).toBe(200)
      const said = (await checked.json()) as { notes?: Array<{ item: string; says: string }> }
      // Gold is where the members are; Platinum is not, and the note says where to add it.
      expect(said.notes?.map((n) => n.item)).toEqual([HOME])
      expect(said.notes?.[0]?.says).toContain('"Platinum"')
      expect(said.notes?.[0]?.says).toContain(held)
      expect(said.notes?.[0]?.says).toContain('added there')
      expect(said.notes?.[0]?.says).not.toContain('"Gold"')
      // A group made from here forgets the groups kept, so the next check asks again.
      expect((await target.send('POST', `${V1}/member-group`, { name: 'Silver' })).status).toBe(201)
      up = false
      const down = await target.put(a.bundle, '?check=true')
      expect(down.status, await down.clone().text()).toBe(200)
      const unread = (await down.json()) as { notes?: Array<{ says: string }> }
      expect(unread.notes).toHaveLength(1)
      expect(unread.notes?.[0]?.says).toContain(
        `Members are kept at ${held}, which isn't answering.`,
      )
      expect(unread.notes?.[0]?.says).toContain('could not be looked up')
    } finally {
      front.stop(true)
    }
  }, 90_000)

  test('a change that did not touch the rule leaves the target’s as it is', async () => {
    const made = await madeThere((s, w) => s.edit(HOME, { title: 'Spring sale' }, w))
    const target = await siteBeside()
    await membersArea(target)
    expect(await protect(target, ['Subscribers'])).toBe(201)
    expect((await target.put(made.bundle)).status).toBe(200)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
    expect(await homeGroups(target)).toEqual(['Subscribers'])
  }, 60_000)

  test('a rule changed on both sites is locked in the staged workspace, sent back, and applied with nothing to settle', async () => {
    const source = await site()
    const target = await siteBeside()
    await membersArea(source)
    await membersArea(target)
    const work = await source.opened('Gold only')
    expect(await protect(source, ['Gold'], work.key)).toBe(201)
    await source.merge(work.key)
    const a = await newest(source)
    expect(await protect(target, ['Subscribers'])).toBe(201)
    const h = (await target.changes())[0] as { key: string }

    const staged = await target.put(a.bundle, '?stage=true')
    expect(staged.status).toBe(409)
    const { workspace, conflicts } = (await staged.json()) as {
      workspace: string
      conflicts: Array<{ says: string }>
    }
    expect(conflicts.map((c) => c.says).join(' ')).toContain('who may see it was changed here')
    // Locked where it is staged: nothing is settled there.
    expect(await protect(target, ['Gold'], workspace, 'PUT')).toBe(409)
    const report = (await (
      await target.send('GET', `${WORKSPACES}/${workspace}/publish`)
    ).json()) as { conflicts: Array<{ field: string; lastChange: { key: string } | null }> }
    expect(report.conflicts.map((c) => [c.field, c.lastChange?.key])).toEqual([['@access', h.key]])

    const back = await bytesOf(await target.send('POST', `${WORKSPACES}/${workspace}/send-back`))
    expect(carried(back).includes).toEqual([h.key])
    expect(accessCarried(back, HOME)).toMatchObject({
      before: null,
      after: { memberGroups: ['Subscribers'] },
    })
    const there = await stagedBack(source, back)
    await answer(source, there, { '@access': 'theirs' })
    await source.merge(there)
    const s = await newest(source)
    const { merged } = await promote(target, [a.bundle, s.bundle])
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await homeGroups(target)).toEqual(['Gold'])
  }, 90_000)
})

describe(`a page's template is its type's wherever its change lands (${dialectUnderTest}, story 498)`, () => {
  test('a change carries no template, and the page it makes is drawn by its type’s here', async () => {
    let offer = ''
    const made = await madeThere(async (s, w) => {
      offer = await s.page('Offer', {}, { workspace: w })
      // A template named on a save is not kept.
      const document = await s.read(offer, w)
      const saved = await s.send(
        'PUT',
        `${V1}/document/${offer}`,
        { ...document, template: { id: crypto.randomUUID() } },
        { 'crombolo-workspace': w },
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
    })
    const page = (
      carried(made.bundle) as unknown as {
        pages: Array<{ key: string; after: { template?: string | null } }>
      }
    ).pages.find((p) => p.key === offer)
    expect(page?.after.template ?? null).toBeNull()
    const target = await site()
    expect((await target.put(made.bundle)).status).toBe(200)
    expect(((await target.read(offer)) as { template?: { id: string } | null }).template?.id).toBe(
      typeTemplateKey(target.typeKey),
    )
    const drawn = await target.h.server.fetch(new Request(`${ORIGIN}/offer`))
    expect(await drawn.text()).toBe('<main></main>')
  }, 30_000)
})

describe(`story 492: an applied bundle's change carries the files it wrote (${dialectUnderTest})`, () => {
  const NO_CHILDREN = pageTypeTs(false)
  const RED = 'body { color: red; }\n'
  const BLACK = 'body { color: black; }\n'
  const OFFERS = '6b2f1f0e-3c1d-4a8e-9f00-000000000492'

  /** A site file from a site whose Offers sits under Home, where its types no longer allow it. */
  const siteFile = async () => {
    const source = await site({ styles: RED })
    await source.page('Offers', { title: 'Offers' }, { key: OFFERS, parent: HOME })
    const config = source.h.server.config
    writeFileSync(join(config.componentsDir, 'content-types', 'contentPage.type.ts'), NO_CHILDREN)
    const out = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    dirs.push(out, dir)
    const result = await exportSite(source.h.server.db, config, { out: join(out, 'site.tgz') })
    await extractTarball(result.out, dir)
    await source.close()
    return dir
  }
  const NOTE = '6b2f1f0e-3c1d-4a8e-9f00-000000004920'
  const FIELD_NOTE = '6b2f1f0e-3c1d-4a8e-9f00-000000004921'
  const GREETING = '6b2f1f0e-3c1d-4a8e-9f00-000000004922'
  const NOTE_TS = `import { pageType } from '@crombolo/crombolo/schema'

export const note = pageType({ key: '${NOTE}', name: 'Note', allowAtRoot: true })
`
  /** A site file from a site with a type, a template, an image and a dictionary item of its own. */
  const richSiteFile = async () => {
    const source = await site({
      styles: RED,
      files: {
        'components/content-types/note.type.ts': NOTE_TS,
        'components/content-types/note.tsx':
          'export default () => <article>A field note</article>\n',
        // Too large for the site to list, so not a file a change carries.
        'css/big.css': `/* ${'x'.repeat(1024 * 1024)} */\n`,
      },
    })
    const db = source.h.server.db
    const made = await source.send('POST', `${V1}/document`, {
      id: FIELD_NOTE,
      documentType: { id: NOTE },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Field note' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    expect(
      (
        await source.send('PUT', `${V1}/document/${FIELD_NOTE}/publish`, {
          publishSchedules: [{ culture: null }],
        })
      ).status,
    ).toBe(200)
    const photo = await source.image('Photo')
    expect(
      (
        await source.send('POST', `${V1}/dictionary`, {
          id: GREETING,
          name: 'Greeting',
          parent: null,
          translations: [{ isoCode: 'en-US', translation: 'Hello' }],
        })
      ).status,
    ).toBe(201)
    const out = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    dirs.push(out, dir)
    const result = await exportSite(db, source.h.server.config, { out: join(out, 'site.tgz') })
    await extractTarball(result.out, dir)
    await source.close()
    return { dir, photo }
  }
  const applied = async (
    target: Awaited<ReturnType<typeof site>>,
    dir: string,
    publish = false,
  ) => {
    const result = await installBundleContent(target.h.server.db, target.h.server.config, {
      bundle: dir,
      publish,
      installTemplates: true,
      replaceFiles: true,
      backupTaken: true,
    })
    expect(result.runId).toBeDefined()
    return result.runId as string
  }

  test('its change lists its files, moves to another site, and its misplaced pages are accepted once', async () => {
    const dir = await siteFile()
    const middle = await site({ styles: BLACK, pageType: NO_CHILDREN })
    const plan = await checkBundleContent(middle.h.server.db, middle.h.server.config, {
      bundle: dir,
    })
    expect(
      plan.check.findings.filter((f) => f.code === 'misplaced').map((f) => [f.kind, f.subjectKey]),
    ).toEqual([['auto', OFFERS]])
    const runId = await applied(middle, dir)
    expect(await middle.stylesheet()).toBe(RED)

    const detail = (await (await middle.remote(`changes/${runId}`)).json()) as {
      kind: string
      files: Array<{ path: string; before: string | null; after: string | null }>
    }
    expect(detail.kind).toBe('bundle')
    expect(detail.files.find((f) => f.path === 'stylesheets/site.css')).toMatchObject({
      before: BLACK,
      after: RED,
    })
    const made = (await middle.changes()).find((c) => c.id === runId) as { key: string }
    const bundle = await middle.take(`changes/${runId}/bundle`)
    await middle.close()

    const target = await site({ styles: BLACK, pageType: NO_CHILDREN })
    const staged = await target.put(bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const body = (await staged.json()) as { workspace?: string; skipped: string[] }
    expect(body.skipped).toEqual([])

    const refused = await target.send('POST', `${WORKSPACES}/${body.workspace}/publish`, {})
    expect(refused.status).toBe(409)
    const said = JSON.stringify(await refused.json())
    expect(said).toContain('misplaced-pages')
    // Story 709: a page brought under one whose type the site has refusing it, in these words.
    expect(said).toContain(
      JSON.stringify(`"Offers": "Page" isn't allowed under "Home".`).slice(1, -1),
    )
    expect((await target.h.call(`${V1}/document/${OFFERS}`)).status).toBe(404)

    await target.merge(body.workspace as string, ['misplaced-pages'])
    const nodes = new NodeRepository(target.h.server.db)
    expect((await nodes.byKey(OFFERS))?.parentId).toBe((await nodes.byKey(HOME))?.id)
    expect(await target.stylesheet()).toBe(RED)
    expect(await target.held([made.key])).toEqual([made.key])
    const again = await target.put(bundle, '?stage=true')
    expect(((await again.json()) as { skipped: string[] }).skipped).toEqual([made.key])
  }, 60_000)

  test('a bundle applied before its files were recorded is refused at export, saying what to use', async () => {
    const dir = await siteFile()
    const middle = await site({ styles: BLACK, pageType: NO_CHILDREN })
    const runId = await applied(middle, dir)
    await middle.h.server.db.q
      .updateTable('content_transfer_run')
      .set({ tree_hash: null })
      .where('id', '=', runId)
      .execute()
    const refused = await middle.remote(`changes/${runId}/bundle`)
    expect(refused.status).toBe(409)
    const problem = (await refused.json()) as { code: string; detail: string }
    expect(problem.code).toBe('bundle-before-files')
    expect(problem.detail).toContain('crombolo changes stage')
  }, 30_000)

  test('staged on a site with none of its types, its pages are served with their templates, and its media and dictionary arrive', async () => {
    const { dir, photo } = await richSiteFile()
    const middle = await site({ styles: BLACK })
    // A bundle's pages arrive as drafts unless it is applied with publish.
    const runId = await applied(middle, dir, true)
    const detail = (await (await middle.remote(`changes/${runId}`)).json()) as {
      leftOut: string[]
      files: Array<{ path: string }>
    }
    expect(detail.leftOut).toHaveLength(1)
    expect(detail.leftOut[0]).toMatch(/big\.css$/)
    expect(detail.files.some((f) => f.path.includes('big.css'))).toBe(false)
    const bundle = await middle.take(`changes/${runId}/bundle`)
    await middle.close()

    const target = await site({ styles: BLACK })
    // A template is the site's own code (story 336).
    await giveAdminsInstallCode(target.h)
    expect((await target.h.call(`${V1}/document-type/${NOTE}`)).status).toBe(404)
    const staged = await target.put(bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const body = (await staged.json()) as {
      workspace?: string
      skipped: string[]
      conflicts?: unknown[]
      notes?: Array<{ item: string; says: string }>
    }
    expect(body.conflicts ?? []).toEqual([])
    // What the site file wrote that the change does not carry is said, and is not here.
    const note = body.notes?.find((n) => n.item.endsWith('big.css'))
    expect(note?.says).toContain("Move it with the site's files")
    expect(existsSync(join(target.h.server.config.stylesheetsDir, 'big.css'))).toBe(false)
    await target.merge(body.workspace as string)

    expect((await target.h.call(`${V1}/document-type/${NOTE}`)).status).toBe(200)
    const [urls] = await target.h.json<Array<{ urlInfos: Array<{ url: string }> }>>(
      `${V1}/document/urls?id=${FIELD_NOTE}`,
    )
    const url = urls?.urlInfos[0]?.url as string
    // Every server, this one included, takes the new templates soon after its next poll.
    await target.h.server.poll()
    const fetched = () => target.h.server.fetch(new Request(new URL(url, 'http://localhost/')))
    let served = await fetched()
    for (let tries = 0; served.status !== 200 && tries < 50; tries++) {
      await Bun.sleep(100)
      served = await fetched()
    }
    expect(served.status, url).toBe(200)
    expect(await served.text()).toContain('A field note')
    expect(await target.stylesheet()).toBe(RED)

    expect((await target.h.call(`${V1}/media/${photo.key}`)).status).toBe(200)
    expect((await target.h.server.fetch(new Request(`${ORIGIN}${photo.src}`))).status).toBe(200)
    const greeting = await target.h.call(`${V1}/dictionary/${GREETING}`)
    expect(greeting.status).toBe(200)
    expect(JSON.stringify(await greeting.json())).toContain('Hello')
  }, 60_000)

  test('a change larger than a site takes is refused at export', async () => {
    const dir = await siteFile()
    const middle = await site({ styles: BLACK, pageType: NO_CHILDREN, maxUpload: 64 })
    const runId = await applied(middle, dir)
    const refused = await middle.remote(`changes/${runId}/bundle`)
    expect(refused.status).toBe(413)
    expect(((await refused.json()) as { code: string }).code).toBe('change-too-large')
  }, 30_000)

  test('the import asks the types the bundle brings, not the ones the site has', async () => {
    // The site allows a page under a page; the bundle's definitions no longer do.
    const dir = await siteFile()
    const strict = await site({ styles: BLACK })
    const found = await checkBundleContent(strict.h.server.db, strict.h.server.config, {
      bundle: dir,
    })
    expect(found.check.findings.filter((f) => f.code === 'misplaced')).toHaveLength(1)
    await strict.close()

    // The site allows no page under a page; the bundle's definitions do.
    const source = await site({ styles: RED })
    await source.page('Offers', { title: 'Offers' }, { key: OFFERS, parent: HOME })
    const out = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    const allowed = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    dirs.push(out, allowed)
    const result = await exportSite(source.h.server.db, source.h.server.config, {
      out: join(out, 'site.tgz'),
    })
    await extractTarball(result.out, allowed)
    await source.close()
    const loose = await site({ styles: BLACK, pageType: NO_CHILDREN })
    const none = await checkBundleContent(loose.h.server.db, loose.h.server.config, {
      bundle: allowed,
    })
    expect(none.check.findings.filter((f) => f.code === 'misplaced')).toEqual([])
  }, 60_000)
})

describe(`story 604: an imported site's change carries all the import did (${dialectUnderTest})`, () => {
  const NOTE = '6b2f1f0e-3c1d-4a8e-9f00-000000006040'
  const FIRST = '6b2f1f0e-3c1d-4a8e-9f00-000000006041'
  const SECOND = '6b2f1f0e-3c1d-4a8e-9f00-000000006042'
  const LATER = '6b2f1f0e-3c1d-4a8e-9f00-000000006043'
  const ABOUT = '6b2f1f0e-3c1d-4a8e-9f00-000000006044'
  const WITH_NOTES = {
    files: {
      'components/content-types/note.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const note = pageType({ key: '${NOTE}', name: 'Note', allowAtRoot: true })
`,
      'components/content-types/note.tsx': 'export default () => <article>A note</article>\n',
    },
  }
  const GOLD = { loginNode: LOGIN, errorNode: DENIED, memberGroups: ['Gold'], memberUserNames: [] }

  const note = async (s: Site, key: string, name: string) => {
    const made = await s.send('POST', `${V1}/document`, {
      id: key,
      documentType: { id: NOTE },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
  }
  /** A site file whose Home is for members, with a page that goes live later. */
  const closedSiteFile = async () => {
    const source = await site()
    await membersArea(source, ['Gold'])
    await source.page('Later', {}, { key: LATER })
    const set = await source.send('PUT', `${V1}/document/${LATER}/publish`, {
      publishSchedules: [
        { culture: null, schedule: { publishTime: null, unpublishTime: '2031-05-01T09:00:00Z' } },
      ],
    })
    expect(set.status, await set.clone().text()).toBe(200)
    expect(await protect(source, ['Gold'])).toBe(201)
    const out = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    dirs.push(out, dir)
    const result = await exportSite(source.h.server.db, source.h.server.config, {
      out: join(out, 'site.tgz'),
    })
    await extractTarball(result.out, dir)
    await source.close()
    return dir
  }
  const replaced = async (s: Site, dir: string) => {
    const result = await installBundleContent(s.h.server.db, s.h.server.config, {
      bundle: dir,
      publish: true,
      installTemplates: true,
      replaceFiles: true,
      replace: 'replace',
      backupTaken: true,
    })
    expect(result.runId, JSON.stringify(result).slice(0, 2000)).toBeDefined()
    return result.runId as string
  }
  const changeIn = (bundle: Bytes) =>
    JSON.parse(
      new TextDecoder().decode(untar(bundle.bytes as Uint8Array<ArrayBuffer>).get('change.json')),
    ) as {
      pages: Array<{
        key: string
        action: string
        parentKey: string | null
        beforeParentKey?: string | null
        after: Record<string, unknown> | null
      }>
    }
  const signedOut = async (s: Site) =>
    (await s.h.server.fetch(new Request(`${ORIGIN}/`))).headers.get('cache-control')

  test('a page closed by the import is closed where its change is merged, and a type goes with its last pages', async () => {
    const dir = await closedSiteFile()
    const middle = await site(WITH_NOTES)
    await note(middle, FIRST, 'First note')
    expect((await middle.send('POST', `${V1}/member-group`, { name: 'Gold' })).status).toBe(201)
    await replaced(middle, dir)
    expect(await homeGroups(middle)).toEqual(['Gold'])
    const made = (await middle.changes())[0] as { id: string }
    const bundle = await middle.take(`changes/${made.id}/bundle`)
    await middle.close()
    expect(accessCarried(bundle, HOME)).toEqual({ before: null, after: GOLD })
    expect(changeIn(bundle).pages.find((p) => p.key === LATER)?.after?.schedule).toEqual([
      { culture: null, publishTime: null, unpublishTime: expect.stringMatching(/^2031-05-01T09/) },
    ])

    const target = await site(WITH_NOTES)
    await giveAdminsInstallCode(target.h)
    await note(target, FIRST, 'First note')
    expect((await target.send('POST', `${V1}/member-group`, { name: 'Gold' })).status).toBe(201)
    const staged = await target.put(bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    const view = (await (
      await target.send('GET', `${WORKSPACES}/${workspace}/publish`)
    ).json()) as {
      findings: Array<{ id: string; name: string }>
      files: {
        problems: string[]
        items: Array<{ kind: string; subject: string; accept: boolean }>
      }
    }
    expect(view.files.problems).toEqual([])
    expect(view.files.items.filter((i) => i.accept).map((i) => [i.kind, i.subject])).toContainEqual(
      ['type-retired', 'note'],
    )
    expect(JSON.stringify(view.findings)).toContain('First note')
    await target.merge(workspace, [
      ...view.findings.map((f) => f.id),
      ...view.files.items.filter((i) => i.accept).map((i) => i.kind),
    ])
    expect(await homeGroups(target)).toEqual(['Gold'])
    expect(await signedOut(target)).toContain('no-store')
    const nodes = new NodeRepository(target.h.server.db)
    expect((await nodes.byKey(FIRST))?.trashed).toBe(true)
    expect(
      (await new ContentTypeRepository(target.h.server.db).all()).map((t) => t.alias),
    ).not.toContain('note')

    // Put back: the page, its rule and the type.
    const merged = (await target.changes())[0] as { id: string }
    const back = await target.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${merged.id}/revert`,
      {},
    )
    expect(back.status, await back.clone().text()).toBe(200)
    expect((await nodes.byKey(FIRST))?.trashed).toBe(false)
    expect(await homeGroups(target)).toBeNull()
    expect((await target.h.call(`${V1}/document-type/${NOTE}`)).status).toBe(200)
  }, 120_000)

  test('a type with a page the change does not delete is refused, naming the page', async () => {
    const dir = await closedSiteFile()
    const middle = await site(WITH_NOTES)
    await note(middle, FIRST, 'First note')
    const runId = await replaced(middle, dir)
    const bundle = await middle.take(`changes/${runId}/bundle`)
    await middle.close()
    const target = await site(WITH_NOTES)
    await giveAdminsInstallCode(target.h)
    await note(target, FIRST, 'First note')
    await note(target, SECOND, 'Kept here')
    const refused = await target.put(bundle, '?stage=true')
    expect(refused.status).toBe(409)
    const said = JSON.stringify(await refused.json())
    expect(said).toContain('Kept here')
    expect(said).not.toContain('First note')
  }, 120_000)

  test('a page made of the type after staging stops the merge', async () => {
    const dir = await closedSiteFile()
    const middle = await site(WITH_NOTES)
    await note(middle, FIRST, 'First note')
    const runId = await replaced(middle, dir)
    const bundle = await middle.take(`changes/${runId}/bundle`)
    await middle.close()
    const target = await site(WITH_NOTES)
    await giveAdminsInstallCode(target.h)
    await note(target, FIRST, 'First note')
    const staged = await target.put(bundle, '?stage=true')
    const { workspace } = (await staged.json()) as { workspace: string }
    await note(target, SECOND, 'Made meanwhile')
    const view = (await (
      await target.send('GET', `${WORKSPACES}/${workspace}/publish`)
    ).json()) as {
      findings: Array<{ id: string }>
    }
    const merged = await target.send('POST', `${WORKSPACES}/${workspace}/publish`, {
      accept: [...view.findings.map((f) => f.id), 'type-retired', 'file-removed'],
    })
    expect(merged.status).toBe(409)
    expect(JSON.stringify(await merged.json())).toContain('Made meanwhile')
    const nodes = new NodeRepository(target.h.server.db)
    expect((await nodes.byKey(FIRST))?.trashed).toBe(false)
  }, 120_000)

  test('undoing an import puts back who could see a page', async () => {
    const dir = await closedSiteFile()
    const middle = await site()
    const runId = await replaced(middle, dir)
    const access = new PublicAccessRepository(middle.h.server.db)
    expect(await access.ruleOf(HOME)).toEqual(GOLD)
    const undone = await revertRun(middle.h.server.db, runId)
    expect(undone.check.outstanding).toEqual([])
    expect(await access.ruleOf(HOME)).toBeNull()
    await revertRun(middle.h.server.db, undone.runId as string)
    expect(await access.ruleOf(HOME)).toEqual(GOLD)
  }, 60_000)

  test('a page an import moves is carried with where it stood', async () => {
    const source = await site()
    await source.page('About', {}, { key: ABOUT })
    const dirsOf = async () => {
      const out = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
      const dir = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
      dirs.push(out, dir)
      const result = await exportSite(source.h.server.db, source.h.server.config, {
        out: join(out, 'site.tgz'),
      })
      await extractTarball(result.out, dir)
      return dir
    }
    const first = await dirsOf()
    const moved = await source.send('PUT', `${V1}/document/${ABOUT}/move`, { target: { id: HOME } })
    expect(moved.status).toBe(200)
    const second = await dirsOf()
    await source.close()

    const middle = await site()
    await replaced(middle, first)
    const bundle = await middle.take(`changes/${await replaced(middle, second)}/bundle`)
    expect(changeIn(bundle).pages.find((p) => p.key === ABOUT)).toMatchObject({
      parentKey: HOME,
      beforeParentKey: null,
    })
  }, 120_000)

  test('an import made before rules were recorded is exported with a warning, shown to the merge', async () => {
    const dir = await closedSiteFile()
    const middle = await site()
    const runId = await replaced(middle, dir)
    await middle.h.server.db.q
      .deleteFrom('change_item')
      .where('run_id', '=', runId)
      .where('path', 'like', 'access/%')
      .execute()
    const detail = (await (await middle.remote(`changes/${runId}`)).json()) as {
      notes?: Array<{ says: string }>
    }
    expect(detail.notes?.map((n) => n.says).join()).toContain('"Home"')
    const bundle = await middle.take(`changes/${runId}/bundle`)
    await middle.close()
    expect(accessCarried(bundle, HOME).after).toBeUndefined()

    const target = await site()
    const checked = (await (await target.put(bundle, '?check=true')).json()) as {
      notes?: Array<{ item: string; says: string }>
    }
    expect(checked.notes?.filter((n) => n.item === HOME)).toHaveLength(1)
    const staged = await target.put(bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    const view = (await (
      await target.send('GET', `${WORKSPACES}/${workspace}/publish`)
    ).json()) as {
      notes?: Array<{ key: string; says: string }>
    }
    expect(view.notes?.map((n) => n.key)).toEqual([HOME])
    expect(view.notes?.[0]?.says).toContain('"Home"')
  }, 120_000)

  test('edits since a date carry the rule of a page made or closed since', async () => {
    const source = await site()
    await Bun.sleep(1100)
    const at = new Date().toISOString()
    await Bun.sleep(1100)
    await membersArea(source, ['Gold'])
    expect(await protect(source, ['Gold'])).toBe(201)
    const bundle = await source.take(`changes/since?at=${encodeURIComponent(at)}`)
    expect(accessCarried(bundle, HOME)).toEqual({ before: null, after: GOLD })
  }, 60_000)
})

describe(`a change finds what the ones staged before it brought (${dialectUnderTest}, story 606)`, () => {
  const SECTION = '6b2f1f0e-3c1d-4a8e-9f00-000000000601'
  const CHILD = '6b2f1f0e-3c1d-4a8e-9f00-000000000602'

  /** A site where each step is a change, taken as a bundle. */
  async function changing() {
    const source = await site()
    const bundles: Bytes[] = []
    const step = async (work: () => Promise<unknown>) => {
      await work()
      bundles.push((await newest(source)).bundle)
    }
    const merged = (name: string, work: (w: string) => Promise<unknown>) =>
      step(async () => {
        const w = (await source.opened(name)).key
        await work(w)
        await source.merge(w, ['page-deleted'])
      })
    const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
      const answer = await source.send(
        method,
        `${V1}/${path}`,
        body,
        workspace ? { 'crombolo-workspace': workspace } : {},
      )
      expect(answer.status, await answer.clone().text()).toBeLessThan(300)
    }
    const made = () =>
      merged('Made', async (w) => {
        await source.page('Section', { title: 'S' }, { key: SECTION, workspace: w })
        await source.page('Child', { title: 'C' }, { key: CHILD, parent: SECTION, workspace: w })
      })
    const bin = () => step(() => ok('PUT', `document/${SECTION}/move-to-recycle-bin`, {}))
    return { source, bundles, step, merged, ok, made, bin }
  }
  const stateOf = async (s: Site) => {
    const rows = await s.h.server.db.q
      .selectFrom('node as n')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .leftJoin('node as p', 'p.id', 'n.parent_id')
      .select(['n.text', 'n.trashed', 'n.workspace_id', 'd.published', 'p.unique_id as parent'])
      .where('n.unique_id', 'in', [SECTION, CHILD])
      .orderBy('n.text')
      .execute()
    return rows.map((r) => ({
      name: r.text,
      binned: Boolean(Number(r.trashed)),
      published: Boolean(Number(r.published)),
      workspace: r.workspace_id === null ? null : Number(r.workspace_id),
      under: r.parent === SECTION ? 'Section' : null,
    }))
  }
  /** A change rewritten by `edit`, packed again as a site takes it. */
  function repacked(bundle: Bytes, edit: (change: ChangeBundle) => void): Bytes {
    const json = untar(bundle.bytes as Uint8Array<ArrayBuffer>).get('change.json')
    const change = JSON.parse(new TextDecoder().decode(json)) as ChangeBundle
    edit(change)
    const bytes = packChange(change, new Map())
    return { bytes, sha: new Bun.CryptoHasher('sha256').update(bytes).digest('hex') }
  }
  async function staged(target: Site, bundles: readonly Bytes[]) {
    let workspace = ''
    for (const bundle of bundles) {
      const answer = await target.put(bundle, `?stage=true${workspace ? `&into=${workspace}` : ''}`)
      const body = (await answer.json()) as { workspace: string; conflicts: unknown[] }
      expect(answer.status, JSON.stringify(body)).toBe(200)
      expect(body.conflicts).toEqual([])
      workspace = body.workspace
    }
    return workspace
  }

  test('a branch made, binned and restored merges as it stands where it came from', async () => {
    const { source, bundles, step, ok, made, bin } = await changing()
    await made()
    await bin()
    await step(() => ok('PUT', `recycle-bin/document/${SECTION}/restore`, { target: null }))
    const there = await stateOf(source)
    expect(there.map((p) => [p.name, p.under, p.binned])).toEqual([
      ['Child', 'Section', false],
      ['Section', null, false],
    ])
    await source.close()
    const target = await site()
    await target.merge(await staged(target, bundles))
    expect(await stateOf(target)).toEqual(there)
  }, 60_000)

  test('not restored, the merge leaves the branch in the recycle bin, never published', async () => {
    const { source, bundles, made, bin } = await changing()
    await made()
    await bin()
    const there = await stateOf(source)
    await source.close()
    const target = await site()
    const workspace = await staged(target, bundles)
    const marks = (await (await target.send('GET', `${WORKSPACES}/${workspace}/marks`)).json()) as {
      items: Record<string, string>
    }
    expect(marks.items[SECTION]).toBe('deleted')
    // Taken on as it stands, the workspace's change leaves the branch out.
    const onward = await target.remote(`workspaces/${workspace}/change`)
    expect(onward.status).toBe(200)
    const refused = await target.send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] })
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('moved to the recycle bin')
    await target.merge(workspace, ['page-deleted'])
    expect(await stateOf(target)).toEqual(there)
    const events = await target.h.server.db.q
      .selectFrom('content_event')
      .select('kind')
      .where('entity_key', 'in', [SECTION, CHILD])
      .execute()
    expect(events.filter((e) => /publish/i.test(String(e.kind)))).toEqual([])
    const change = (await target.changes())[0] as { id: string }
    const detail = (await (await target.remote(`changes/${change.id}`)).json()) as {
      pageChanges: unknown[]
    }
    expect(detail.pageChanges).toEqual([])
  }, 60_000)

  for (const childFirst of [false, true])
    test(`brought back by a change naming the child ${childFirst ? 'first' : 'last'}, it merges the same`, async () => {
      const { source, bundles, step, ok, made, bin } = await changing()
      await made()
      await bin()
      // One change that restores the section and publishes both again.
      await step(() => ok('PUT', `recycle-bin/document/${SECTION}/restore`, { target: null }))
      await step(async () => {
        const w = (await source.opened('Again')).key
        await source.edit(SECTION, { title: 'S2' }, w)
        await source.edit(CHILD, { title: 'C2' }, w)
        for (const page of [SECTION, CHILD]) {
          const back = await source.send(
            'POST',
            `${BACKOFFICE}/crombolo/api/publishing/bring-back`,
            { page },
            { 'crombolo-workspace': w },
          )
          expect(await back.json()).toMatchObject({ outcome: 'done' })
        }
        await source.merge(w)
      })
      const there = await stateOf(source)
      await source.close()
      const last = bundles.pop() as Bytes
      const target = await site()
      const workspace = await staged(target, bundles)
      const rewritten = repacked(last, (change) => {
        expect(change.pages).toHaveLength(2)
        change.pages.sort((a) => ((a.key === CHILD) === childFirst ? -1 : 1))
      })
      const answer = await target.put(rewritten, `?stage=true&into=${workspace}`)
      expect(answer.status, await answer.clone().text()).toBe(200)
      expect(((await answer.json()) as { conflicts: unknown[] }).conflicts).toEqual([])
      await target.merge(workspace)
      expect(await stateOf(target)).toEqual(there)
      expect(there.every((p) => p.published)).toBe(true)
    }, 60_000)

  test('a child moved out from under a page waiting for the bin survives the merge', async () => {
    const { source, bundles, step, made, bin } = await changing()
    await made()
    await bin()
    // As a workspace of 0.117.0 took it out.
    const w = (await source.opened('Out')).key
    await takenOut(source.h.server.db, 'document', CHILD, HOME, w)
    await step(() => source.merge(w))
    await source.close()
    const target = await site()
    await target.merge(await staged(target, bundles), ['page-deleted'])
    const after = await stateOf(target)
    expect(after.map((p) => [p.name, p.binned, p.under])).toEqual([
      ['Child', false, null],
      ['Section', true, null],
    ])
  }, 60_000)

  test('a page made in a workspace is found there by its key, and nowhere else', async () => {
    const s = await site()
    const w = (await s.opened('W')).key
    await s.page('Section', {}, { key: SECTION, workspace: w })
    await s.page('Child', {}, { key: CHILD, parent: SECTION, workspace: w })
    const ids = async (path: string, workspace?: string) =>
      (
        (await (
          await s.send(
            'GET',
            `${V1}/${path}`,
            undefined,
            workspace ? { 'crombolo-workspace': workspace } : {},
          )
        ).json()) as Array<{ id: string }>
      ).map((i) => i.id)
    expect(await ids(`item/document?id=${CHILD}`, w)).toEqual([CHILD])
    expect(await ids(`tree/document/ancestors?descendantId=${CHILD}`, w)).toContain(SECTION)
    expect(await ids(`item/document?id=${CHILD}`)).toEqual([])
    const beneath = await s.send('GET', `${WORKSPACES}/${w}/beneath/${SECTION}`)
    expect(await beneath.json()).toEqual({ pages: 1 })
  }, 60_000)

  /** A change making the proof type, and one making a page whose block is of `block`. */
  async function typeAndBlock(block: string, together: boolean) {
    const source = await site()
    const own = (await (
      await source.send('GET', `${V1}/document-type/${source.typeKey}`)
    ).json()) as Record<string, unknown>
    const key = block === 'proof' ? crypto.randomUUID() : block
    const bundles: Bytes[] = []
    const types = (await source.opened('Proof type')).key
    const made = await source.send(
      'POST',
      `${V1}/document-type`,
      {
        ...own,
        id: block === 'proof' ? key : crypto.randomUUID(),
        alias: 'proofPage',
        name: 'Proof page',
        properties: [],
        containers: [],
      },
      { 'crombolo-workspace': types },
    )
    expect(made.status, await made.clone().text()).toBe(201)
    const page = (workspace: string) =>
      source.page(
        'Blocks',
        { title: JSON.stringify({ contentData: [{ contentTypeKey: key }] }) },
        { key: CHILD, workspace },
      )
    if (together) await page(types)
    await source.merge(types)
    bundles.push((await newest(source)).bundle)
    if (!together) {
      const w = (await source.opened('Blocks')).key
      await page(w)
      await source.merge(w)
      bundles.push((await newest(source)).bundle)
    }
    await source.close()
    return { bundles, key }
  }

  for (const together of [false, true])
    test(`a block of a type ${together ? 'the same change brings' : 'only staged'} is staged, and keeps its key`, async () => {
      const { bundles, key } = await typeAndBlock('proof', together)
      const target = await site()
      await giveAdminsInstallCode(target.h)
      await target.merge(await staged(target, bundles))
      const type = await new ContentTypeRepository(target.h.server.db).byAlias('proofPage')
      expect(type?.key).toBe(key)
    }, 60_000)

  for (const together of [false, true])
    test(`a block of a type nobody has is refused${together ? ', though the change brings types' : ''}`, async () => {
      const unknown = crypto.randomUUID()
      const { bundles } = await typeAndBlock(unknown, together)
      const target = await site()
      await giveAdminsInstallCode(target.h)
      const last = bundles.pop() as Bytes
      const into = await staged(target, bundles)
      const answer = await target.put(last, `?stage=true${into ? `&into=${into}` : ''}`)
      expect(answer.status).toBe(409)
      expect(await answer.text()).toContain(`a block's element type (${unknown})`)
    }, 60_000)
})

describe(`a merge that brings a type, its template and a page (${dialectUnderTest})`, () => {
  const LANDING = '6b2f1f0e-3c1d-4a8e-9f00-000000006080'
  const FIRST = '6b2f1f0e-3c1d-4a8e-9f00-000000006081'
  const LATER = '6b2f1f0e-3c1d-4a8e-9f00-000000006082'
  const TEMPLATE = 'content-types/landing.tsx'
  const WITH_LANDING = {
    files: {
      'components/content-types/landing.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const landing = pageType({ key: '${LANDING}', name: 'Landing', allowAtRoot: true })
`,
      [`components/${TEMPLATE}`]: 'export default () => <article>Landed</article>\n',
    },
  }

  const landingPage = async (s: Site, key: string, name: string) => {
    const made = await s.send('POST', `${V1}/document`, {
      id: key,
      documentType: { id: LANDING },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const published = await s.send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
  }

  /** A site that merged the landing page, its type and its template from another. */
  const merged = async () => {
    const source = await site(WITH_LANDING)
    await landingPage(source, FIRST, 'Landing')
    const out = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    dirs.push(out, dir)
    const { out: file } = await exportSite(source.h.server.db, source.h.server.config, {
      out: join(out, 'site.tgz'),
    })
    await extractTarball(file, dir)
    await source.close()
    const middle = await site()
    const { runId } = await installBundleContent(middle.h.server.db, middle.h.server.config, {
      bundle: dir,
      publish: true,
      installTemplates: true,
      replaceFiles: true,
      backupTaken: true,
    })
    const bundle = await middle.take(`changes/${runId}/bundle`)
    await middle.close()

    const target = await site()
    await giveAdminsInstallCode(target.h)
    const staged = await target.put(bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    await target.merge(((await staged.json()) as { workspace: string }).workspace)
    const components = target.h.server.config.componentsDir
    return {
      ...target,
      id: ((await target.changes())[0] as { id: string }).id,
      revert: (id: string) =>
        target.send('POST', `${BACKOFFICE}/crombolo/api/changes/${id}/revert`, {}),
      visit: async () => {
        await target.h.server.poll()
        const page = await target.h.server.fetch(new Request(`${ORIGIN}/landing`))
        return [page.status, (await page.text()).includes('Landed')]
      },
      state: async () => ({
        trashed: (await new NodeRepository(target.h.server.db).byKey(FIRST))?.trashed,
        type: (await new ContentTypeRepository(target.h.server.db).all()).some(
          (t) => t.alias === 'landing',
        ),
        template: existsSync(join(components, TEMPLATE)),
        statuses: (await target.changes()).map((c) => `${c.kind} ${c.status}`),
      }),
    }
  }

  test('is served with its templates from the first visit, with no poll (story 609)', async () => {
    const s = await merged()
    const page = await s.h.server.fetch(new Request(`${ORIGIN}/landing`))
    expect([page.status, (await page.text()).includes('Landed')]).toEqual([200, true])
  }, 60_000)

  test('is undone whole, its page deleted, and that undone again (stories 608 and 1013)', async () => {
    const s = await merged()
    const before = await s.state()
    expect(before).toMatchObject({ trashed: false, type: true, template: true })
    expect(await s.visit()).toEqual([200, true])
    const undone = await s.revert(s.id)
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await s.state()).toEqual({
      trashed: undefined,
      type: false,
      template: false,
      statuses: ['revert applied', 'published-workspace reverted', ...before.statuses.slice(1)],
    })

    const { revertId } = (await undone.json()) as { revertId: string }
    const back = await s.revert(revertId)
    expect(back.status, await back.clone().text()).toBe(200)
    expect(await s.state()).toMatchObject({ trashed: false, type: true, template: true })
    expect(await s.visit()).toEqual([200, true])
    expect(
      (await (await s.h.call(`${V1}/document/${FIRST}`)).json()) as { variants: unknown[] },
    ).toMatchObject({ variants: [{ state: 'Published' }] })
  }, 60_000)

  test('is not undone at all while a page made since has the type (story 608)', async () => {
    const s = await merged()
    await landingPage(s, LATER, 'Made since')
    const before = await s.state()
    const refused = await s.revert(s.id)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('Made since')
    expect(await s.state()).toEqual(before)

    expect((await s.send('PUT', `${V1}/document/${LATER}/move-to-recycle-bin`)).status).toBe(200)
    expect((await s.send('DELETE', `${V1}/recycle-bin/document/${LATER}`)).status).toBe(200)
    const undone = await s.revert(s.id)
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await s.state()).toMatchObject({ trashed: undefined, type: false, template: false })
  }, 60_000)
})

describe(`a change's media waits for the merge (${dialectUnderTest}, story 659)`, () => {
  /**
   * A change adding an image, made on a source site before the target exists: on Postgres both
   * are the one database. What it answers rewrites the change so its file is at `at`, carrying
   * `bytes` there.
   */
  async function imageChange() {
    let src = ''
    const made = await madeThere(async (s, w) => {
      src = (await s.image('Banner', w)).src
    })
    const files = untar(made.bundle.bytes as Uint8Array<ArrayBuffer>)
    return (at: string, bytes: Uint8Array, named = true): Bytes => {
      const change = JSON.parse(new TextDecoder().decode(files.get('change.json'))) as ChangeBundle
      const media = new Map<string, Uint8Array>()
      for (const url of change.media) {
        const own = files.get(`media/${url.replace(/^\/media\//, '')}`)
        if (own) media.set(url, own)
      }
      if (named) {
        for (const page of change.pages)
          if (page.after)
            page.after = JSON.parse(
              JSON.stringify(page.after).split(src).join(at),
            ) as typeof page.after
        media.delete(src)
      }
      media.set(at, bytes)
      change.media = [...media.keys()]
      const packed = packChange(change, media)
      return { bytes: packed, sha: new Bun.CryptoHasher('sha256').update(packed).digest('hex') }
    }
  }
  const servedBytes = async (s: Site, src: string) =>
    new Uint8Array(
      await (await s.h.server.fetch(new Request(`http://localhost${src}`))).arrayBuffer(),
    )

  test('checking or staging a change leaves a live file as it was; its merge replaces it', async () => {
    const replacing = await imageChange()
    const target = await site()
    const own = await target.image('Ours')
    const before = await servedBytes(target, own.src)
    const other = new TextEncoder().encode('not the image it was')
    const bundle = replacing(own.src, other)
    expect((await target.put(bundle, '?check=true')).status).toBeLessThan(500)
    expect(await servedBytes(target, own.src)).toEqual(before)
    const staged = await target.put(bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    expect(await servedBytes(target, own.src)).toEqual(before)
    await target.merge(workspace)
    expect(await servedBytes(target, own.src)).toEqual(other)
  }, 60_000)

  test('a discarded staged change leaves a live file as it was', async () => {
    const replacing = await imageChange()
    const target = await site()
    const own = await target.image('Kept')
    const before = await servedBytes(target, own.src)
    const staged = await target.put(
      replacing(own.src, new TextEncoder().encode('discarded')),
      '?stage=true',
    )
    const { workspace } = (await staged.json()) as { workspace: string }
    const discarded = await target.h.call(`${BACKOFFICE}/crombolo/api/workspaces/${workspace}`, {
      method: 'DELETE',
    })
    expect(discarded.status).toBeLessThan(300)
    expect(await servedBytes(target, own.src)).toEqual(before)
  }, 60_000)

  test('replacing a live file is a change to its media item, refused to someone without Media', async () => {
    const replacing = await imageChange()
    const target = await site()
    const own = await target.image('Theirs')
    const staged = await target.put(
      replacing(own.src, new TextEncoder().encode('replaced')),
      '?stage=true',
    )
    const { workspace } = (await staged.json()) as { workspace: string }
    const groups = new UserGroupRepository(target.h.server.db)
    const writer = await groups.byAlias('writer')
    await groups.save({
      ...(writer as NonNullable<typeof writer>),
      permissions: [...(writer?.permissions ?? []), RemotePermissions.ApplyChanges],
    })
    const who = await signInAsGroup(target.h, 'writer')
    const userKey = (await who.json<{ id: string }>(`${V1}/user/current`)).id
    const added = await target.h.call(`${WORKSPACES}/${workspace}/members`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userKey }),
    })
    expect(added.status, await added.clone().text()).toBe(200)
    const preview = await who.json<{ refusals: string[] }>(`${WORKSPACES}/${workspace}/publish`)
    expect(preview.refusals.join(' ')).toContain(
      'replaces the file of a media item you may not change',
    )
    await who.db.close().catch(() => {})
  }, 60_000)

  test('a file nothing in the change names is left out, and said', async () => {
    const replacing = await imageChange()
    const target = await site()
    const own = await target.image('Unnamed')
    const before = await servedBytes(target, own.src)
    const staged = await target.put(
      replacing(own.src, new TextEncoder().encode('unnamed'), false),
      '?stage=true',
    )
    const body = (await staged.json()) as {
      workspace: string
      notes?: Array<{ item: string; says: string }>
    }
    expect(body.notes?.find((n) => n.item === own.src)?.says).toContain('named by nothing')
    await target.merge(body.workspace)
    expect(await servedBytes(target, own.src)).toEqual(before)
  }, 60_000)
})

// Story 662: a page is rendered only for someone who may read it, on Main and in a workspace.
describe(`a render held to what the person may read (${dialectUnderTest}, story 662)`, () => {
  test('Main and a workspace shown to editors refuse a page outside their start place, members-only or not, however its path is written', async () => {
    const target = await site()
    await target.page('Offers', { title: 'Offers' }, { parent: HOME })
    const corner = await target.page('Corner', { title: 'Corner' })
    await membersArea(target)
    expect(await protect(target, ['Gold'])).toBeLessThan(300)
    const workspace = await target.opened('Spring sale')
    await target.h.server.db.q
      .updateTable('workspace')
      .set({ visibility: 'editors' })
      .where('key', '=', workspace.key)
      .execute()
    const asked = (h: Harness, path: string) => h.call(path, { method: 'GET' })
    const mainAt = (path: string) => `${WORKSPACES}/main/render?path=${path}`
    const ownAt = (path: string) => `${WORKSPACES}/${workspace.key}/render?path=${path}`
    for (const path of ['/', '/offers', '/%256Fffers'])
      expect((await asked(target.h, mainAt(path))).status, path).toBe(200)

    const made = await target.h.post(`${V1}/user-group`, {
      name: 'Corner',
      alias: 'corner',
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: { id: corner },
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Umb.Document.Read', 'Umb.Document.Update'],
      permissions: [],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const held = await signInAsGroup(target.h, 'corner')
    expect((await asked(held, mainAt('/corner'))).status).toBe(200)
    for (const path of ['/', '/offers', '/%256Fffers']) {
      expect((await asked(held, mainAt(path))).status, `main ${path}`).toBe(404)
      expect((await asked(held, ownAt(path))).status, `workspace ${path}`).toBe(404)
    }
    const nowhere = (await (await asked(held, mainAt('/nowhere'))).json()) as { status: string }
    expect(nowhere.status).toBe('notFound')
    await target.close()
  }, 30_000)
})

/** Story 681: a workflow covering every page, which an administrator may approve themself. */
const PAGE_REVIEW_TS = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export const pageReview = workflow({
  name: 'Page review',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: true,
  selfApproval: 'allowed',
  stages: [{ alias: 'review', name: 'Review', approvers: ['admin'], sendBack: 'editor' }],
})
`

describe(`an opened staged change merged on approval (${dialectUnderTest}, story 681)`, () => {
  test('it is recorded as a change of its own, approved, and the staged change as applied', async () => {
    const source = await site()
    const work = await source.opened('Spring sale')
    await source.edit(HOME, { title: 'Spring sale' }, work.key)
    await source.merge(work.key)
    const a = await newest(source)
    await source.close()

    const target = await siteBeside({
      files: { 'components/workflows/pageReview.ts': PAGE_REVIEW_TS },
      asBefore669: true,
    })
    const staged = await target.put(a.bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    expect((await target.send('POST', `${WORKSPACES}/${workspace}/editable`)).status).toBe(200)
    await target.edit(HOME, { intro: 'Spring intro' }, workspace)
    const { findings } = (await (
      await target.send('GET', `${WORKSPACES}/${workspace}/publish`)
    ).json()) as { findings: Array<{ id: string }> }
    const sent = await target.send('POST', `${WORKSPACES}/${workspace}/send`, {
      accept: findings.map((f) => f.id),
    })
    expect(sent.status, await sent.clone().text()).toBe(201)
    // Waiting, it is still one opened to work in: nothing is staged into it.
    expect((await target.put(a.bundle, `?stage=true&into=${workspace}`)).status).toBe(404)

    const approved = await target.remote(`approvals/workspaces/${workspace}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    expect(approved.status, await approved.clone().text()).toBe(200)
    const decided = (await approved.json()) as { state: string; changeKey: string | null }
    expect(decided.state).toBe('published')
    expect(decided.changeKey).toBe(workspace)
    expect(await target.fieldValue(HOME, 'title')).toBe('Spring sale')
    expect(await target.fieldValue(HOME, 'intro')).toBe('Spring intro')

    const change = (await new ChangeRepository(target.h.server.db).list(0, 10)).items.find(
      (c) => c.key === decided.changeKey,
    )
    expect(change?.approvals?.map((x) => [x.workflow, x.approvedBy.length])).toEqual([
      ['Page review', 1],
    ])
    expect(await target.held([a.key])).toEqual([a.key])
    const again = await target.put(a.bundle)
    expect(again.status, await again.clone().text()).toBe(200)
    expect(((await again.json()) as { skipped: string[] }).skipped).toEqual([a.key])
  }, 60_000)
})

describe(`a type and the pages nested under it arrive in one go (${dialectUnderTest}, story 709)`, () => {
  const SECTION = '6b2f1f0e-3c1d-4a8e-9f00-000000000709'
  const P = '6b2f1f0e-3c1d-4a8e-9f00-000000007091'
  const A = '6b2f1f0e-3c1d-4a8e-9f00-000000007092'
  const B = '6b2f1f0e-3c1d-4a8e-9f00-000000007093'
  const C = '6b2f1f0e-3c1d-4a8e-9f00-000000007094'
  const inside = (workspace?: string) => (workspace ? { 'crombolo-workspace': workspace } : {})
  const ok = async (response: Response, status = 200) =>
    expect(response.status, await response.clone().text()).toBe(status)

  /** The type Section lets under itself the types named, in `workspace` or in Main. */
  const allowing = async (s: Site, allowed: string[], workspace?: string) => {
    const model = (await (
      await s.send('GET', `${V1}/document-type/${SECTION}`, undefined, inside(workspace))
    ).json()) as Record<string, unknown>
    await ok(
      await s.send(
        'PUT',
        `${V1}/document-type/${SECTION}`,
        {
          ...model,
          allowedDocumentTypes: allowed.map((id, sortOrder) => ({
            documentType: { id },
            sortOrder,
          })),
        },
        inside(workspace),
      ),
    )
  }
  const sectionPage = async (
    s: Site,
    name: string,
    key: string,
    parent: string | null,
    w?: string,
  ) => {
    await ok(
      await s.send(
        'POST',
        `${V1}/document`,
        {
          id: key,
          documentType: { id: SECTION },
          parent: parent ? { id: parent } : null,
          values: [],
          variants: [{ culture: null, segment: null, name }],
        },
        inside(w),
      ),
      201,
    )
    if (w) return
    await ok(
      await s.send('PUT', `${V1}/document/${key}/publish`, {
        publishSchedules: [{ culture: null }],
      }),
    )
  }
  /** Story 709's steps, each in the workspace `step` gives, or in Main where it gives none. */
  const section = async (s: Site, step: (run: (w?: string) => Promise<void>) => Promise<void>) => {
    await step(async (w) => {
      const own = (await (
        await s.send('GET', `${V1}/document-type/${s.typeKey}`)
      ).json()) as Record<string, unknown>
      await ok(
        await s.send(
          'POST',
          `${V1}/document-type`,
          {
            ...own,
            id: SECTION,
            alias: 'section',
            name: 'Section',
            properties: [],
            containers: [],
            compositions: [],
            allowedDocumentTypes: [],
          },
          inside(w),
        ),
        201,
      )
    })
    await step((w) => allowing(s, [SECTION], w))
    await step(async (w) => {
      await sectionPage(s, 'P', P, null, w)
      await sectionPage(s, 'C', C, null, w)
    })
    await step(async (w) => {
      await sectionPage(s, 'A', A, P, w)
      await sectionPage(s, 'B', B, P, w)
    })
    await step(async (w) =>
      ok(
        await s.send(
          'PUT',
          `${V1}/document/sort`,
          {
            parent: { id: P },
            sorting: [
              { id: B, sortOrder: 0 },
              { id: A, sortOrder: 1 },
            ],
          },
          inside(w),
        ),
      ),
    )
    await step(async (w) =>
      ok(await s.send('PUT', `${V1}/document/${C}/move`, { target: { id: P } }, inside(w))),
    )
  }
  const under = async (s: Site, parent: string | null, workspace?: string) =>
    (
      (await (
        await s.send(
          'GET',
          parent
            ? `${V1}/tree/document/children?parentId=${parent}&skip=0&take=100`
            : `${V1}/tree/document/root?skip=0&take=100`,
          undefined,
          inside(workspace),
        )
      ).json()) as { items: Array<{ variants: Array<{ name: string }> }> }
    ).items.map((i) => i.variants[0]?.name)
  const placed = async (s: Site, workspace?: string) => ({
    root: await under(s, null, workspace),
    p: await under(s, P, workspace),
  })
  const EXPECTED = { root: ['Home', 'P'], p: ['B', 'A', 'C'] }

  /** A source that took the steps, in one workspace, a workspace each, or Main: its changes. */
  const source = async (how: 'one' | 'each' | 'main') => {
    const s = await site()
    const bundles: Bytes[] = []
    if (how === 'one') {
      const w = await s.opened('Section')
      await section(s, (run) => run(w.key))
      await s.merge(w.key)
      bundles.push((await newest(s)).bundle)
    } else
      await section(s, async (run) => {
        if (how === 'main') return run()
        const w = await s.opened('Step')
        await run(w.key)
        await s.merge(w.key)
        bundles.push((await newest(s)).bundle)
      })
    // Story 709: a page moved in a workspace keeps the place it had among its new siblings.
    if (how !== 'one') expect(await placed(s)).toEqual(EXPECTED)
    return { s, bundles, order: await placed(s) }
  }

  test('a workspace bringing the type and its nested, sorted pages merges into a Main without it', async () => {
    const s = await site()
    const w = await s.opened('Section')
    await section(s, (run) => run(w.key))
    const there = await placed(s, w.key)
    expect(there.root).toEqual(EXPECTED.root)
    expect(there.p.indexOf('B')).toBeLessThan(there.p.indexOf('A'))
    await s.merge(w.key)
    expect(await placed(s)).toEqual(there)
  }, 60_000)

  test('changes from another copy, each made in its own workspace, staged into one and merged', async () => {
    const { s, bundles } = await source('each')
    await s.close()
    const target = await site()
    await giveAdminsInstallCode(target.h)
    const { merged } = await promote(target, bundles)
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await placed(target)).toEqual(EXPECTED)
  }, 120_000)

  test('a change from another copy bringing all of it is applied', async () => {
    const { s, bundles, order } = await source('one')
    await s.close()
    const target = await site()
    await giveAdminsInstallCode(target.h)
    const applied = await target.put(bundles[0] as Bytes)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await placed(target)).toEqual(order)
  }, 60_000)

  test('a site file holding all of it is imported', async () => {
    const { s } = await source('main')
    const out = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'change-transfer-'))
    dirs.push(out, dir)
    const result = await exportSite(s.h.server.db, s.h.server.config, {
      out: join(out, 'site.tgz'),
    })
    await extractTarball(result.out, dir)
    await s.close()
    const target = await site()
    const imported = await installBundleContent(target.h.server.db, target.h.server.config, {
      bundle: dir,
      publish: true,
      installTemplates: true,
      replaceFiles: true,
      backupTaken: true,
    })
    expect(imported.runId, JSON.stringify(imported.problems)).toBeDefined()
    expect(await placed(target)).toEqual(EXPECTED)
  }, 60_000)

  test('a page the change brings under a type that does not allow it is refused in the same words', async () => {
    const s = await site()
    const w = await s.opened('Section')
    await section(s, (run) => run(w.key))
    await allowing(s, [], w.key)
    const refused = await s.send('POST', `${WORKSPACES}/${w.key}/publish`, { accept: [] })
    expect(refused.status).toBe(409)
    const said = ((await refused.json()) as { blockers: string[] }).blockers
    expect(said).toEqual(
      expect.arrayContaining([
        `"A": "Section" isn't allowed under "P".`,
        `"B": "Section" isn't allowed under "P".`,
        `"C": "Section" isn't allowed under "P".`,
      ]),
    )
    expect((await s.h.call(`${V1}/document/${A}`)).status).toBe(404)
  }, 60_000)

  test('a change narrowing what a type allows merges, and the pages already under it stay', async () => {
    const { s } = await source('main')
    const w = await s.opened('Narrow')
    await allowing(s, [], w.key)
    const document = await s.read(A, w.key)
    await ok(
      await s.send(
        'PUT',
        `${V1}/document/${A}`,
        { ...document, variants: [{ culture: null, segment: null, name: 'A2' }] },
        inside(w.key),
      ),
    )
    await s.merge(w.key)
    expect(await placed(s)).toEqual({ root: ['Home', 'P'], p: ['B', 'A2', 'C'] })
    const type = (await new ContentTypeRepository(s.h.server.db).byKey(SECTION))
      ?.allowedContentTypes
    expect(type).toEqual([])
  }, 60_000)
})

/** Story 782: a page both copies hold, whose draft one change publishes and nothing else. */
describe(`a change that only publishes or unpublishes (${dialectUnderTest}, story 782)`, () => {
  type Copy = Awaited<ReturnType<typeof site>>
  const PAGE = '6b2f1f0e-3c1d-4a8e-9f00-000000000782'
  const FINDING = `publishes-shared-draft:${PAGE}`
  const inside = (workspace?: string): Record<string, string> =>
    workspace ? { 'crombolo-workspace': workspace } : {}
  /** Home's type is shared by every language, so a page in two has one of its own. */
  const VARIED = {
    'components/content-types/varied.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const varied = pageType({
  name: 'Varied',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/varied.tsx': 'export default () => <main />\n',
  }

  const act = async (s: Copy, method: string, path: string, body: unknown, workspace?: string) => {
    const response = await s.send(method, `${V1}/${path}`, body, inside(workspace))
    expect(response.status, await response.clone().text()).toBeLessThan(300)
  }
  const publish = (s: Copy) =>
    act(s, 'PUT', `document/${PAGE}/publish`, { publishSchedules: [{ culture: null }] })
  const bringBack = async (s: Copy, workspace: string, cultures?: string[]) => {
    const response = await s.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/publishing/bring-back`,
      { page: PAGE, ...(cultures ? { cultures } : {}) },
      inside(workspace),
    )
    expect(await response.json()).toMatchObject({ outcome: 'done' })
  }
  const unpublish = (s: Copy, workspace?: string) =>
    act(s, 'PUT', `document/${PAGE}/unpublish`, { cultures: null }, workspace)
  const save = async (s: Copy, title: string, workspace?: string) => {
    const page = await s.read(PAGE, workspace)
    const values = page.values.map((v) => (v.alias === 'title' ? { ...v, value: title } : v))
    await act(s, 'PUT', `document/${PAGE}`, { ...page, values }, workspace)
  }
  const make = async (s: Copy, workspace?: string, cultures: Array<string | null> = [null]) => {
    const alias = cultures[0] === null ? 'contentPage' : 'varied'
    const type = await new ContentTypeRepository(s.h.server.db).byAlias(alias)
    await act(
      s,
      'POST',
      'document',
      {
        id: PAGE,
        documentType: { id: type?.key },
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'One' }],
        variants: cultures.map((culture) => ({ culture, segment: null, name: 'News' })),
      },
      workspace,
    )
  }
  const danish = async (s: Copy) => {
    const language = (isoCode: string, name: string, isDefault: boolean) => ({
      isoCode,
      name,
      isDefault,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    await act(s, 'POST', 'language', language('da-DK', 'Danish', false))
    await act(s, 'PUT', 'language/en-US', language('en-US', 'English', true))
  }
  const newest = async (s: Copy) =>
    s.take(`changes/${((await s.changes())[0] as { id: string }).id}/bundle`)
  /** Work done in a workspace and merged, as its change. */
  const merged = async (s: Copy, name: string, work: (workspace: string) => Promise<unknown>) => {
    const { key } = await s.opened(name)
    await work(key)
    await s.merge(key, [FINDING])
    return newest(s)
  }
  const states = async (s: Copy) =>
    Object.fromEntries(
      ((await s.read(PAGE)).variants as Array<{ culture: string | null; state: string }>).map(
        (v) => [v.culture ?? 'all', v.state],
      ),
    )
  /** Staged, then merged over the remote protocol, as a host does. */
  const stagedAndMerged = async (s: Copy, change: Bytes, accept: string[] = []) => {
    const staged = await s.put(change, '?stage=true')
    const said = (await staged.json()) as {
      workspace: string
      conflicts: Array<{ says: string }>
    }
    const merge = async (accepted: string[]) => {
      const response = await s.remote(`workspaces/${said.workspace}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accept: accepted }),
      })
      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }
    return { staged: staged.status, conflicts: said.conflicts, merge, ...(await merge(accept)) }
  }
  const LIVE = [{ key: PAGE, name: 'News', published: true, unpublished: false }]

  const pages: Record<string, (s: Copy) => Promise<Bytes[]>> = {
    'never published': async (s) => {
      await make(s)
      return [await newest(s)]
    },
    'taken down': async (s) => [
      await merged(s, 'Made', (w) => make(s, w)),
      await merged(s, 'Take down', (w) => unpublish(s, w)),
    ],
    'live with a newer draft': async (s) => {
      const made = await merged(s, 'Made', (w) => make(s, w))
      await save(s, 'Two')
      return [made, await newest(s)]
    },
  }
  /** Made live in a workspace: brought back, or changed where it is live already. */
  const makeLive = async (s: Copy, workspace: string) =>
    (await states(s)).all === 'Draft' ? bringBack(s, workspace) : save(s, 'Three', workspace)
  const ways: Record<string, (s: Copy) => Promise<Bytes>> = {
    'by a merged workspace': (s) => merged(s, 'Go live', (w) => makeLive(s, w)),
    'by a workspace not merged yet': async (s) => {
      const { key } = await s.opened('Go live')
      await makeLive(s, key)
      return s.take(`workspaces/${key}/change`)
    },
    'straight in Main': async (s) => {
      await publish(s)
      return newest(s)
    },
  }
  const holding = async (earlier: Bytes[], options: Parameters<typeof site>[0] = {}) => {
    const target = await site(options)
    for (const change of earlier) expect((await target.put(change)).status).toBe(200)
    return target
  }

  for (const [page, begin] of Object.entries(pages))
    for (const [way, golive] of Object.entries(ways)) {
      // Two edits straight in Main, one after the other, are one change.
      if (page !== 'taken down' && way === 'straight in Main') continue
      test(`a page ${page}, published ${way}, is published where the change is taken`, async () => {
        const source = await site()
        const earlier = await begin(source)
        const change = await golive(source)
        await source.close()

        const target = await holding(earlier)
        expect((await states(target)).all).toBe(
          page === 'live with a newer draft' ? 'Published' : 'Draft',
        )
        const taken = await stagedAndMerged(target, change)
        // The draft it publishes is this site's too, so whoever merges it is asked. One taken
        // down has none, and one of a live page stayed where it was made (story 793).
        const asks = page === 'never published'
        expect(taken).toMatchObject({ staged: 200, status: asks ? 409 : 200 })
        const answer = asks ? await taken.merge([FINDING]) : taken
        expect(answer.body).toMatchObject({ ok: true, published: LIVE })
        expect(answer.body.nothingToDo).toBeUndefined()
        expect(await states(target)).toEqual({ all: 'Published' })
        await target.close()

        const atOnce = await holding(earlier)
        const applied = await atOnce.put(change)
        expect(applied.status, await applied.clone().text()).toBe(200)
        expect(await applied.json()).not.toHaveProperty('nothingToDo')
        expect(await states(atOnce)).toEqual({ all: 'Published' })
      }, 60_000)
    }

  test('published there already, nothing is merged, and the answer says so', async () => {
    const source = await site()
    const earlier = await pages['taken down']?.(source)
    const change = (await ways['by a merged workspace']?.(source)) as Bytes
    await source.close()
    const target = await holding(earlier as Bytes[])
    await publish(target)
    const taken = await stagedAndMerged(target, change)
    expect(taken).toMatchObject({
      status: 200,
      body: { published: [], done: [], nothingToDo: true },
    })
    await target.close()

    const atOnce = await holding(earlier as Bytes[])
    await publish(atOnce)
    expect(await (await atOnce.put(change)).json()).toMatchObject({ ok: true, nothingToDo: true })
  }, 60_000)

  for (const page of Object.keys(pages))
    test(`a page ${page} with another draft here is a conflict, and stays as it is`, async () => {
      const source = await site()
      const earlier = (await pages[page]?.(source)) as Bytes[]
      const change = (await ways['by a merged workspace']?.(source)) as Bytes
      await source.close()
      const target = await holding(earlier)
      await save(target, 'Ours')
      const before = await states(target)
      const refused = await target.put(change)
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('was changed here since')
      expect(await states(target)).toEqual(before)
      expect(await target.fieldValue(PAGE, 'title')).toBe('Ours')
    }, 60_000)

  test('without the change that made the page, it is refused, naming that change', async () => {
    const source = await site()
    await pages['taken down']?.(source)
    const change = (await ways['by a merged workspace']?.(source)) as Bytes
    await source.close()
    const target = await site()
    const refused = await target.put(change)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('which this site does not have')
  }, 60_000)

  test('one language published is the one language published there', async () => {
    const source = await site({ files: VARIED })
    await danish(source)
    await make(source, undefined, ['en-US', 'da-DK'])
    const drafted = await newest(source)
    const change = await merged(source, 'Go live', (w) => bringBack(source, w, ['da-DK']))
    const there = await states(source)
    expect(there).toEqual({ 'en-US': 'Draft', 'da-DK': 'Published' })
    await source.close()
    const target = await site({ files: VARIED })
    await danish(target)
    expect((await target.put(drafted)).status).toBe(200)
    expect((await target.put(change)).status).toBe(200)
    expect(await states(target)).toEqual(there)
  }, 60_000)

  test('taken out of the recycle bin by a change, it is a draft in every language there too', async () => {
    const both = async (s: Copy) =>
      act(s, 'PUT', `document/${PAGE}/publish`, {
        publishSchedules: [{ culture: 'en-US' }, { culture: 'da-DK' }],
      })
    const source = await site({ files: VARIED })
    await danish(source)
    await make(source, undefined, ['en-US', 'da-DK'])
    await both(source)
    const made = await newest(source)
    await act(source, 'PUT', `document/${PAGE}/move-to-recycle-bin`, {})
    const back = await merged(source, 'Back', (w) =>
      takenOut(source.h.server.db, 'document', PAGE, null, w),
    )
    const drafts = { 'en-US': 'Draft', 'da-DK': 'Draft' }
    expect(await states(source)).toEqual(drafts)
    await source.close()
    const target = await site({ files: VARIED })
    await danish(target)
    expect((await target.put(made)).status).toBe(200)
    expect(await states(target)).toEqual({ 'en-US': 'Published', 'da-DK': 'Published' })
    await act(target, 'PUT', `document/${PAGE}/move-to-recycle-bin`, {})
    const taken = await target.put(back)
    expect(taken.status, await taken.clone().text()).toBe(200)
    expect(await states(target)).toEqual(drafts)
  }, 60_000)

  test('a page only unpublished is unpublished where the change is taken', async () => {
    const source = await site()
    const earlier = await merged(source, 'Made', (w) => make(source, w))
    const change = await merged(source, 'Take down', (w) => unpublish(source, w))
    await source.close()
    const target = await holding([earlier])
    expect(await stagedAndMerged(target, change)).toMatchObject({
      status: 200,
      body: { published: [{ key: PAGE, name: 'News', published: false, unpublished: true }] },
    })
    expect(await states(target)).toEqual({ all: 'Draft' })
    await target.close()

    const down = await holding([earlier])
    await unpublish(down)
    expect(await stagedAndMerged(down, change)).toMatchObject({
      status: 200,
      body: { published: [], nothingToDo: true },
    })
  }, 60_000)

  test('a change taken from 0.109.0, which does not say it publishes, is told to have done nothing', async () => {
    const source = await site()
    const made = await merged(source, 'Made', (w) => make(source, w))
    await save(source, 'Two')
    const change = (await ways['straight in Main']?.(source)) as Bytes
    await source.close()
    const bundle = JSON.parse(
      new TextDecoder().decode(
        untar(change.bytes as Uint8Array<ArrayBuffer>).get('change.json') as Uint8Array,
      ),
    ) as ChangeBundle
    expect(bundle.pages).toMatchObject([{ publishes: { cultures: null } }])
    // As 0.109.0 made one of a page live with a newer draft, only published by it.
    for (const page of bundle.pages) {
      delete page.publishes
      page.before = structuredClone(page.after)
    }
    const old = packChange(bundle, new Map())
    const target = await holding([made])
    await save(target, 'Two')
    const sent = {
      bytes: old,
      sha: new Bun.CryptoHasher('sha256').update(old).digest('hex'),
    }
    expect(await stagedAndMerged(target, sent)).toMatchObject({
      status: 200,
      body: { published: [], nothingToDo: true },
    })
  }, 60_000)
})

describe(`a change sent to another site brings all of it (${dialectUnderTest}, story 986)`, () => {
  const [ONE, TWO, THREE] = [
    '6b2f1f0e-3c1d-4a8e-9f00-000000000981',
    '6b2f1f0e-3c1d-4a8e-9f00-000000000982',
    '6b2f1f0e-3c1d-4a8e-9f00-000000000983',
  ] as const
  /** A site with Home, One, Two under Home, and Three. */
  async function three(second = false) {
    const s = second ? await siteBeside() : await site()
    await s.page('One', { title: 'One' }, { key: ONE })
    await s.page('Two', { title: 'Two' }, { key: TWO, parent: HOME })
    await s.page('Three', { title: 'Three' }, { key: THREE })
    const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
      const answer = await s.send(
        method,
        `${V1}/${path}`,
        body,
        workspace ? { 'crombolo-workspace': workspace } : {},
      )
      expect(answer.status, `${path}: ${await answer.clone().text()}`).toBeLessThan(300)
    }
    return {
      ...s,
      ok,
      bin: (key: string, kind = 'document') => ok('PUT', `${kind}/${key}/move-to-recycle-bin`, {}),
      move: (key: string, to: string | null, workspace?: string, kind = 'document') =>
        ok('PUT', `${kind}/${key}/move`, { target: to ? { id: to } : null }, workspace),
      /** As a workspace of 0.117.0 took it out of the bin, which nobody can since story 1150. */
      out: (key: string, to: string | null, workspace: string) =>
        takenOut(s.h.server.db, 'document', key, to, workspace),
      restore: (key: string, to: string | null = null) =>
        ok('PUT', `recycle-bin/document/${key}/restore`, { target: to ? { id: to } : null }),
    }
  }
  type Three = Awaited<ReturnType<typeof three>>
  const since = async () => {
    await Bun.sleep(1100)
    const at = new Date().toISOString()
    await Bun.sleep(1100)
    return `changes/since?at=${encodeURIComponent(at)}`
  }
  /** Staged with nothing in its way, then published: what it said of itself. */
  async function arrives(s: Three, bundle: Bytes) {
    const staged = await s.put(bundle, '?stage=true')
    const body = (await staged.json()) as {
      workspace: string
      conflicts: unknown[]
      notes?: Array<{ says: string }>
    }
    expect([staged.status, body.conflicts], JSON.stringify(body)).toEqual([200, []])
    if (body.workspace) await s.merge(body.workspace, ['page-deleted'])
    return (body.notes ?? []).map((n) => n.says)
  }
  const stands = async (s: Three, key: string) => {
    const page = await s.read(key)
    const parent = (await s.h.server.db.q
      .selectFrom('node as n')
      .innerJoin('node as p', 'p.id', 'n.parent_id')
      .select(['p.unique_id as id', 'p.id as at'])
      .where('n.unique_id', '=', key)
      .executeTakeFirst()) as { id: string; at: number } | undefined
    return {
      title: page.values?.find((v) => v.alias === 'title')?.value,
      binned: page.isTrashed,
      under: parent && Number(parent.at) > 0 ? parent.id : null,
    }
  }
  const pagesOf = (bundle: Bytes) =>
    (carried(bundle).pages ?? []).map((p) => [p.key, p.action] as const)

  test('a page taken out of the bin and edited in one workspace arrives edited', async () => {
    const [source, target] = [await three(), await three(true)]
    await source.bin(ONE)
    await target.bin(ONE)
    const w = (await source.opened('Back')).key
    await source.out(ONE, null, w)
    await source.edit(ONE, { title: 'Edited' }, w)
    await source.merge(w)
    expect(await stands(source, ONE)).toMatchObject({ title: 'Edited', binned: false })
    await arrives(target, (await newest(source)).bundle)
    expect(await stands(target, ONE)).toMatchObject({ title: 'Edited', binned: false })
  }, 60_000)

  test('restored by one change and edited by the next, sent back as one, it arrives edited', async () => {
    const [source, target] = [await three(), await three(true)]
    await source.bin(ONE)
    await target.bin(ONE)
    const bundles: Bytes[] = []
    await source.restore(ONE)
    bundles.push((await newest(source)).bundle)
    const w = (await source.opened('Edit')).key
    await source.edit(ONE, { title: 'Edited' }, w)
    await source.merge(w)
    bundles.push((await newest(source)).bundle)
    const { merged } = await promote(target, bundles)
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await stands(target, ONE)).toMatchObject({ title: 'Edited', binned: false })
  }, 60_000)

  test('one this site edited before it was binned here is asked about, not written over', async () => {
    const [source, target] = [await three(), await three(true)]
    await target.edit(ONE, { title: 'Ours' })
    await source.bin(ONE)
    await target.bin(ONE)
    const w = (await source.opened('Back')).key
    await source.out(ONE, null, w)
    await source.edit(ONE, { title: 'Edited' }, w)
    await source.merge(w)
    const staged = await target.put((await newest(source)).bundle, '?stage=true')
    const body = (await staged.json()) as { conflicts: Array<{ says: string }> }
    expect(body.conflicts.map((c) => c.says).join()).toContain('was changed here since')
  }, 60_000)

  test('a page restored in an open workspace is in what is taken of it', async () => {
    const [source, target] = [await three(), await three(true)]
    await source.bin(ONE)
    await target.bin(ONE)
    const w = (await source.opened('Back')).key
    await source.out(ONE, HOME, w)
    const bundle = await source.take(`workspaces/${w}/change`)
    expect(pagesOf(bundle)).toEqual([[ONE, 'update']])
    await arrives(target, bundle)
    expect(await stands(target, ONE)).toEqual({ title: 'One', binned: false, under: HOME })
  }, 60_000)

  test('and restored and edited there, with its edit', async () => {
    const [source, target] = [await three(), await three(true)]
    await source.bin(ONE)
    await target.bin(ONE)
    const w = (await source.opened('Back')).key
    await source.out(ONE, null, w)
    await source.edit(ONE, { title: 'Edited' }, w)
    await arrives(target, await source.take(`workspaces/${w}/change`))
    expect(await stands(target, ONE)).toMatchObject({ title: 'Edited', binned: false })
  }, 60_000)

  for (const [named, top, moved] of [
    ['first', THREE, TWO],
    ['last', TWO, THREE],
  ] as const)
    test(`one moved into what comes out of the bin with its parent goes there too, ${named}`, async () => {
      const [source, target] = [await three(), await three(true)]
      for (const s of [source, target]) {
        await s.move(top, null)
        await s.move(ONE, top)
        await s.bin(top)
      }
      const w = (await source.opened('Back')).key
      await source.out(top, HOME, w)
      await source.move(moved, ONE, w)
      await source.merge(w)
      expect(await stands(source, moved)).toMatchObject({ binned: false, under: ONE })
      await arrives(target, (await newest(source)).bundle)
      expect(await stands(target, top)).toMatchObject({ binned: false, under: HOME })
      expect(await stands(target, moved)).toMatchObject({ binned: false, under: ONE })
    }, 60_000)

  test('since a time: what was deleted, moved and restored', async () => {
    const [source, target] = [await three(), await three(true)]
    await source.bin(THREE)
    await target.bin(THREE)
    const taken = await since()
    await source.bin(ONE)
    await source.move(TWO, null)
    await source.restore(THREE, HOME)
    const bundle = await source.take(taken)
    expect(new Map(pagesOf(bundle))).toEqual(
      new Map([
        [ONE, 'delete'],
        [TWO, 'update'],
        [THREE, 'update'],
      ]),
    )
    expect(await arrives(target, bundle)).toEqual([])
    expect(await stands(target, ONE)).toMatchObject({ binned: true })
    expect(await stands(target, TWO)).toEqual({ title: 'Two', binned: false, under: null })
    expect(await stands(target, THREE)).toEqual({ title: 'Three', binned: false, under: HOME })
  }, 60_000)

  test('since a time: moved by a workspace and edited, and one made and binned again', async () => {
    const [source, target] = [await three(), await three(true)]
    const taken = await since()
    const w = (await source.opened('Tidy')).key
    await source.move(TWO, ONE, w)
    await source.edit(TWO, { title: 'Moved' }, w)
    await source.merge(w)
    const made = await source.page('Brief', { title: 'Brief' })
    await source.bin(made)
    const back = await source.page('Kept', { title: 'Kept' })
    await source.move(back, HOME)
    const bundle = await source.take(taken)
    expect(new Map(pagesOf(bundle))).toEqual(
      new Map([
        [TWO, 'update'],
        [back, 'create'],
      ]),
    )
    await arrives(target, bundle)
    expect(await stands(target, TWO)).toEqual({ title: 'Moved', binned: false, under: ONE })
    expect(await stands(target, back)).toEqual({ title: 'Kept', binned: false, under: HOME })
  }, 60_000)

  test('since a time: moved and moved back, or binned and restored, it is not there', async () => {
    const source = await three()
    const taken = await since()
    await source.move(TWO, ONE)
    await source.move(TWO, HOME)
    expect(pagesOf(await source.take(taken))).toEqual([])
  }, 60_000)

  test('sent back as one: restored and edited, then edited again', async () => {
    const [source, target] = [await three(), await three(true)]
    const theirs = (await source.opened('Theirs')).key
    await source.edit(ONE, { title: 'Theirs' }, theirs)
    await source.merge(theirs)
    const { bundle } = await newest(source)
    await source.bin(ONE)
    await target.bin(ONE)
    const w = (await target.opened('Back')).key
    await target.out(ONE, null, w)
    await target.edit(ONE, { title: 'Ours' }, w)
    await target.merge(w)
    await target.edit(ONE, { title: 'Ours again' })
    const staged = await target.put(bundle, '?stage=true')
    expect(staged.status).toBe(409)
    const { workspace } = (await staged.json()) as { workspace: string }
    const back = await bytesOf(await target.send('POST', `${WORKSPACES}/${workspace}/send-back`))
    expect(carried(back).pages).toMatchObject([{ key: ONE, action: 'update', restored: true }])
    const there = (await (await source.put(back, '?stage=true')).json()) as {
      workspace: string
      conflicts: Array<{ says: string }>
    }
    expect(there.conflicts.map((c) => c.says).join()).toContain('was changed here since')
    expect(await source.fieldValue(ONE, 'title', there.workspace)).toBe('Ours again')
  }, 60_000)

  test('since a time: what was deleted for good', async () => {
    const [source, target] = [await three(), await three(true)]
    const taken = await since()
    await source.bin(THREE)
    await source.ok('DELETE', `recycle-bin/document/${THREE}`)
    const bundle = await source.take(taken)
    expect(pagesOf(bundle)).toEqual([[THREE, 'delete']])
    await arrives(target, bundle)
    expect(await stands(target, THREE)).toMatchObject({ binned: true })
  }, 60_000)

  test('since a time: put in order, taken down and given a time', async () => {
    const [source, target] = [await three(), await three(true)]
    const taken = await since()
    await source.ok('PUT', 'document/sort', {
      parent: null,
      sorting: [THREE, ONE, HOME].map((id, sortOrder) => ({ id, sortOrder })),
    })
    await source.ok('PUT', `document/${ONE}/unpublish`, { cultures: null })
    await source.ok('PUT', `document/${THREE}/publish`, {
      publishSchedules: [
        { culture: null, schedule: { publishTime: null, unpublishTime: '2031-05-01T09:00:00Z' } },
      ],
    })
    await arrives(target, await source.take(taken))
    const order = async (s: Three) =>
      (
        (await (await s.send('GET', `${V1}/tree/document/root?take=10`)).json()) as {
          items: Array<{ id: string }>
        }
      ).items.map((i) => i.id)
    expect(await order(target)).toEqual([THREE, ONE, HOME])
    const state = async (key: string) =>
      (
        (await target.read(key)) as unknown as {
          variants: Array<{ state: string; scheduledUnpublishDate: string | null }>
        }
      ).variants[0]
    expect((await state(ONE))?.state).toBe('Draft')
    expect((await state(THREE))?.scheduledUnpublishDate).toMatch(/^2031-05-01T09/)
  }, 60_000)

  test('since a time: media moved to the bin goes, and media moved elsewhere is named', async () => {
    const [source, target] = [await three(), await three(true)]
    const [gone, moved] = [await source.image('Gone'), await source.image('Moved')]
    const folder = crypto.randomUUID()
    await source.ok('POST', 'media', {
      id: folder,
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Album' }],
    })
    const taken = await since()
    await source.bin(gone.key, 'media')
    await source.move(moved.key, folder, undefined, 'media')
    const bundle = await source.take(taken)
    expect(pagesOf(bundle)).toEqual([[gone.key, 'delete']])
    expect(carried(bundle).leftOut?.join()).toContain('"Moved"')
    const checked = (await (await target.put(bundle, '?check=true')).json()) as {
      notes?: Array<{ says: string }>
    }
    expect(checked.notes?.map((n) => n.says).join()).toContain('"Moved"')
  }, 60_000)

  test('what an earlier release took since a time is said to hold no moves and no deletions', async () => {
    const [source, target] = [await three(), await three(true)]
    const taken = await since()
    await source.edit(ONE, { title: 'Edited' })
    const bundle = await source.take(taken)
    const json = untar(bundle.bytes as Uint8Array<ArrayBuffer>).get('change.json')
    const { places: _, ...change } = JSON.parse(new TextDecoder().decode(json)) as ChangeBundle & {
      places?: true
    }
    const bytes = packChange(change as ChangeBundle, new Map())
    const sha = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
    expect((await arrives(target, { bytes, sha })).join()).toContain('moved or deleted')
  }, 60_000)
})

describe(`what was done to one item, on the other site (${dialectUnderTest}, stories 1043 and 1045)`, () => {
  const [ITEM, INTO] = [
    '6b2f1f0e-3c1d-4a8e-9f00-000000001043',
    '6b2f1f0e-3c1d-4a8e-9f00-000000001044',
  ] as const
  const NOTE = {
    'components/content-types/note.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const note = blockType({
  name: 'Note',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  }
  type Kind = 'document' | 'element' | 'media'
  /** A site with an item live at the top, and somewhere for it to go. */
  async function begun(kind: Kind, make: typeof site) {
    const s = await make({ files: NOTE })
    const ok = async (method: string, path: string, body: unknown, workspace?: string) => {
      const inside = workspace ? { 'crombolo-workspace': workspace } : {}
      const answer = await s.send(method, `${V1}/${kind}/${path}`, body, inside)
      expect(answer.status, `${path}: ${await answer.clone().text()}`).toBeLessThan(300)
    }
    if (kind === 'document') {
      await s.send('POST', `${V1}/member-group`, { name: 'Trade only' })
      await s.page('Item', { title: 'Item' }, { key: ITEM })
      await s.page('Into', { title: 'Into' }, { key: INTO })
    } else if (kind === 'media')
      for (const [id, name] of [
        [ITEM, 'Item'],
        [INTO, 'Into'],
      ])
        await ok('POST', '', {
          id,
          mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
          parent: null,
          values: [],
          variants: [{ culture: null, segment: null, name }],
        })
    else {
      const type = await new ContentTypeRepository(s.h.server.db).byAlias('note')
      await ok('POST', 'folder', { id: INTO, name: 'Into', parent: null })
      await ok('POST', '', {
        id: ITEM,
        documentType: { id: type?.key },
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'Item' }],
        variants: [{ culture: null, segment: null, name: 'Item' }],
      })
      await ok('PUT', `${ITEM}/publish`, { publishSchedules: [{ culture: null }] })
    }
    const read = async (workspace?: string) => {
      const headers = workspace ? { 'crombolo-workspace': workspace } : undefined
      const found = await s.h.call(`${V1}/${kind}/${ITEM}`, { headers })
      return (await found.json()) as { variants: Array<{ name: string; state: string }> }
    }
    const stands = async () => {
      const node = await s.h.server.db.q
        .selectFrom('node as n')
        .innerJoin('node as p', 'p.id', 'n.parent_id')
        .select(['p.unique_id as id'])
        .where('n.unique_id', '=', ITEM)
        .executeTakeFirst()
      const [variant] = (await read()).variants
      return { name: variant?.name, state: variant?.state, inside: node?.id === INTO }
    }
    const isBinned = async () =>
      (await new NodeRepository(s.h.server.db).byKey(ITEM))?.trashed === true
    return {
      ...s,
      stands,
      isBinned,
      bin: (w?: string) => ok('PUT', `${ITEM}/move-to-recycle-bin`, undefined, w),
      binInto: () =>
        ok('PUT', `${kind === 'element' ? 'folder/' : ''}${INTO}/move-to-recycle-bin`, undefined),
      restore: async () => {
        const path = `${V1}/recycle-bin/${kind}/${ITEM}/restore`
        const back = await s.send('PUT', path, { target: null })
        expect(back.status, await back.clone().text()).toBe(200)
      },
      move: (w: string) => ok('PUT', `${ITEM}/move`, { target: { id: INTO } }, w),
      unpublish: (w: string) => ok('PUT', `${ITEM}/unpublish`, { cultures: null }, w),
      remove: (w: string) => ok('DELETE', ITEM, undefined, w),
      restrict: (w: string) =>
        ok(
          'POST',
          `${ITEM}/public-access`,
          {
            memberUserNames: [],
            memberGroupNames: ['Trade only'],
            loginDocument: { id: HOME },
            errorDocument: { id: HOME },
          },
          w,
        ),
      rename: async (w?: string) => {
        const item = await read(w)
        const variants = item.variants.map((v) => ({ ...v, name: 'Renamed' }))
        await ok('PUT', ITEM, { ...item, variants }, w)
      },
    }
  }

  for (const kind of ['document', 'element'] as const)
    for (const does of [
      ['move', 'unpublish'],
      ['unpublish', 'move'],
      ['rename', 'move', 'unpublish'],
    ] as const)
      test(`${kind}: ${does.join(', then ')}, it is moved and down on the other site too`, async () => {
        const source = await begun(kind, site)
        const target = await begun(kind, siteBeside)
        const { key } = await source.opened('Away')
        for (const each of does) await source[each](key)
        await source.merge(key)
        const there = {
          name: (does as readonly string[]).includes('rename') ? 'Renamed' : 'Item',
          state: 'Draft',
          inside: true,
        }
        expect(await source.stands()).toEqual(there)

        const staged = await target.put((await newest(source)).bundle, '?stage=true')
        const said = (await staged.json()) as { workspace: string; conflicts: unknown[] }
        expect([staged.status, said.conflicts], JSON.stringify(said)).toEqual([200, []])
        await target.merge(said.workspace)
        expect(await target.stands()).toEqual(there)
      }, 60_000)

  test('document: renamed, moved, put in order, given a rule and taken down, it is all so there too', async () => {
    const sites = [await begun('document', site), await begun('document', siteBeside)] as const
    const [source] = sites
    const [A, B] = ['6b2f1f0e-3c1d-4a8e-9f00-000000001046', '6b2f1f0e-3c1d-4a8e-9f00-000000001047']
    for (const s of sites)
      for (const key of [A, B]) await s.page('Below', { title: key }, { key, parent: ITEM })
    const { key } = await source.opened('Away')
    for (const does of ['rename', 'move', 'restrict'] as const) await source[does](key)
    const sorted = await source.send(
      'PUT',
      `${V1}/document/sort`,
      { parent: { id: ITEM }, sorting: [B, A].map((id, sortOrder) => ({ id, sortOrder })) },
      { 'crombolo-workspace': key },
    )
    expect(sorted.status, await sorted.clone().text()).toBeLessThan(300)
    await source.unpublish(key)
    await source.merge(key)
    await taken(sites)
    for (const s of sites) {
      expect(await s.stands()).toEqual({ name: 'Renamed', state: 'Draft', inside: true })
      const rule = await s.send('GET', `${V1}/document/${ITEM}/public-access`)
      expect(await rule.text()).toContain('Trade only')
      const nodes = new NodeRepository(s.h.server.db)
      const [first, second] = [await nodes.byKey(B), await nodes.byKey(A)]
      expect(Number(first?.sortOrder)).toBeLessThan(Number(second?.sortOrder))
    }
  }, 60_000)

  test('published before 0.117.0, which kept its place twice, it is moved and down there too', async () => {
    const source = await begun('document', site)
    const target = await begun('document', siteBeside)
    const { key } = await source.opened('Away')
    await source.move(key)
    await source.unpublish(key)
    await source.merge(key)
    const { db } = source.h.server
    const { id } = await newest(source)
    const path = `places/${ITEM}`
    await db.q.deleteFrom('change_item').where('path', '=', path).execute()
    const place = (before: object) => ({
      path,
      kind: 'page',
      class: 'none',
      before: JSON.stringify(before),
      after: JSON.stringify({ parentKey: INTO, published: false }),
    })
    await new ChangeRepository(db).items(id, [
      place({ parentKey: INTO, published: true }),
      place({ parentKey: null, published: false }),
    ])
    await taken([source, target])
    expect(await target.stands()).toEqual({ name: 'Item', state: 'Draft', inside: true })
  }, 60_000)

  test('undone where it was made, it is back where it was, and live', async () => {
    const s = await begun('document', site)
    const { key } = await s.opened('Away')
    await s.move(key)
    await s.unpublish(key)
    await s.merge(key)
    const [change] = await s.changes()
    const undone = await s.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${change?.id}/revert`,
      {},
    )
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await s.stands()).toEqual({ name: 'Item', state: 'Published', inside: false })
  }, 60_000)

  /** The newest change of one, staged and published on the other: what the staging said. */
  async function taken(
    [source, target]: readonly Awaited<ReturnType<typeof begun>>[],
    accept: string[] = [],
    bundle?: Bytes,
  ) {
    const sent = bundle ?? (await newest(source as Site)).bundle
    const staged = await target?.put(sent, '?stage=true')
    const said = (await staged?.json()) as {
      workspace: string
      conflicts: unknown[]
      notes?: Array<{ says: string }>
    }
    expect([staged?.status, said.conflicts], JSON.stringify(said)).toEqual([200, []])
    await target?.merge(said.workspace, accept)
    return (said.notes ?? []).map((n) => n.says).join()
  }

  for (const kind of ['document', 'element', 'media'] as const) {
    test(`${kind}: edited in the bin, it stays in the bin on the other site, edited`, async () => {
      const sites = [await begun(kind, site), await begun(kind, siteBeside)] as const
      const [source, target] = sites
      const [first, second] = [await source.opened('Bin'), await source.opened('Rename')]
      await source.rename(second.key)
      await source.bin(first.key)
      await source.merge(first.key, ['page-deleted'])
      await taken(sites, ['page-deleted'])
      expect(await target.isBinned()).toBe(true)
      await source.merge(second.key, ['in-recycle-bin'])
      expect(await taken(sites, ['in-recycle-bin'])).toContain(
        'is in the recycle bin here, and stays there',
      )
      for (const s of sites)
        expect([await s.isBinned(), (await s.stands()).name]).toEqual([true, 'Renamed'])
    }, 60_000)

    test(`${kind}: in the bin on the other site alone, an edit takes it out (story 430)`, async () => {
      const sites = [await begun(kind, site), await begun(kind, siteBeside)] as const
      const [source, target] = sites
      await target.bin()
      const { key } = await source.opened('Rename')
      await source.rename(key)
      await source.merge(key)
      await taken(sites, ['publishes-shared-draft'])
      expect([await target.isBinned(), await target.stands()]).toEqual([
        false,
        await source.stands(),
      ])
    }, 60_000)

    const inIt = async (s: Awaited<ReturnType<typeof begun>>) => {
      const { key } = await s.opened('In it')
      await s.move(key)
      await s.merge(key)
    }
    for (const [how, take] of [
      ['published', undefined],
      ['in an open workspace', (_: string, w: string) => `workspaces/${w}/change`],
      ['since a time', (at: string) => `changes/since?at=${encodeURIComponent(at)}`],
    ] as const)
      test(`${kind}: edited in the bin with what it is in, ${how}, it stays there`, async () => {
        const sites = [await begun(kind, site), await begun(kind, siteBeside)] as const
        const [source, target] = sites
        for (const s of sites) await inIt(s)
        const { key } = await source.opened('Rename')
        await source.rename(key)
        for (const s of sites) await s.binInto()
        await Bun.sleep(1100)
        const at = new Date().toISOString()
        await Bun.sleep(1100)
        if (how !== 'in an open workspace') await source.merge(key, ['in-recycle-bin'])
        const bundle = take ? await source.take(take(at, key)) : (await newest(source)).bundle
        const holds = carried(bundle).pages?.map((p) => p.key) ?? []
        // Story 986: edits since a time leave out what is in the bin.
        if (how === 'since a time') return expect(holds).not.toContain(ITEM)
        expect(holds).toContain(ITEM)
        expect(await taken(sites, ['in-recycle-bin'], bundle)).toContain('in the recycle bin here')
        expect([await target.isBinned(), (await target.stands()).name]).toEqual([true, 'Renamed'])
      }, 60_000)

    test(`${kind}: out of the bin since the change, it is still carried as in it`, async () => {
      const s = await begun(kind, site)
      const { key } = await s.opened('Rename')
      await s.rename(key)
      await s.bin()
      await s.merge(key, ['in-recycle-bin'])
      const { id } = await newest(s)
      await s.restore()
      expect(await s.isBinned()).toBe(false)
      const bundle = await s.take(`changes/${id}/bundle`)
      expect(carried(bundle).pages?.find((p) => p.key === ITEM)).toHaveProperty('binned', true)
    }, 60_000)

    test(`${kind}: put in the bin since the change, it is carried as the change left it`, async () => {
      const sites = [await begun(kind, site), await begun(kind, siteBeside)] as const
      const [source, target] = sites
      const { key } = await source.opened('Rename')
      await source.rename(key)
      await source.merge(key)
      const { id, bundle } = await newest(source)
      for (const s of sites) await s.bin()
      const again = await source.take(`changes/${id}/bundle`)
      for (const each of [bundle, again])
        expect(carried(each).pages?.find((p) => p.key === ITEM)).not.toHaveProperty('binned')
      await taken(sites, ['publishes-shared-draft'], again)
      expect(await target.isBinned()).toBe(false)
    }, 60_000)
  }

  // Media and Library items saved in Main are no change of their own, so none carries them.
  test('document: edited in the bin by 0.117.0, it stays in the bin on the other site, edited', async () => {
    const sites = [await begun('document', site), await begun('document', siteBeside)] as const
    const [source, target] = sites
    const { key } = await source.opened('Bin')
    await source.bin(key)
    await source.merge(key, ['page-deleted'])
    await taken(sites, ['page-deleted'])
    const later = (await source.opened('Later')).key
    await changedInTheBin(source.h.server.db, 'document', ITEM, 'Renamed', later)
    await source.merge(later, ['in-recycle-bin'])
    await taken(sites, ['in-recycle-bin'])
    expect([await target.isBinned(), (await target.stands()).name]).toEqual([true, 'Renamed'])
  }, 60_000)

  test('media: its file replaced in the bin, it stays there with the new one', async () => {
    const [source, target] = [await site(), await siteBeside()]
    const { key: made } = await source.opened('Make')
    const { key } = await source.image('Tree', made)
    await source.merge(made)
    const first = await target.put((await newest(source)).bundle, '?accept=file-added')
    expect(first.status, await first.clone().text()).toBe(200)
    const w = (await source.opened('Replace')).key
    const form = new FormData()
    const id = crypto.randomUUID()
    const data = new Uint8Array(36).fill(90)
    const png = encodePng({ width: 3, height: 3, data }) as Uint8Array<ArrayBuffer>
    form.set('Id', id)
    form.set('File', new File([png], 'Tree.png'))
    const sent = await source.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
    expect(sent.status).toBe(201)
    const inside = { 'crombolo-workspace': w }
    const was = (await (await source.h.call(`${V1}/media/${key}`, { headers: inside })).json()) as {
      values: Array<{ alias: string }>
    }
    const value = { src: '', temporaryFileId: id, crops: [], focalPoint: null }
    const values = was.values.map((v) => (v.alias === 'umbracoFile' ? { ...v, value } : v))
    const put = await source.send('PUT', `${V1}/media/${key}`, { ...was, values }, inside)
    expect(put.status, await put.clone().text()).toBeLessThan(300)
    for (const s of [source, target]) {
      const { key: bin } = await s.opened('Bin')
      const path = `${V1}/media/${key}/move-to-recycle-bin`
      const gone = await s.send('PUT', path, undefined, { 'crombolo-workspace': bin })
      expect(gone.status).toBeLessThan(300)
      await s.merge(bin, ['page-deleted'])
    }
    await source.merge(w, ['in-recycle-bin'])
    const arrived = await target.put((await newest(source)).bundle, '?accept=in-recycle-bin')
    expect(arrived.status, await arrived.clone().text()).toBe(200)
    const there = (await (await target.h.call(`${V1}/media/${key}`)).json()) as {
      isTrashed: boolean
      values: Array<{ alias: string; value: unknown }>
    }
    expect(there.isTrashed).toBe(true)
    expect(Number(there.values.find((v) => v.alias === 'umbracoWidth')?.value)).toBe(3)
  }, 60_000)

  const BEFORE = {
    document: ['rename', 'move', 'unpublish', 'restrict'],
    element: ['rename', 'move', 'unpublish'],
    media: ['rename', 'move'],
  } as const
  for (const kind of ['document', 'element', 'media'] as const)
    for (const first of BEFORE[kind])
      test(`${kind}: ${first}, then deleted in the same workspace, it is deleted there too (story 1040)`, async () => {
        const sites = [await begun(kind, site), await begun(kind, siteBeside)] as const
        const [source, target] = sites
        const stood = await target.stands()
        const { key } = await source.opened('Delete')
        await source[first](key)
        await source.remove(key)
        const still = await source.take(`workspaces/${key}/change`)
        await source.merge(key, ['page-deleted'])
        const { bundle } = await newest(source)
        for (const each of [still, bundle]) {
          const its = carried(each).pages?.filter((p) => p.key === ITEM) as unknown as Array<{
            action: string
            before: { name: string }
          }>
          expect(its.map((p) => [p.action, p.before.name])).toEqual([['delete', 'Item']])
          const staged = await target.put(each, '?check=true')
          expect(staged.status, await staged.clone().text()).toBe(200)
        }
        await taken(sites, ['page-deleted'], bundle)
        expect(await target.isBinned()).toBe(true)
        const undone = await target.send(
          'POST',
          `${BACKOFFICE}/crombolo/api/changes/${(await newest(target)).id}/revert`,
          {},
        )
        expect(undone.status, await undone.clone().text()).toBe(200)
        expect(await target.stands()).toEqual(stood)
      }, 60_000)

  for (const kind of ['document', 'element', 'media'] as const)
    test(`${kind}: renamed and deleted, one changed on the other site since is a conflict (story 1040)`, async () => {
      const [source, target] = [await begun(kind, site), await begun(kind, siteBeside)]
      const theirs = await target.opened('Theirs')
      await target.rename(theirs.key)
      await target.merge(theirs.key)
      const { key } = await source.opened('Delete')
      await source.rename(key)
      await source.remove(key)
      await source.merge(key, ['page-deleted'])
      const staged = await target.put((await newest(source)).bundle, '?stage=true')
      expect(staged.status).toBe(409)
      expect(await staged.text()).toContain('was changed here since, so it is not deleted')
    }, 60_000)
})

describe(`an item in two languages, on the other site (${dialectUnderTest}, stories 1043 and 1044)`, () => {
  const [ITEM, INTO] = [
    '6b2f1f0e-3c1d-4a8e-9f00-000000010441',
    '6b2f1f0e-3c1d-4a8e-9f00-000000010442',
  ] as const
  const [EN, DA] = ['en-US', 'da-DK'] as const
  const typed = (
    of: string,
    more: string,
  ) => `import { ${of}, textstring } from '@crombolo/crombolo/schema'

export const varied = ${of}({
  name: 'Varied',
  ${more}
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`
  const FILES = {
    document: {
      'components/content-types/varied.type.ts': typed(
        'pageType',
        'allowAtRoot: true,\n  get allowChildren() {\n    return [varied]\n  },',
      ),
      'components/content-types/varied.tsx': 'export default () => <main />\n',
    },
    element: {
      'components/content-types/varied.type.ts': typed('blockType', 'allowInLibrary: true,'),
    },
    media: {
      'components/media-types/varied.type.ts': typed(
        'mediaType',
        'allowAtRoot: true,\n  get allowChildren() {\n    return [varied]\n  },',
      ),
    },
  }
  type Kind = keyof typeof FILES
  /** `other`: its languages the other way round; `main`, its default; `danish`, a name in Danish. */
  type Set = { other?: boolean; main?: string; danish?: (name: string) => string }
  type Site = Awaited<ReturnType<typeof site>>
  type Read = {
    values: Array<{ alias: string; culture: string | null; value: unknown }>
    variants: Array<{ culture: string | null; name: string; state?: string }>
  }
  const TYPE = { document: 'documentType', element: 'documentType', media: 'mediaType' } as const

  /**
   * The two languages under each other's ids, as a site that made them the other way round has
   * them, so that a database reads them in the other order.
   */
  const swapped = async (s: Site) => {
    const { db } = s.h.server
    const rows = await db.q
      .selectFrom('language')
      .select(['id', 'iso_code', 'culture_name', 'is_default'])
      .execute()
    const [en, da] = [EN, DA].map((iso) => rows.find((row) => row.iso_code === iso))
    if (!en || !da) throw new Error('The site has not got both languages.')
    const set = (id: number, { id: _, ...values }: Partial<typeof en>) =>
      db.q.updateTable('language').set(values).where('id', '=', id).execute()
    await set(en.id, { iso_code: 'xx' })
    await set(da.id, en)
    await set(en.id, da)
    s.h.server.cache.invalidate()
  }

  async function begun(
    kind: Kind,
    make: typeof site,
    { other = false, main = EN, danish = (name: string) => name }: Set = {},
  ) {
    const s = await make({ files: FILES[kind] as Record<string, string> })
    const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
      const inside: Record<string, string> = workspace ? { 'crombolo-workspace': workspace } : {}
      const answer = await s.send(method, `${V1}/${path}`, body, inside)
      expect(answer.status, `${path}: ${await answer.clone().text()}`).toBeLessThan(300)
    }
    const language = (isoCode: string, name: string, isDefault: boolean) => ({
      isoCode,
      name,
      isDefault,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    await ok('POST', 'language', language(DA, 'Danish', false))
    await ok('PUT', `language/${EN}`, language(EN, 'English', true))
    if (main === DA) await ok('PUT', `language/${DA}`, language(DA, 'Danish', true))
    if (other) await swapped(s)
    const type = await s.h.server.db.q
      .selectFrom('content_type as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      .select('n.unique_id as key')
      .where('t.alias', '=', 'varied')
      .executeTakeFirstOrThrow()
    const item = (id: string, name: string) => ({
      id,
      [TYPE[kind]]: { id: type.key },
      parent: null,
      values: [EN, DA].map((culture) => ({ alias: 'title', culture, segment: null, value: name })),
      variants: [EN, DA].map((culture) => ({
        culture,
        segment: null,
        name: culture === DA ? danish(name) : name,
      })),
    })
    const publishSchedules = [{ culture: EN }, { culture: DA }]
    await ok('POST', kind, item(ITEM, 'Item'))
    if (kind === 'element')
      await ok('POST', 'element/folder', { id: INTO, name: 'Into', parent: null })
    else await ok('POST', kind, item(INTO, 'Into'))
    if (kind !== 'media') await ok('PUT', `${kind}/${ITEM}/publish`, { publishSchedules })
    if (kind === 'document') await ok('PUT', `document/${INTO}/publish`, { publishSchedules })
    const read = async (workspace?: string) => {
      const headers = workspace ? { 'crombolo-workspace': workspace } : undefined
      const found = await s.h.call(`${V1}/${kind}/${ITEM}`, { headers })
      return (await found.json()) as Read
    }
    /** Its text and standing in each language. */
    const stands = async () => {
      const { values, variants } = await read()
      return Object.fromEntries(
        variants.map(({ culture, name, state }) => [
          culture,
          [name, values.find((v) => v.alias === 'title' && v.culture === culture)?.value, state],
        ]),
      )
    }
    const node = () => new NodeRepository(s.h.server.db).byKey(ITEM)
    return {
      ...s,
      kind,
      stands,
      isBinned: async () => (await node())?.trashed === true,
      isInside: async () =>
        (await node())?.parentId === (await new NodeRepository(s.h.server.db).byKey(INTO))?.id,
      move: (w: string) => ok('PUT', `${kind}/${ITEM}/move`, { target: { id: INTO } }, w),
      unpublish: (cultures: string[] | null, w: string) =>
        ok('PUT', `${kind}/${ITEM}/unpublish`, { cultures }, w),
      publishAll: () => ok('PUT', `${kind}/${ITEM}/publish`, { publishSchedules }),
      write: async (culture: string, value: string, w?: string) => {
        const was = await read(w)
        const values = was.values.map((v) =>
          v.alias === 'title' && v.culture === culture ? { ...v, value } : v,
        )
        await ok('PUT', `${kind}/${ITEM}`, { ...was, values }, w)
      },
      rename: async (culture: string, name: string, w?: string) => {
        const was = await read(w)
        const variants = was.variants.map((v) => (v.culture === culture ? { ...v, name } : v))
        await ok('PUT', `${kind}/${ITEM}`, { ...was, variants }, w)
      },
      delete: (w: string) => ok('DELETE', `${kind}/${ITEM}`, undefined, w),
      bin: (w: string) => ok('PUT', `${kind}/${ITEM}/move-to-recycle-bin`, undefined, w),
    }
  }
  type Begun = Awaited<ReturnType<typeof begun>>
  const both = async (kind: Kind) =>
    [await begun(kind, site), await begun(kind, siteBeside)] as const

  /** Done in a workspace on the first site, published, and staged on the second. */
  async function staged(
    [source, target]: readonly [Begun, Begun],
    name: string,
    work: (w: string) => Promise<unknown>,
    accept: string[] = [],
  ) {
    const { key } = await source.opened(name)
    await work(key)
    await source.merge(key, accept)
    const answer = await target.put((await newest(source)).bundle, '?stage=true')
    return {
      status: answer.status,
      ...((await answer.json()) as {
        workspace: string
        conflicts: Array<{ says: string }>
        notes?: Array<{ says: string }>
      }),
    }
  }
  async function carry(
    sites: readonly [Begun, Begun],
    name: string,
    work: (w: string) => Promise<unknown>,
    accept: string[] = [],
  ) {
    const said = await staged(sites, name, work, accept)
    expect([said.status, said.conflicts]).toEqual([200, []])
    await sites[1].merge(said.workspace, accept)
    return (said.notes ?? []).map((n) => n.says).join()
  }
  const alike = async ([source, target]: readonly [Begun, Begun]) =>
    expect(await target.stands()).toEqual(await source.stands())
  const DELETED = ['page-deleted']

  for (const kind of ['document', 'element'] as const) {
    for (const [how, cultures] of [
      ['one language', [DA]],
      ['all', null],
    ] as const)
      test(`${kind}: moved, edited and taken down in ${how}, it is on the other site too`, async () => {
        const sites = await both(kind)
        await carry(sites, 'Away', async (w) => {
          await sites[0].move(w)
          await sites[0].write(DA, 'Ny', w)
          await sites[0].unpublish(cultures ? [...cultures] : null, w)
        })
        await alike(sites)
        expect(await sites[1].isInside()).toBe(true)
        expect((await sites[1].stands())[DA]).toEqual(['Item', 'Ny', 'Draft'])
      }, 60_000)

    test(`${kind}: a value in a language not published arrives, not published, and it is then deleted`, async () => {
      const sites = await both(kind)
      await carry(sites, 'Down', (w) => sites[0].unpublish([DA], w))
      const says = await carry(sites, 'Write', (w) => sites[0].write(DA, 'Kladde', w))
      expect(says).toBe('')
      expect((await sites[1].stands())[DA]).toEqual(['Item', 'Kladde', 'Draft'])
      await alike(sites)
      await carry(sites, 'Delete', (w) => sites[0].delete(w), DELETED)
      expect(await sites[1].isBinned()).toBe(true)
    }, 60_000)

    test(`${kind}: one whose draft an earlier release left out is deleted`, async () => {
      const sites = await both(kind)
      const [source, target] = sites
      await carry(sites, 'Start', (w) => source.write(DA, 'Dansk', w))
      await carry(sites, 'Down', (w) => source.unpublish([DA], w))
      const { key } = await source.opened('Write')
      await source.write(DA, 'Kladde', key)
      await source.merge(key)
      const { key: change, name } = await newest(source)
      const changes = new ChangeRepository(target.h.server.db)
      const run = (await target.changes())[0] as { id: string }
      await changes.applied({ key: change, name }, run.id)
      await carry(sites, 'Delete', (w) => source.delete(w), DELETED)
      expect(await target.isBinned()).toBe(true)
    }, 60_000)

    test(`${kind}: a draft written on the other site is a conflict, named`, async () => {
      const sites = await both(kind)
      await carry(sites, 'Start', (w) => sites[0].write(DA, 'Dansk', w))
      await carry(sites, 'Down', (w) => sites[0].unpublish([DA], w))
      await sites[1].write(DA, 'Her')
      const said = await staged(sites, 'Delete', (w) => sites[0].delete(w), DELETED)
      expect(said.status).toBe(409)
      expect(said.conflicts.map((c) => c.says).join()).toContain('"Item" was changed here since')
    }, 60_000)
  }

  test('what is live here and has a newer draft there is left, and said', async () => {
    const [source, target] = await both('document')
    await source.write(EN, 'Not yet')
    const answer = await target.put((await newest(source)).bundle, '?stage=true')
    expect(await answer.text()).toContain('was not live as it is here where it came from')
  }, 60_000)

  test('a change that does nothing of what it holds is not recorded as applied, and says so', async () => {
    const [source, target] = await both('document')
    await source.write(EN, 'Not yet')
    const { key, bundle } = await newest(source)
    const held = async () =>
      (await new ChangeRepository(target.h.server.db).held([key])).has(normaliseUuid(key))
    const answer = await target.put(bundle, '?stage=true')
    const said = (await answer.json()) as { workspace: string; notes: Array<{ says: string }> }
    expect(said.notes.map((n) => n.says).join()).toContain('so it is not counted as applied')
    await target.merge(said.workspace)
    expect(await held()).toBe(false)
    const applied = await target.put(bundle)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await applied.text()).toContain('so it is not counted as applied')
    expect(await held()).toBe(false)
    expect((await target.stands())[EN]).toEqual(['Item', 'Item', 'Published'])
  }, 60_000)

  for (const kind of ['document', 'element', 'media'] as const)
    test(`${kind}: a language written in the bin, it stays there with it (story 1045)`, async () => {
      const sites = await both(kind)
      const { key } = await sites[0].opened('Write')
      await sites[0].write(DA, 'Ny', key)
      await carry(sites, 'Bin', (w) => sites[0].bin(w), DELETED)
      await sites[0].merge(key, ['in-recycle-bin'])
      const sent = await sites[1].put((await newest(sites[0])).bundle, '?accept=in-recycle-bin')
      expect(sent.status, await sent.clone().text()).toBe(200)
      expect(await sites[1].isBinned()).toBe(true)
      await alike(sites)
    }, 60_000)

  test('media: a value in a language arrives, and it is then deleted', async () => {
    const sites = await both('media')
    await carry(sites, 'Write', (w) => sites[0].write(DA, 'Billede', w))
    await alike(sites)
    await carry(sites, 'Delete', (w) => sites[0].delete(w), DELETED)
    expect(await sites[1].isBinned()).toBe(true)
  }, 60_000)

  const danish = (name: string) => `${name} på dansk`
  /** The second site's languages the other way round, or the first's. */
  const ORDERS = { 'the other site': [false, true], 'the first site': [true, false] } as const
  const named = async (kind: Kind, [first, second]: readonly [boolean, boolean]) =>
    [
      await begun(kind, site, { other: first, danish }),
      await begun(kind, siteBeside, { other: second, danish }),
    ] as const

  for (const kind of ['document', 'element', 'media'] as const)
    for (const [where, order] of Object.entries(ORDERS)) {
      const test48 = (says: string, run: () => Promise<void>) =>
        test(
          `${kind}: ${says}, the languages the other way round on ${where} (story 1048)`,
          run,
          60_000,
        )

      for (const does of ['bin', 'delete'] as const)
        test48(`${does === 'bin' ? 'binned' : 'deleted'}, unchanged there, it goes`, async () => {
          const sites = await named(kind, order)
          await carry(sites, 'Away', (w) => sites[0][does](w), DELETED)
          expect(await sites[1].isBinned()).toBe(true)
        })

      for (const culture of [EN, DA])
        test48(`renamed there in ${culture}, its deletion is refused, naming it`, async () => {
          const sites = await named(kind, order)
          await sites[1].rename(culture, 'Hers')
          const said = await staged(sites, 'Away', (w) => sites[0].bin(w), DELETED)
          expect(said.status).toBe(409)
          expect(said.conflicts.map((c) => c.says)).toContain(
            '"Away": "Item" was changed here since, so it is not deleted.',
          )
        })

      test48('edited and renamed in one language, it meets no conflict', async () => {
        const sites = await named(kind, order)
        await carry(sites, 'Edit', async (w) => {
          await sites[0].write(DA, 'Ny', w)
          await sites[0].rename(DA, 'Nyt navn', w)
        })
        await alike(sites)
        await carry(sites, 'Again', (w) => sites[0].rename(EN, 'New name', w))
        await alike(sites)
      })

      test48('renamed since a time, it meets no conflict', async () => {
        const sites = await named(kind, order)
        await Bun.sleep(1100)
        const at = encodeURIComponent(new Date().toISOString())
        await Bun.sleep(1100)
        const { key } = await sites[0].opened('Rename')
        await sites[0].rename(EN, 'New name', key)
        await sites[0].merge(key)
        const answer = await sites[1].put(
          await sites[0].take(`changes/since?at=${at}`),
          '?stage=true',
        )
        const said = (await answer.json()) as { workspace: string; conflicts: unknown[] }
        expect([answer.status, said.conflicts], JSON.stringify(said)).toEqual([200, []])
        await sites[1].merge(said.workspace, ['publishes-shared-draft'])
        await alike(sites)
      })

      test48('of a whole site, it is not among what differs', async () => {
        const [source, target] = await named(kind, order)
        const out = join(
          mkdtempSync(join(process.cwd(), 'output', 'change-transfer-out-')),
          's.tgz',
        )
        dirs.push(dirname(out))
        await exportSite(source.h.server.db, source.h.server.config, { out, media: false })
        const bytes = new Uint8Array(readFileSync(out))
        const answer = await target.remote(
          'changes/from-site?source=first&into=First&base=now&check=true',
          {
            method: 'PUT',
            body: bytes as BodyInit,
            headers: {
              'content-type': 'application/gzip',
              'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
            },
          },
        )
        const text = await answer.text()
        expect(answer.status, text).toBe(200)
        expect(text).not.toContain(ITEM)
        expect(text).not.toContain('Item')
      })
    }

  test('what is said of an item names it in the default language of the site it is said on (story 1048)', async () => {
    const sites = [
      await begun('element', site, { danish }),
      await begun('element', siteBeside, { main: DA, danish }),
    ] as const
    await sites[1].rename(EN, 'Hers')
    const said = await staged(sites, 'Away', (w) => sites[0].bin(w), DELETED)
    expect(said.conflicts.map((c) => c.says)).toContain(
      '"Away": "Item på dansk" was changed here since, so it is not deleted.',
    )
    expect(said.conflicts.map((c) => c.says).join()).not.toContain('"Item"')
  }, 60_000)

  type Does = (s: Begun, w: string) => Promise<unknown>
  const DOES: Record<string, Does> = {
    write: (s, w) => s.write(DA, 'Ny', w),
    rename: (s, w) => s.rename(EN, 'New name', w),
    move: (s, w) => s.move(w),
    'take down in one': (s, w) => s.unpublish([DA], w),
    'take down in all': (s, w) => s.unpublish(null, w),
    bin: (s, w) => s.bin(w),
  }
  for (const kind of ['document', 'element', 'media'] as const)
    for (const [first, one] of Object.entries(DOES))
      for (const [then, two] of Object.entries(DOES)) {
        if (first === then || first === 'bin') continue
        if (kind === 'media' && `${first} ${then}`.includes('take down')) continue
        test(`${kind}: ${first}, then ${then}, in one workspace, both sites end the same (stories 1043 and 1048)`, async () => {
          const sites = await named(kind, ORDERS['the other site'])
          const work = async (w: string) => {
            await one(sites[0], w)
            await two(sites[0], w)
          }
          await carry(sites, 'Both', work, then === 'bin' ? DELETED : [])
          // What a change also deletes keeps the text it had in the other site's bin.
          if (then !== 'bin') await alike(sites)
          for (const is of ['isBinned', 'isInside'] as const)
            expect([is, await sites[1][is]()]).toEqual([is, await sites[0][is]()])
        }, 60_000)
      }
})

describe(`what is only in the recycle bin doesn’t stop a change (${dialectUnderTest}, story 1041)`, () => {
  const [ITEM, PIC, USER] = [
    '6b2f1f0e-3c1d-4a8e-9f00-000000010411',
    '6b2f1f0e-3c1d-4a8e-9f00-000000010412',
    '6b2f1f0e-3c1d-4a8e-9f00-000000010413',
  ] as const
  const NOTE = {
    'components/content-types/note.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const note = blockType({
  name: 'Note',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  }
  type Site = Awaited<ReturnType<typeof site>>
  const ok = async (s: Site, method: string, path: string, body?: unknown, workspace?: string) => {
    const inside: Record<string, string> = workspace ? { 'crombolo-workspace': workspace } : {}
    const answer = await s.send(method, `${V1}/${path}`, body, inside)
    expect(answer.status, `${path}: ${await answer.clone().text()}`).toBeLessThan(300)
  }
  const noteType = async (s: Site) =>
    (await new ContentTypeRepository(s.h.server.db).byAlias('note'))?.key as string
  const makeNote = async (s: Site, id: string, name: string, workspace?: string) =>
    ok(
      s,
      'POST',
      'element',
      {
        id,
        documentType: { id: await noteType(s) },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
  const ACCEPT = ['type-retired', 'page-deleted', 'file-removed']
  const stageOn = async (s: Site, bundle: Bytes) => {
    const answer = await s.put(bundle, '?stage=true')
    const said = (await answer.json()) as {
      workspace: string
      conflicts?: Array<{ says: string }>
    }
    return {
      status: answer.status,
      says: (said.conflicts ?? []).map((c) => c.says).join(),
      ...said,
    }
  }
  const publishOn = async (s: Site, workspace: string) => {
    const plan = await s.send('GET', `${WORKSPACES}/${workspace}/publish`)
    const text = await plan.text()
    const { findings } = JSON.parse(text) as { findings: Array<{ id: string }> }
    await s.merge(workspace, [...ACCEPT, ...findings.map((f) => f.id)])
    return text
  }
  const does = async (source: Site, name: string, work: (w: string) => Promise<unknown>) => {
    const { key } = await source.opened(name)
    await work(key)
    await publishOn(source, key)
    return (await newest(source)).bundle
  }
  const takes = async (target: Site, bundle: Bytes) => {
    const staged = await stageOn(target, bundle)
    expect([staged.status, staged.says]).toEqual([200, ''])
    return publishOn(target, staged.workspace)
  }
  const binned = async (s: Site, key: string) =>
    (await new NodeRepository(s.h.server.db).byKey(key))?.trashed
  const inBin = async (s: Site, kind = 'content') =>
    (
      (await (await s.remote(`recycle-bin?kind=${kind}`)).json()) as {
        items: Array<{ key: string; lacks?: { types: string[]; uses: string[] } }>
      }
    ).items
  const restore = (s: Site, kind: string, key: string) =>
    s.send('PUT', `${V1}/recycle-bin/${kind}/${key}/restore`, { target: null })

  /** A type whose one item is gone for good from the first, and in the second's bin. */
  async function typed(second: (target: Site) => Promise<unknown> = async () => {}) {
    const [source, target] = [await site({ files: NOTE }), await siteBeside({ files: NOTE })]
    await giveAdminsInstallCode(target.h)
    await takes(target, await does(source, 'Make', (w) => makeNote(source, ITEM, 'Winter', w)))
    await takes(
      target,
      await does(source, 'Bin', (w) =>
        ok(source, 'PUT', `element/${ITEM}/move-to-recycle-bin`, undefined, w),
      ),
    )
    await ok(source, 'DELETE', `recycle-bin/element/${ITEM}`)
    await second(target)
    const type = await noteType(source)
    const removal = await does(source, 'Remove', (w) =>
      ok(source, 'DELETE', `document-type/${type}`, undefined, w),
    )
    return { source, target, removal }
  }

  test('a type goes where its only items are in the bin, which stay there and say what they lack', async () => {
    const { target, removal } = await typed()
    const named =
      '\\"Winter\\" stays in the recycle bin and can’t be restored until the type is back.'
    expect(await (await target.put(removal, '?check=true')).text()).toContain(named)
    expect(await takes(target, removal)).toContain(named)
    expect(await noteType(target)).toBeUndefined()
    expect(await binned(target, ITEM)).toBe(true)
    expect((await inBin(target, 'library')).find((i) => i.key === ITEM)?.lacks).toEqual({
      types: ['Note'],
      uses: [],
    })
    const refused = await restore(target, 'element', ITEM)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('its type \\"Note\\" has been deleted')
    expect(await binned(target, ITEM)).toBe(true)
    const w = (await target.opened('Out')).key
    const out = await target.send(
      'PUT',
      `${V1}/element/${ITEM}/move`,
      { target: null },
      { 'crombolo-workspace': w },
    )
    expect(out.status).toBe(409)
    expect(await out.text()).toContain('is in the recycle bin. Restore it first.')

    const undone = await target.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${(await newest(target)).id}/revert`,
      {},
    )
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await noteType(target)).toBeDefined()
    expect((await inBin(target, 'library')).find((i) => i.key === ITEM)?.lacks).toBeUndefined()
    expect((await restore(target, 'element', ITEM)).status).toBe(200)
    expect(await binned(target, ITEM)).toBe(false)
  }, 60_000)

  for (const inside of [false, true])
    test(`an item ${inside ? 'in an open workspace' : 'out of the bin'} still keeps the type, named`, async () => {
      const other = '6b2f1f0e-3c1d-4a8e-9f00-000000010414'
      const { target, removal } = await typed(async (s) => {
        const w = inside ? (await s.opened('Theirs')).key : undefined
        await makeNote(s, other, 'Summer', w)
      })
      const staged = await stageOn(target, removal)
      expect(staged.status).toBe(409)
      expect(staged.says).toContain('Summer')
      expect(staged.says).not.toContain('Winter')
      expect(await noteType(target)).toBeDefined()
    }, 60_000)

  test('a whole site without the type takes it away too', async () => {
    const { source, target } = await typed()
    const out = join(mkdtempSync(join(process.cwd(), 'output', 'change-transfer-out-')), 'site.tgz')
    dirs.push(dirname(out))
    await exportSite(source.h.server.db, source.h.server.config, { out, media: false })
    const bytes = new Uint8Array(readFileSync(out))
    const answer = await target.remote(
      'changes/from-site?source=first&into=First&base=now&prune=true',
      {
        method: 'PUT',
        body: bytes as BodyInit,
        headers: {
          'content-type': 'application/gzip',
          'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
        },
      },
    )
    const said = (await answer.json()) as { workspace: string; conflicts: unknown[] }
    expect([answer.status, said.conflicts], JSON.stringify(said)).toEqual([200, []])
    await publishOn(target, said.workspace)
    expect(await noteType(target)).toBeUndefined()
    expect(await binned(target, ITEM)).toBe(true)
  }, 60_000)

  test('a type and its only item, taken away at once and undone, are both back', async () => {
    const source = await site({ files: NOTE })
    await makeNote(source, ITEM, 'Winter')
    const type = await noteType(source)
    await does(source, 'Both', async (w) => {
      await ok(source, 'PUT', `element/${ITEM}/move-to-recycle-bin`, undefined, w)
      await ok(source, 'DELETE', `document-type/${type}`, undefined, w)
    })
    expect([await noteType(source), await binned(source, ITEM)]).toEqual([undefined, true])
    const held = await source.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${(await newest(source)).id}/revert`,
      { inWorkspace: true },
    )
    expect(held.status, await held.clone().text()).toBe(200)
    const undone = await source.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${(await newest(source)).id}/revert`,
      {},
    )
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect([await noteType(source), await binned(source, ITEM)]).toEqual([type, false])
  }, 60_000)

  test('the change that binned an item is not undone while its type is gone, saying so', async () => {
    const { target, removal } = await typed()
    await takes(target, removal)
    const binning = (await target.changes()).find((c) => c.name === 'Bin')
    const path = `${BACKOFFICE}/crombolo/api/changes/${binning?.id}/revert`
    const undone = await target.send('POST', path, {})
    expect(undone.status).toBe(409)
    expect(await undone.text()).toContain('has been deleted')
    expect(await binned(target, ITEM)).toBe(true)
  }, 60_000)

  /** Two pages, one naming the other, which is gone for good from the first and in the second's bin. */
  async function used(gone = true) {
    const [source, target] = [await site(), await siteBeside()]
    for (const s of [source, target]) {
      await s.page('Picture', { title: 'Picture' }, { key: PIC })
      await s.page('User', { title: 'User', intro: PIC }, { key: USER })
    }
    await does(source, 'Bin', (w) =>
      ok(source, 'PUT', `document/${USER}/move-to-recycle-bin`, undefined, w),
    ).then((bundle) => (gone ? takes(target, bundle) : undefined))
    await ok(source, 'DELETE', `recycle-bin/document/${USER}`)
    return { source, target }
  }
  const binPicture = (source: Site) =>
    does(source, 'Bin picture', (w) =>
      ok(source, 'PUT', `document/${PIC}/move-to-recycle-bin`, undefined, w),
    )

  for (const how of ['a change', 'edits since a time'])
    test(`what only something in the bin uses is deleted, by ${how}`, async () => {
      const { source, target } = await used()
      await Bun.sleep(1100)
      const at = new Date().toISOString()
      await Bun.sleep(1100)
      const change = await binPicture(source)
      await takes(
        target,
        how === 'a change'
          ? change
          : await source.take(`changes/since?at=${encodeURIComponent(at)}`),
      )
      expect(await binned(target, PIC)).toBe(true)
      expect((await inBin(target)).find((i) => i.key === USER)?.lacks).toEqual({
        types: [],
        uses: ['Picture'],
      })
      const undone = await target.send(
        'POST',
        `${BACKOFFICE}/crombolo/api/changes/${(await newest(target)).id}/revert`,
        {},
      )
      expect(undone.status, await undone.clone().text()).toBe(200)
      expect(await binned(target, PIC)).toBe(false)
    }, 60_000)

  test('a use out of the bin, or in an open workspace, still keeps it, named', async () => {
    const { source, target } = await used(false)
    const change = await binPicture(source)
    const kept = await stageOn(target, change)
    expect([kept.status, kept.says]).toEqual([
      409,
      '"Bin picture": "Picture" is still used here by "User", so it is not deleted.',
    ])
    await ok(target, 'PUT', `document/${USER}/move-to-recycle-bin`, {})
    const theirs = await target.opened('Theirs')
    await target.page('Draft', { intro: PIC }, { workspace: theirs.key })
    const gone = await target.send('DELETE', `${WORKSPACES}/${kept.workspace}`)
    expect(gone.status).toBeLessThan(300)
    const again = await stageOn(target, change)
    expect(again.says).toBe(
      '"Bin picture": "Picture" is still used here by "Draft" in another workspace, so it is not deleted.',
    )
  }, 60_000)
})
