/**
 * Story 834: a site bundle staged again with `keep-edits` is merged into the workspace its source
 * was staged into, measured from what it staged there last: what was edited there is kept, what
 * the source no longer changes goes back to Main's, and one conflict refuses it whole.
 */

import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints, RemotePermissions, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ChangeSourceRepository,
  ContentTypeRepository,
  DocumentRepository,
  PageCommentRepository,
  pauseWrites,
  resumeWrites,
  UserGroupRepository,
  WorkspaceFileRepository,
  WorkspaceGoLiveRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
  WriteRejectedError,
} from '@crombolo/data'
import { encodePng } from '@crombolo/server'
import {
  type BundleFile,
  type BundleNode,
  type ContentSet,
  loadBundle,
  placedIn,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { fileSystemMediaStore } from '../packages/server/src/media-store.ts'
import { exportSite } from '../packages/server/src/site-file.ts'
import { openStaged, stagedKeys } from '../packages/server/src/staged-media.ts'
import { writeNpmTarball } from '../packages/server/src/tar.ts'
import { expectServerError } from './support/answers.ts'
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

const TYPE = 'components/content-types/contentPage.type.ts'
const VIEW = 'components/content-types/contentPage.tsx'
const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000834'
const typeText = (extra = '') => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    body: { type: textstring, name: 'Body' },${extra}
  },
})
`
const LINES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((n) => `// ${n}`)
const view = (lines = LINES) => `${lines.join('\n')}\nexport default () => <main />\n`

const FROM_SITE = `${BACKOFFICE}/crombolo/api/changes/from-site`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

interface Staged {
  workspace: string | null
  opened?: boolean
  replaced?: boolean
  refused?: boolean
  kept?: Array<{ kind: string; key: string; name: string }>
  conflicts: Array<{ says: string; page?: string; field?: string; file?: string }>
  notes?: Array<{ says: string }>
  message?: string
  code?: string
  detail?: string
}

/** What a checkout holds, for a test to change before it is packed. */
interface Checkout {
  set: ContentSet
  files: Map<string, string>
  node(key: string): BundleNode
  value(key: string, alias: string, value: string, culture?: string | null): void
  add(
    key: string,
    name: string,
    options?: { parent?: string; sortOrder?: number; body?: string },
  ): void
  remove(...keys: string[]): void
  /** An image like Main's `like`, its file under `path` in the media folder. */
  image(like: string, key: string, name: string, path: string, bytes: string): void
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'staging-again-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, [TYPE]: typeText(), [VIEW]: view() })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      stylesheetsDir: join(root, 'css'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  await giveAdminsInstallCode(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const workspaces = new WorkspaceRepository(db)
  const files = new WorkspaceFileRepository(db)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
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
  await ok(
    await send('POST', `${V1}/language`, {
      isoCode: 'da-DK',
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    }),
    201,
  )
  const CULTURES = ['en-US', 'da-DK']
  const make = async (key: string, name: string, workspace?: string, parent?: string) => {
    await ok(
      await send(
        'POST',
        `${V1}/document`,
        {
          id: key,
          documentType: { id: typeKey },
          parent: parent ? { id: parent } : null,
          values: [
            ...CULTURES.map((culture) => ({
              alias: 'title',
              culture,
              segment: null,
              value: `${name} ${culture}`,
            })),
            { alias: 'body', culture: null, segment: null, value: `${name} body` },
          ],
          variants: CULTURES.map((culture) => ({ culture, segment: null, name })),
        },
        workspace,
      ),
      201,
    )
    if (!workspace)
      await ok(
        await send('PUT', `${V1}/document/${key}/publish`, {
          publishSchedules: CULTURES.map((culture) => ({ culture })),
        }),
      )
  }
  await make(HOME, 'Home')
  const read = async (key: string, workspace?: string) => {
    const response = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    return response.ok
      ? ((await response.json()) as {
          values: Array<{ alias: string; culture: string | null; value: unknown }>
          variants: Array<{ name: string; culture: string | null; state: string }>
        })
      : undefined
  }
  const field = async (
    key: string,
    alias: string,
    workspace?: string,
    culture: string | null = null,
  ) =>
    (await read(key, workspace))?.values.find((v) => v.alias === alias && v.culture === culture)
      ?.value
  const edit = async (
    key: string,
    alias: string,
    value: string,
    workspace?: string,
    culture: string | null = null,
  ) => {
    const document = await read(key, workspace)
    if (!document) throw new Error('no page')
    await ok(
      await send(
        'PUT',
        `${V1}/document/${key}`,
        {
          ...document,
          values: [
            ...document.values.filter((v) => !(v.alias === alias && v.culture === culture)),
            { alias, culture, segment: null, value },
          ],
        },
        workspace,
      ),
    )
    if (!workspace)
      await ok(
        await send('PUT', `${V1}/document/${key}/publish`, {
          publishSchedules: CULTURES.map((c) => ({ culture: c })),
        }),
      )
  }
  const out = join(root, 'base.tgz')
  const packed = async () => {
    await exportSite(db, h.server.config, { out, media: false })
    const dir = mkdtempSync(join(root, 'base-'))
    await new Bun.Archive(new Uint8Array(readFileSync(out))).extract(dir)
    const inside = join(dir, 'package')
    const loaded = loadBundle(inside)
    if (!loaded.set) throw new Error(JSON.stringify(loaded.problems))
    const texts = new Map<string, string>()
    for (const [path, onDisk] of loaded.files) texts.set(path, readFileSync(onDisk, 'utf8'))
    return { set: loaded.set, texts }
  }
  let base = await packed()
  /** Once the source has published, it is measured from that. */
  let measured = false
  /** A checkout like Main when `rebase` was last called, with `change` made to it, packed. */
  const bundle = (change: (c: Checkout) => void = () => {}): Uint8Array => {
    const set = structuredClone(base.set)
    const texts = new Map(base.texts)
    const blobs = new Map<string, Uint8Array>()
    const node = (key: string) => {
      const found = set.nodes.find((n) => n.key === key)
      if (!found) throw new Error(`no ${key}`)
      return found
    }
    change({
      set,
      files: texts,
      node,
      value(key, alias, value, culture = null) {
        const held = node(key).values.find((v) => v.property === alias && v.culture === culture)
        if (!held) throw new Error(`no ${alias}`)
        held.value = value
      },
      add(key, name, options = {}) {
        const like = structuredClone(node(HOME))
        set.nodes.push({
          ...like,
          key,
          parent: options.parent ?? null,
          sortOrder: options.sortOrder ?? 50,
          variants: like.variants.map((v) => ({ ...v, name })),
          values: like.values.map((v) =>
            v.property === 'body'
              ? { ...v, value: options.body ?? `${name} body` }
              : { ...v, value: name },
          ),
        })
      },
      remove(...keys) {
        set.nodes = set.nodes.filter((n) => !keys.includes(n.key))
      },
      image(like, key, name, path, bytes) {
        const copy = structuredClone(node(like))
        const text = JSON.stringify(copy.values)
        const was = /\/media\/([^"\\]+)/.exec(text)?.[1] as string
        set.nodes.push({
          ...copy,
          key,
          sortOrder: 60,
          variants: copy.variants.map((v) => ({ ...v, name })),
          values: JSON.parse(text.replaceAll(was, path)),
        })
        const own = new TextEncoder().encode(bytes)
        blobs.set(path, own)
        set.manifest.blobs = [
          ...set.manifest.blobs,
          {
            key: path,
            etag: null,
            size: own.length,
            node: key,
            included: true,
          },
        ]
      },
    })
    const payload = writeBundle(
      set,
      blobs,
      [...texts].map(([path, text]): BundleFile => ({ path, text })),
      { bundleType: 'site' },
    )
    const encoder = new TextEncoder()
    return writeNpmTarball(
      writeBundlePackage(payload, {
        name: 'riverside-site',
        version: '1.0.0',
        id: 'riverside-site',
        label: 'Riverside',
        private: true,
        peerRange: '>=0.0.0',
        bundleType: 'site',
      }).map((f) => ({ path: f.path, bytes: f.bytes ?? encoder.encode(f.text ?? '') })),
    )
  }
  const stage = async (
    bytes: Uint8Array,
    query = '',
    token?: string,
    into = 'CI',
    source = 'ci',
  ) => {
    const response = await h.server.fetch(
      new Request(
        `${ORIGIN}${FROM_SITE}?source=${source}&into=${into}${measured ? '' : '&base=now'}${query}`,
        {
          method: 'PUT',
          body: bytes as BodyInit,
          headers: {
            'content-type': 'application/gzip',
            'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
            authorization: `Bearer ${token ?? (await h.bearer())}`,
          },
        },
      ),
    )
    return { status: response.status, body: (await response.json()) as Staged }
  }
  /** An image in Main. */
  const image = async (name: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    const data = new Uint8Array(16).fill(200)
    form.set(
      'File',
      new File(
        [encodePng({ width: 2, height: 2, data }) as Uint8Array<ArrayBuffer>],
        `${name}.png`,
      ),
    )
    await ok(await h.call(`${V1}/temporary-file`, { method: 'POST', body: form }), 201)
    const made = await ok(
      await send('POST', `${V1}/media`, {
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
      }),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
  const store = fileSystemMediaStore(join(root, 'media'))
  /** The files the workspace holds of its media, by key, with their text. */
  const heldMedia = async (key: string) => {
    const out: Record<string, string> = {}
    for (const at of await stagedKeys(store, key)) {
      const file = await openStaged(store, key, at)
      out[at] = file ? Buffer.from(await file.bytes()).toString() : ''
    }
    return out
  }
  const editable = async (key: string) =>
    ok(await send('POST', `${WORKSPACES}/${key}/editable`, {}))
  /** Staged a first time, and opened to work in. */
  const first = async (bytes: Uint8Array, query = '') => {
    const staged = await stage(bytes, query)
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    const key = staged.body.workspace as string
    await editable(key)
    return key
  }
  const again = async (bytes: Uint8Array, query = '', token?: string) =>
    stage(bytes, `&keep-edits=true${query}`, token)
  const idOf = async (key: string) => (await workspaces.byKey(key))?.id as number
  const inside = async (key: string) => new DocumentRepository(db, { workspace: await idOf(key) })
  /** Everything a refusal must leave as it was. */
  const whole = async (key: string) => {
    const id = await idOf(key)
    const rows = async (table: string) =>
      (
        await db.q
          .selectFrom(table as 'workspace_pending')
          .selectAll()
          .where('workspace_id', '=', id)
          .execute()
      )
        .map((r) => JSON.stringify(r))
        .sort()
    return {
      workspace: await workspaces.byId(id),
      files: await files.changes(id),
      pages: await rows('workspace_document'),
      languages: await rows('workspace_document_culture'),
      versions: await rows('content_version'),
      values: await rows('property_value'),
      pending: await rows('workspace_pending'),
      staged: await rows('change_source_staged'),
      nodes: await rows('node'),
      comments: await rows('page_comment_thread'),
      media: await heldMedia(key),
    }
  }
  const write = async (key: string, path: string, text: string | null) =>
    files.write(await idOf(key), path, text, 'none')
  const textOf = async (key: string, path: string) =>
    (await files.held(await idOf(key), path))?.text
  const orderIn = async (key: string, parent: string | null) => {
    const id = await idOf(key)
    const sorted = new Map(
      (await workspaces.pending(id)).flatMap((p) =>
        p.kind === 'sort' ? [[p.nodeId, p.sortOrder ?? 0] as const] : [],
      ),
    )
    return (await (await inside(key)).children(parent, 0, 100)).items
      .map((n) => ({ text: n.text, at: sorted.get(n.id) ?? n.sortOrder }))
      .sort((a, b) => a.at - b.at)
      .map((n) => n.text)
  }
  return {
    h,
    db,
    send,
    ok,
    make,
    image,
    heldMedia,
    read,
    field,
    edit,
    bundle,
    stage,
    first,
    again,
    whole,
    write,
    textOf,
    editable,
    orderIn,
    inside,
    workspaces,
    files,
    idOf,
    rebase: async () => {
      base = await packed()
    },
    merge: async (key: string) => {
      await ok(await send('POST', `${WORKSPACES}/${key}/publish`, {}))
      measured = true
    },
  }
}

type Site = Awaited<ReturnType<typeof site>>
const key = () => crypto.randomUUID()
const says = (body: Staged) => body.conflicts.map((c) => c.says)

/** A refusal, naming what conflicts, that leaves the workspace as it was. */
async function refused(s: Site, workspace: string, bytes: Uint8Array, query = '') {
  const before = await s.whole(workspace)
  const checked = await s.again(bytes, `${query}&check=true`)
  const answered = await s.again(bytes, query)
  expect(answered.status, JSON.stringify(answered.body)).toBe(409)
  expect(answered.body).toMatchObject({ workspace: null, refused: true, opened: false })
  expect(checked.status).toBe(409)
  expect(says(checked.body)).toEqual(says(answered.body))
  expect(await s.whole(workspace)).toEqual(before)
  return answered.body
}
async function updated(s: Site, workspace: string, bytes: Uint8Array, query = '') {
  const before = await s.whole(workspace)
  const checked = await s.again(bytes, `${query}&check=true`)
  expect(checked.status, JSON.stringify(checked.body)).toBe(200)
  expect(checked.body).toMatchObject({ workspace: null, opened: false })
  expect(await s.whole(workspace)).toEqual(before)
  const answered = await s.again(bytes, query)
  expect(answered.status, JSON.stringify(answered.body)).toBe(200)
  expect(answered.body).toMatchObject({ workspace, opened: false })
  expect(checked.body.kept).toEqual(answered.body.kept)
  return answered.body
}

describe(`a source staged again, keeping edits (story 834, ${dialectUnderTest})`, () => {
  test('keeps what was edited and the bundle left alone, field by field and by language', async () => {
    const s = await site()
    const [news, mine] = [key(), key()]
    const one = (c: Checkout) => {
      c.value(HOME, 'body', 'From CI')
      c.add(news, 'News')
      c.files.set(VIEW, view(['// zero', ...LINES]))
    }
    const workspace = await s.first(s.bundle(one))
    await s.edit(HOME, 'title', 'Edited', workspace, 'en-US')
    await s.edit(news, 'title', 'Nyheder', workspace, 'da-DK')
    await s.make(mine, 'Mine', workspace, news)
    await s.write(workspace, VIEW, view(['// zero', ...LINES, '// mine']))

    const body = await updated(
      s,
      workspace,
      s.bundle((c) => {
        one(c)
        c.value(HOME, 'body', 'From CI again')
        c.value(HOME, 'title', 'Hjem', 'da-DK')
        c.value(news, 'title', 'Latest', 'en-US')
        c.files.set(VIEW, view(['// nought', ...LINES]))
      }),
    )
    expect(await s.field(HOME, 'body', workspace)).toBe('From CI again')
    expect(await s.field(HOME, 'title', workspace, 'en-US')).toBe('Edited')
    expect(await s.field(HOME, 'title', workspace, 'da-DK')).toBe('Hjem')
    expect(await s.field(news, 'title', workspace, 'en-US')).toBe('Latest')
    expect(await s.field(news, 'title', workspace, 'da-DK')).toBe('Nyheder')
    expect(await s.field(mine, 'body', workspace)).toBe('Mine body')
    expect(await s.textOf(workspace, VIEW)).toBe(view(['// nought', ...LINES, '// mine']))
    expect(body.kept?.map((k) => k.name).sort()).toEqual(['Home', 'Mine', 'News', VIEW].sort())
    expect((await s.workspaces.byKey(workspace))?.stagedChanges).toHaveLength(1)

    // And again, measured from the last staging: nothing new to bring, and nothing lost.
    await updated(
      s,
      workspace,
      s.bundle((c) => {
        one(c)
        c.value(HOME, 'body', 'Third')
        c.value(HOME, 'title', 'Hjem', 'da-DK')
        c.value(news, 'title', 'Latest', 'en-US')
        c.files.set(VIEW, view(['// nought', ...LINES]))
      }),
    )
    expect(await s.field(HOME, 'title', workspace, 'en-US')).toBe('Edited')
    await s.merge(workspace)
    expect(await s.field(HOME, 'body')).toBe('Third')
    expect(await s.field(HOME, 'title', undefined, 'en-US')).toBe('Edited')
    expect(await s.field(mine, 'body')).toBe('Mine body')
    expect((await s.read(news))?.variants.every((v) => v.state === 'Published')).toBe(true)
  }, 120_000)

  test('one conflict refuses all of it, each is named, and a change made on both sides is none', async () => {
    const s = await site()
    const news = key()
    const one = (c: Checkout) => {
      c.value(HOME, 'body', 'From CI')
      c.add(news, 'News')
      c.files.set(VIEW, view(['// zero', ...LINES]))
    }
    const workspace = await s.first(s.bundle(one))
    await s.edit(HOME, 'body', 'Edited', workspace)
    await s.edit(news, 'title', 'Same', workspace, 'en-US')
    await s.write(workspace, VIEW, view(['// mine', ...LINES]))
    await new PageCommentRepository(s.db).start({
      nodeId: Number((await (await s.inside(workspace)).nodes.byKey(news))?.id),
      workspaceId: await s.idOf(workspace),
      author: { key: key(), name: 'Someone' },
      text: 'Not yet',
      property: null,
      languageId: null,
      told: [],
    })
    const next = (c: Checkout) => {
      one(c)
      c.value(news, 'title', 'Same', 'en-US')
      c.value(news, 'body', 'More news')
    }
    const body = await refused(
      s,
      workspace,
      s.bundle((c) => {
        next(c)
        c.value(HOME, 'body', 'From CI again')
        c.files.set(VIEW, view(['// nought', ...LINES]))
      }),
    )
    expect(says(body).sort()).toEqual([
      '"Home": body was changed in both the workspace and ci.',
      `${VIEW} was changed in both the workspace and ci.`,
    ])
    expect(body.conflicts).toContainEqual(expect.objectContaining({ page: HOME, field: 'body||' }))
    expect(body.conflicts).toContainEqual(expect.objectContaining({ file: VIEW }))
    expect(await s.field(news, 'body', workspace)).toBe('News body')

    await updated(s, workspace, s.bundle(next))
    expect(await s.field(news, 'body', workspace)).toBe('More news')
    expect(await s.field(HOME, 'body', workspace)).toBe('Edited')
  }, 120_000)

  test('what the source no longer changes goes back to Main’s, unless it was edited', async () => {
    const s = await site()
    const [left, used, about] = [key(), key(), key()]
    await s.make(about, 'About')
    await s.rebase()
    const workspace = await s.first(
      s.bundle((c) => {
        c.value(HOME, 'body', 'From CI')
        c.value(about, 'body', 'About CI')
        c.value(about, 'title', 'CI title', 'en-US')
        c.add(left, 'Left')
        c.add(used, 'Used')
        c.files.set(VIEW, view(['// zero', ...LINES]))
        c.files.set('styles/extra.css', 'main { color: red }\n')
      }),
    )
    await s.edit(about, 'body', 'Edited', workspace)
    await s.edit(used, 'body', 'Edited', workspace)
    const body = await updated(s, workspace, s.bundle())
    expect(await s.field(HOME, 'body', workspace)).toBe('Home body')
    expect(await s.field(about, 'title', workspace, 'en-US')).toBe('About en-US')
    expect(await s.field(about, 'body', workspace)).toBe('Edited')
    expect(await s.read(left, workspace)).toBeUndefined()
    expect(await s.field(used, 'body', workspace)).toBe('Edited')
    expect(await s.files.changes(await s.idOf(workspace))).toEqual([])
    expect(body.notes?.map((n) => n.says)).toContain(
      '"Used" is no longer changed by ci, and stays as it was edited in the workspace.',
    )
    // Main's own later edit shows through where nothing of the workspace's is left.
    await s.edit(HOME, 'body', 'Main again')
    expect(await s.field(HOME, 'body', workspace)).toBe('Main again')
    await s.merge(workspace)
    expect(await s.read(left)).toBeUndefined()
    expect(await s.field(about, 'body')).toBe('Edited')
  }, 120_000)

  test('deletions on either side are compared too', async () => {
    const s = await site()
    const [news, old, tip] = [key(), key(), key()]
    await s.make(old, 'Old')
    await s.rebase()
    const one = (c: Checkout) => {
      c.add(news, 'News')
      c.add(tip, 'Tip')
    }
    const workspace = await s.first(s.bundle(one))
    const inside = await s.inside(workspace)
    await inside.delete(news)
    await s.edit(old, 'body', 'Edited', workspace)

    const deleted = await refused(
      s,
      workspace,
      s.bundle((c) => {
        one(c)
        c.remove(old)
      }),
      '&prune=true',
    )
    expect(says(deleted)).toEqual([
      '"Old" was deleted in ci, and is edited or used in the workspace.',
    ])
    const changed = await refused(
      s,
      workspace,
      s.bundle((c) => {
        one(c)
        c.value(news, 'body', 'More')
      }),
    )
    expect(says(changed)).toEqual(['"News" was changed in ci, and deleted in the workspace.'])
    const beneath = await refused(
      s,
      workspace,
      s.bundle((c) => {
        one(c)
        c.add(key(), 'Story', { parent: news })
      }),
    )
    expect(beneath.conflicts.length).toBe(1)

    await updated(
      s,
      workspace,
      s.bundle((c) => {
        one(c)
        c.value(tip, 'body', 'A better tip')
      }),
    )
    expect(await s.read(news, workspace)).toBeUndefined()
    expect(await s.field(tip, 'body', workspace)).toBe('A better tip')
  }, 120_000)

  test('moves and the order of pages', async () => {
    const s = await site()
    const [a, b, c1, d] = [key(), key(), key(), key()]
    const under = (c: Checkout, names: Array<[string, string]>) => {
      for (const [i, [k, name]] of names.entries()) c.add(k, name, { parent: HOME, sortOrder: i })
    }
    const one: Array<[string, string]> = [
      [a, 'A'],
      [b, 'B'],
      [c1, 'C'],
    ]
    const workspace = await s.first(s.bundle((c) => under(c, one)))
    expect(await s.orderIn(workspace, HOME)).toEqual(['A', 'B', 'C'])
    // Not reordered there: the source's new order is taken.
    await updated(
      s,
      workspace,
      s.bundle((c) =>
        under(c, [
          [b, 'B'],
          [a, 'A'],
          [c1, 'C'],
        ]),
      ),
    )
    expect(await s.orderIn(workspace, HOME)).toEqual(['B', 'A', 'C'])

    await s.ok(
      await s.send(
        'PUT',
        `${V1}/document/sort`,
        {
          parent: { id: HOME },
          sorting: [c1, b, a].map((id, sortOrder) => ({ id, sortOrder })),
        },
        workspace,
      ),
    )
    // Reordered there, and only a page more from the source: the workspace's order is kept.
    await updated(
      s,
      workspace,
      s.bundle((c) =>
        under(c, [
          [b, 'B'],
          [d, 'D'],
          [a, 'A'],
          [c1, 'C'],
        ]),
      ),
    )
    expect(await s.orderIn(workspace, HOME)).toEqual(['C', 'B', 'D', 'A'])
    const body = await refused(
      s,
      workspace,
      s.bundle((c) =>
        under(c, [
          [a, 'A'],
          [d, 'D'],
          [b, 'B'],
          [c1, 'C'],
        ]),
      ),
    )
    expect(says(body)).toEqual([
      'The order of the pages under "Home" was changed in both the workspace and ci.',
    ])

    // Moved apart.
    await s.ok(await s.send('PUT', `${V1}/document/${d}/move`, { target: null }, workspace))
    const moved = await refused(
      s,
      workspace,
      s.bundle((c) => {
        under(c, [
          [b, 'B'],
          [a, 'A'],
          [c1, 'C'],
        ])
        c.add(d, 'D', { parent: a })
      }),
    )
    expect(says(moved)).toEqual(['"D": where it is was changed in both the workspace and ci.'])
  }, 120_000)

  test('a move no longer brought stays while something made there is in it, whatever Main has binned (story 1163)', async () => {
    const s = await site()
    const [guides, guide, made] = [key(), key(), key()]
    await s.make(guides, 'Guides')
    await s.make(guide, 'Guide')
    await s.rebase()
    // Measured from what the source published last, not from Main as it is.
    await s.merge(await s.first(s.bundle((c) => c.value(HOME, 'body', 'Published'))))
    await s.rebase()
    const workspace = await s.first(
      s.bundle((c) => {
        c.node(guide).parent = guides
      }),
    )
    await s.make(made, 'Made', workspace, guide)
    await s.ok(await s.send('PUT', `${V1}/document/${guide}/move-to-recycle-bin`))
    const answered = await s.again(s.bundle())
    expect(answered.status, JSON.stringify(answered.body)).toBe(200)
    expect(await s.workspaces.pending(await s.idOf(workspace))).toMatchObject([
      { key: guide, kind: 'move' },
    ])
    const pages = await s.inside(workspace)
    const node = await pages.nodes.byKey(made)
    expect(node && (await pages.placeOf(node)).binned).toBe(false)
  }, 120_000)

  for (const how of ['moved', 'deleted'])
    test(`one no longer ${how} by the source is where Main has it among the others (story 1163)`, async () => {
      const s = await site()
      const [a, b, c1, d] = [key(), key(), key(), key()]
      for (const [k, name] of [
        [a, 'A'],
        [b, 'B'],
        [c1, 'C'],
        [d, 'D'],
      ] as const)
        await s.make(k, name, undefined, HOME)
      await s.rebase()
      const workspace = await s.first(
        s.bundle((c) => {
          if (how === 'moved') c.node(a).parent = null
          else c.remove(a)
        }),
        '&prune=true',
      )
      const sorting = [c1, b, d].map((id, sortOrder) => ({ id, sortOrder }))
      await s.ok(
        await s.send('PUT', `${V1}/document/sort`, { parent: { id: HOME }, sorting }, workspace),
      )
      const answered = await s.again(s.bundle(), '&prune=true')
      expect(answered.status, JSON.stringify(answered.body)).toBe(200)
      await s.merge(workspace)
      const { items } = await new DocumentRepository(s.db).children(HOME, 0, 100)
      expect(items.map(({ text }) => text)).toEqual(['A', 'C', 'B', 'D'])
    }, 120_000)

  test('whether a page is live, and when, is compared as its fields are', async () => {
    const s = await site()
    const [news, tip] = [key(), key()]
    const down = (c: Checkout, k: string, cultures: string[]) => {
      for (const v of c.node(k).variants) v.published = !cultures.includes(v.culture as string)
    }
    const one = (c: Checkout) => {
      c.add(news, 'News')
      c.add(tip, 'Tip')
      down(c, tip, ['da-DK'])
    }
    const workspace = await s.first(s.bundle(one))
    const live = async (k: string) =>
      (await (await s.inside(workspace)).workspaceLiveness(k))?.cultures.map((c) => c.live)
    expect(await live(news)).toEqual([true, true])
    expect(await live(tip)).toEqual([true, false])
    await s.edit(news, 'body', 'Edited', workspace)
    await updated(
      s,
      workspace,
      s.bundle((c) => {
        one(c)
        down(c, news, ['da-DK'])
        down(c, tip, [])
      }),
    )
    expect(await live(news)).toEqual([true, false])
    expect(await live(tip)).toEqual([true, true])
    expect(await s.field(news, 'body', workspace)).toBe('Edited')
    await updated(s, workspace, s.bundle(one))
    expect(await live(news)).toEqual([true, true])
    expect(await live(tip)).toEqual([true, false])
  }, 120_000)

  test('definitions: one side’s new property beside the other’s, and a property edited there that goes', async () => {
    const s = await site()
    const extra = "\n    intro: { type: textstring, name: 'Intro' },"
    const workspace = await s.first(
      s.bundle((c) => {
        c.files.set(TYPE, typeText(extra))
      }),
    )
    await s.edit(HOME, 'intro', 'Hello', workspace)
    const body = await refused(s, workspace, s.bundle())
    expect(says(body).join(' ')).toContain('"Home": intro')
    await updated(
      s,
      workspace,
      s.bundle((c) => {
        c.files.set(TYPE, typeText(`${extra}\n    outro: { type: textstring, name: 'Outro' },`))
        c.value(HOME, 'body', 'From CI')
      }),
    )
    expect(await s.field(HOME, 'intro', workspace)).toBe('Hello')
    expect(await s.field(HOME, 'body', workspace)).toBe('From CI')
  }, 120_000)

  test('a page the source made and no longer brings stays while something there needs it', async () => {
    const s = await site()
    const [parent, talked, mine] = [key(), key(), key()]
    const workspace = await s.first(
      s.bundle((c) => {
        c.add(parent, 'Parent')
        c.add(talked, 'Talked')
      }),
    )
    await s.make(mine, 'Mine', workspace, parent)
    await new PageCommentRepository(s.db).start({
      nodeId: Number((await (await s.inside(workspace)).nodes.byKey(talked))?.id),
      workspaceId: await s.idOf(workspace),
      author: { key: key(), name: 'Someone' },
      text: 'Keep this',
      property: null,
      languageId: null,
      told: [],
    })
    await updated(s, workspace, s.bundle())
    expect(await s.read(mine, workspace)).toBeDefined()
    expect(await s.read(parent, workspace)).toBeDefined()
    expect(await s.read(talked, workspace)).toBeDefined()
  }, 120_000)

  test('measured from the source’s last publish still; what Main changed too is said, or refuses it', async () => {
    const s = await site()
    const about = key()
    await s.make(about, 'About')
    await s.rebase()
    await s.merge(await s.first(s.bundle((c) => c.value(HOME, 'body', 'First'))))
    const at = async (bytes: Uint8Array) => {
      const answered = await s.stage(bytes)
      expect(answered.status, JSON.stringify(answered.body)).toBe(200)
      return answered.body.workspace as string
    }
    const workspace = await at(s.bundle((c) => c.value(HOME, 'body', 'Second')))
    await s.editable(workspace)
    const row = await s.db.q.selectFrom('change_source').selectAll().execute()
    await updated(
      s,
      workspace,
      s.bundle((c) => c.value(HOME, 'body', 'Third')),
    )
    expect(await s.db.q.selectFrom('change_source').selectAll().execute()).toEqual(row)
    await s.edit(HOME, 'title', 'Main', undefined, 'da-DK')
    await s.edit(about, 'body', 'Main')
    const next = (c: Checkout) => {
      c.value(HOME, 'body', 'Fourth')
      c.value(HOME, 'title', 'Hjem', 'da-DK')
    }
    // On a page the workspace holds, it is asked at the publish, as any of its changes is.
    const told = await updated(s, workspace, s.bundle(next))
    expect(told.notes?.map((n) => n.says)).toEqual([
      '"Home": title (da-DK) was changed in Main too. Choose which to keep in the workspace\'s conflicts.',
    ])
    // On one it does not, it could not be staged as it came.
    const body = await refused(
      s,
      workspace,
      s.bundle((c) => {
        next(c)
        c.value(about, 'body', 'About CI')
      }),
    )
    expect(body.conflicts).toHaveLength(1)
  }, 120_000)

  test('a workspace sent for approval, approved or scheduled is refused, saying which', async () => {
    const s = await site()
    const bytes = s.bundle((c) => c.value(HOME, 'body', 'From CI'))
    const staged = await s.stage(bytes)
    const workspace = staged.body.workspace as string
    const next = s.bundle((c) => c.value(HOME, 'body', 'Next'))
    const id = await s.idOf(workspace)
    const by = (await s.workspaces.byKey(workspace))?.ownerKey as string
    const goLive = new WorkspaceGoLiveRepository(s.db)
    await goLive.set(id, {
      at: new Date('2031-05-01T09:00:00Z'),
      by,
      holds: '',
      accepted: [],
      tried: true,
    })
    expect(says(await refused(s, workspace, next))).toEqual([
      '"CI" is scheduled, so nothing was staged into it.',
    ])
    await goLive.clear(id)
    await new WorkspaceRequestRepository(s.db).create({
      workspaceId: id,
      sentBy: by,
      note: null,
      publishAt: null,
      accepted: [],
    })
    expect(says(await refused(s, workspace, next))).toEqual([
      '"CI" is waiting for approval, so nothing was staged into it.',
    ])
    await s.db.q
      .updateTable('workspace_request')
      .set({ state: 'approved' })
      .where('workspace_id', '=', id)
      .execute()
    expect(says(await refused(s, workspace, next))).toEqual([
      '"CI" is approved and not published yet, so nothing was staged into it.',
    ])
  }, 120_000)

  test('only when asked, and never into somebody else’s workspace', async () => {
    const s = await site()
    const workspace = await s.first(s.bundle((c) => c.value(HOME, 'body', 'From CI')))
    await s.edit(HOME, 'title', 'Edited', workspace, 'en-US')
    const next = s.bundle((c) => c.value(HOME, 'body', 'Next'))
    expect((await s.stage(next, '&keep-edits=yes')).status).toBe(400)

    const groups = new UserGroupRepository(s.db)
    const editors = await groups.byAlias('editor')
    await groups.save({
      ...(editors as NonNullable<typeof editors>),
      permissions: [...(editors?.permissions ?? []), RemotePermissions.ApplyChanges],
    })
    const member = await signInAsGroup(s.h, 'editor')
    const other = await member.bearer()
    const before = await s.whole(workspace)
    const beside = await s.again(next, '', other)
    expect(beside.status, JSON.stringify(beside.body)).toBe(200)
    expect(beside.body.opened).toBe(true)
    expect(beside.body.workspace).not.toBe(workspace)
    expect(beside.body.notes?.map((n) => n.says)).toEqual([
      '"ci" was staged before into a workspace that is not yours, which stays as it is.',
    ])
    expect(await s.whole(workspace)).toEqual(before)

    // Shared with, it is theirs to stage into, as it is to work in.
    const userKey = (await member.json<{ id: string }>(`${V1}/user/current`)).id
    await s.ok(await s.send('POST', `${WORKSPACES}/${workspace}/members`, { userKey }))
    const joined = await s.stage(next, '&keep-edits=true', other, workspace)
    expect(joined.status, JSON.stringify(joined.body)).toBe(200)
    expect(joined.body.workspace).toBe(workspace)
    expect(await s.field(HOME, 'title', workspace, 'en-US')).toBe('Edited')
    expect(await s.field(HOME, 'body', workspace)).toBe('Next')

    // Unasked, it is replaced, as it always was, and the answer is as it was.
    const replaced = await s.stage(next)
    expect(replaced.status).toBe(200)
    expect(replaced.body.workspace).not.toBe(workspace)
    expect(replaced.body).not.toHaveProperty('opened')
    expect(replaced.body).not.toHaveProperty('kept')
    expect(await s.workspaces.byKey(workspace)).toBeUndefined()
  }, 120_000)

  test('media, with their files, and blueprints are kept and taken as pages are', async () => {
    const s = await site()
    const photo = await s.image('Photo')
    const blueprint = key()
    const typeKey = (await new ContentTypeRepository(s.db).byAlias('contentPage'))?.key
    await s.ok(
      await s.send('POST', `${V1}/document-blueprint`, {
        id: blueprint,
        documentType: { id: typeKey },
        parent: null,
        values: [
          { alias: 'body', culture: null, segment: null, value: 'Starts so' },
          { alias: 'title', culture: 'en-US', segment: null, value: 'A title' },
        ],
        variants: [{ culture: 'en-US', segment: null, name: 'Sale page' }],
      }),
      201,
    )
    await s.rebase()
    const [banner, logo] = [key(), key()]
    const named = (c: Checkout, of: string, name: string) => {
      for (const v of c.node(of).variants) v.name = name
    }
    const workspace = await s.first(
      s.bundle((c) => {
        c.image(photo, banner, 'Banner', 'ci00/banner.png', 'one')
        named(c, photo, 'Photo by CI')
        c.value(blueprint, 'body', 'Starts as CI says')
      }),
    )
    expect(await s.heldMedia(workspace)).toEqual({ 'ci00/banner.png': 'one' })
    const writer = new DocumentRepository(s.db, {
      workspace: await s.idOf(workspace),
      nodeState: { version: '1.0.0', revision: '0' },
    })
    const media = writer.ofKind('media')
    await media.rename(banner, [{ culture: null, name: 'Banner, edited' }])
    const prints = writer.ofKind('blueprint')
    const held = await prints.byKey(blueprint)
    if (!held) throw new Error('no blueprint')
    await prints.update({
      key: blueprint,
      contentTypeKey: held.contentTypeKey,
      parentKey: held.parentKey,
      variants: held.variants.map((v) => ({ ...v })),
      values: held.values.map((v) => (v.alias === 'title' ? { ...v, value: 'Edited' } : v)),
    })
    const answered = await updated(
      s,
      workspace,
      s.bundle((c) => {
        c.image(photo, banner, 'Banner', 'ci00/banner.png', 'two')
        c.image(photo, logo, 'Logo', 'ci01/logo.png', 'logo')
        c.value(blueprint, 'body', 'Starts anew')
      }),
    )
    expect(answered.kept?.map((k) => k.key).sort()).toEqual([banner, blueprint].sort())
    expect(await s.heldMedia(workspace)).toEqual({
      'ci00/banner.png': 'two',
      'ci01/logo.png': 'logo',
    })
    // Another file in the place of the one checked: one it has, then one it lacks.
    const whole = await s.whole(workspace)
    const read = Bun.file
    for (const [at, make] of [
      [
        'ci00/banner.png',
        (c: Checkout) => c.image(photo, banner, 'Banner', 'ci00/banner.png', '3'),
      ],
      ['ci02/late.png', (c: Checkout) => c.image(photo, key(), 'Late', 'ci02/late.png', 'late')],
    ] as const) {
      const swapped = spyOn(Bun, 'file').mockImplementation(((path: string, options?: object) =>
        String(path).endsWith(`media/${at}`) && !String(path).includes('.staged')
          ? new Blob(['swapped'])
          : read(path, options)) as typeof Bun.file)
      const answered = await s.again(s.bundle(make)).finally(() => swapped.mockRestore())
      expect(answered.status, JSON.stringify(answered.body)).toBe(400)
      expect(answered.body).toMatchObject({
        message: 'It is not a site bundle this site can read',
        detail: `media/${at} changed after the bundle was checked`,
      })
      expect(await s.whole(workspace)).toEqual(whole)
    }
    const name = async (of: string) => (await media.byKey(of))?.variants[0]?.name
    expect(await name(banner)).toBe('Banner, edited')
    expect(await name(logo)).toBe('Logo')
    expect(await name(photo)).toBe('Photo')
    const values = new Map((await prints.byKey(blueprint))?.values.map((v) => [v.alias, v.value]))
    expect(values.get('body')).toBe('Starts anew')
    expect(values.get('title')).toBe('Edited')
    const body = await refused(
      s,
      workspace,
      s.bundle((c) => {
        c.image(photo, banner, 'Banner, by CI', 'ci00/banner.png', 'three')
        c.image(photo, logo, 'Logo', 'ci01/logo.png', 'logo')
      }),
    )
    expect(body.conflicts).toEqual([expect.objectContaining({ page: banner })])
  }, 120_000)

  test('others are answered while its files are held, however long that takes (story 1314)', async () => {
    const s = await site()
    const photo = await s.image('Photo')
    await s.rebase()
    const workspace = await s.first(s.bundle((c) => c.value(HOME, 'body', 'From CI')))
    const next = s.bundle((c) => c.image(photo, key(), 'Late', 'ci03/late.png', 'late'))
    // Saved in a workspace: what is saved in Main here is published, which waits for a staging.
    const opened = await s.ok(await s.send('POST', WORKSPACES, { name: 'Theirs' }), 201)
    const theirs = ((await opened.json()) as { key: string }).key
    const write = Bun.write
    let held = () => {}
    let goOn = () => {}
    const came = new Promise<void>((resolve) => {
      held = resolve
    })
    const letGo = new Promise<void>((resolve) => {
      goOn = resolve
    })
    const slow = spyOn(Bun, 'write').mockImplementation((async (to: string, body: Uint8Array) => {
      if (String(to).includes('.staged')) {
        held()
        await letGo
      }
      return write(to, body)
    }) as typeof Bun.write)
    const staging = s.again(next)
    await came
    const beside = await Promise.race([
      (async () => {
        const read = await s.h.call(`${V1}/tree/document/root?take=10`)
        await s.make(key(), 'Beside', theirs)
        return read.status
      })(),
      Bun.sleep(1500).then(() => 'not answered meanwhile'),
    ])
    goOn()
    const answered = await staging.finally(() => slow.mockRestore())
    expect(beside).toBe(200)
    expect(answered.status, JSON.stringify(answered.body)).toBe(200)
    expect(await s.heldMedia(workspace)).toEqual({ 'ci03/late.png': 'late' })
  }, 120_000)

  test('a server stopped as another’s file is in place leaves the new one, and staging again is whole (story 1314)', async () => {
    const s = await site()
    const photo = await s.image('Photo')
    await s.rebase()
    const banner = key()
    const withFile = (text: string) =>
      s.bundle((c) => c.image(photo, banner, 'Banner', 'ci00/banner.png', text))
    const workspace = await s.first(withFile('one'))
    const before = await s.whole(workspace)
    // What a server that stops there does not get to: it puts nothing back.
    const write = Bun.write
    let over = false
    const putBack = spyOn(Bun, 'write').mockImplementation((async (to: string, body: Uint8Array) =>
      over && String(to).includes('.staged') ? 0 : write(to, body)) as typeof Bun.write)
    const other = () => s.stage(withFile('two'), '', undefined, 'CI', 'other')
    expectServerError('The server stops here.')
    const goOn = atStopPoints((point) => {
      if (point !== 'staging:files-held') return
      over = true
      throw new Error('The server stops here.')
    })
    const stopped = await other().catch(() => ({ status: 500 }))
    goOn()
    putBack.mockRestore()
    expect(stopped.status).toBe(500)
    expect(await s.whole(workspace)).toEqual({ ...before, media: { 'ci00/banner.png': 'two' } })
    const again = await other()
    expect(again.status, JSON.stringify(again.body)).toBe(200)
    expect(again.body.workspace).toBe(workspace)
    expect(await s.heldMedia(workspace)).toEqual({ 'ci00/banner.png': 'two' })
  }, 120_000)

  test('one that fails halfway leaves the workspace as it was', async () => {
    const s = await site()
    const photo = await s.image('Photo')
    await s.rebase()
    const workspace = await s.first(s.bundle((c) => c.value(HOME, 'body', 'From CI')))
    await s.edit(HOME, 'title', 'Edited', workspace, 'en-US')
    const before = await s.whole(workspace)
    const next = s.bundle((c) => {
      c.value(HOME, 'body', 'Next')
      c.files.set(VIEW, view(['// CI', ...LINES]))
      c.image(photo, key(), 'Logo', 'ci01/logo.png', 'logo')
    })
    const failing = spyOn(ChangeSourceRepository.prototype, 'staged').mockImplementation(() => {
      throw new Error('halfway')
    })
    expectServerError('threw: Error: halfway')
    const answered = await s.again(next).catch(() => ({ status: 500 }))
    const calls = failing.mock.calls.length
    failing.mockRestore()
    expect(calls).toBe(1)
    expect(answered.status).toBe(500)
    expect(await s.whole(workspace)).toEqual(before)
    await updated(s, workspace, next)
  }, 120_000)

  test('on a server that may not write now, or no longer half way, it is refused and the workspace is as it was (story 860)', async () => {
    const s = await site()
    const photo = await s.image('Photo')
    await s.rebase()
    const workspace = await s.first(s.bundle((c) => c.value(HOME, 'body', 'From CI')))
    await s.edit(HOME, 'title', 'Edited', workspace, 'en-US')
    const next = s.bundle((c) => {
      c.value(HOME, 'body', 'Next')
      c.files.set(VIEW, view(['// CI', ...LINES]))
      c.image(photo, key(), 'Logo', 'ci01/logo.png', 'logo')
    })
    const before = await s.whole(workspace)
    const answer = { code: 'editing-paused', message: 'Editing is paused, so nothing was changed' }

    await pauseWrites(s.db, { reason: 'a restore' })
    for (const stage of [s.again, s.stage]) {
      const refused = await stage(next)
      expect(refused.status, JSON.stringify(refused.body)).toBe(503)
      expect(refused.body).toMatchObject({ ...answer, detail: 'a restore' })
    }
    await resumeWrites(s.db)
    expect(await s.whole(workspace)).toEqual(before)

    const node = { version: '0.1.0', revision: '0' }
    const failing = spyOn(DocumentRepository.prototype, 'make').mockImplementation(async () => {
      throw new WriteRejectedError(node, { version: '9.0.0', revision: '0' })
    })
    try {
      const refused = await s.again(next)
      expect(refused.status, JSON.stringify(refused.body)).toBe(503)
      expect(refused.body).toMatchObject({ code: 'server-behind' })
    } finally {
      failing.mockRestore()
    }
    expect(await s.whole(workspace)).toEqual(before)
    await updated(s, workspace, next)
  }, 120_000)

  test('one that would replace a workspace leaves it there where it is refused half way (story 860)', async () => {
    const s = await site()
    const news = key()
    const staging = (body: string) => s.bundle((c) => c.add(news, 'News', { body }))
    const first = await s.stage(staging('One'))
    expect(first.status, JSON.stringify(first.body)).toBe(200)
    const old = first.body.workspace as string
    const before = await s.whole(old)
    const node = { version: '0.1.0', revision: '0' }
    const failing = spyOn(DocumentRepository.prototype, 'make').mockImplementation(async () => {
      throw new WriteRejectedError(node, { version: '9.0.0', revision: '0' })
    })
    try {
      expect((await s.stage(staging('Two'))).status).toBe(503)
    } finally {
      failing.mockRestore()
    }
    expect(await s.whole(old)).toEqual(before)
    const second = await s.stage(staging('Two'))
    expect(second.status, JSON.stringify(second.body)).toBe(200)
    expect(await s.workspaces.byKey(old)).toBeUndefined()
    expect(await s.field(news, 'body', second.body.workspace as string)).toBe('Two')
  }, 120_000)

  test('a staging from before the upgrade, which kept no order, is measured from all the same', async () => {
    const s = await site()
    const [a, b] = [key(), key()]
    const workspace = await s.first(
      s.bundle((c) => {
        c.add(a, 'A', { parent: HOME, sortOrder: 0 })
        c.add(b, 'B', { parent: HOME, sortOrder: 1 })
        c.value(HOME, 'body', 'From CI')
      }),
    )
    const id = await s.idOf(workspace)
    const row = await s.db.q
      .selectFrom('change_source_staged')
      .selectAll()
      .where('workspace_id', '=', id)
      .executeTakeFirst()
    const { change: _c, prune: _p, orders: _o, ...old } = JSON.parse(String(row?.snapshot))
    await s.db.q
      .updateTable('change_source_staged')
      .set({ snapshot: JSON.stringify(old) })
      .where('workspace_id', '=', id)
      .execute()
    await s.edit(HOME, 'title', 'Edited', workspace, 'en-US')
    const body = await updated(
      s,
      workspace,
      s.bundle((c) => {
        c.add(b, 'B', { parent: HOME, sortOrder: 0 })
        c.add(a, 'A', { parent: HOME, sortOrder: 1 })
        c.value(HOME, 'body', 'Next')
      }),
    )
    expect(await s.field(HOME, 'body', workspace)).toBe('Next')
    expect(await s.field(HOME, 'title', workspace, 'en-US')).toBe('Edited')
    expect(await s.orderIn(workspace, HOME)).toEqual(['A', 'B'])
    expect(body.notes?.map((n) => n.says)).toEqual([
      'The order of the pages under "Home" was left as it is in the workspace.',
    ])
    expect((await s.workspaces.byKey(workspace))?.stagedChanges).toHaveLength(1)
  }, 120_000)
})

test('a page is placed after the nearest before it that is there, else before the nearest after', () => {
  expect(placedIn(['a', 'c'], 'b', ['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
  expect(placedIn(['c'], 'b', ['a', 'b', 'c'])).toEqual(['b', 'c'])
  expect(placedIn(['x'], 'b', ['a', 'b', 'c'])).toBeUndefined()
})

describe(`a source staged again where nobody has opened its workspace (story 843, ${dialectUnderTest})`, () => {
  test('it is replaced, as without the option, and stays locked, each time', async () => {
    const s = await site()
    const [news, photo] = [key(), await s.image('Photo')]
    await s.rebase()
    const one = (c: Checkout) => {
      c.value(HOME, 'body', 'From CI')
      c.add(news, 'News')
      c.files.set(VIEW, view(['// zero', ...LINES]))
      c.image(photo, key(), 'Banner', 'ci00/banner.png', 'one')
    }
    const first = await s.again(s.bundle(one))
    expect(first.status, JSON.stringify(first.body)).toBe(200)
    expect(first.body).toMatchObject({ opened: true, replaced: false })
    const old = first.body.workspace as string
    // Main has moved on beside what it holds, which a merge into it would refuse.
    await s.edit(HOME, 'title', 'In Main', undefined, 'en-US')

    const two = (c: Checkout) => {
      c.value(HOME, 'body', 'From CI again')
      c.add(news, 'News again')
    }
    const before = await s.whole(old)
    const checked = await s.again(s.bundle(two), '&check=true')
    expect(checked.status, JSON.stringify(checked.body)).toBe(200)
    expect(checked.body).toMatchObject({ workspace: null, opened: true, replaced: true, kept: [] })
    expect(await s.whole(old)).toEqual(before)

    let last = old
    for (let time = 0; time < 2; time++) {
      const done = await s.again(s.bundle(two))
      expect(done.status, JSON.stringify(done.body)).toBe(200)
      expect(done.body).toMatchObject({ opened: true, replaced: true, kept: [] })
      const now = done.body.workspace as string
      expect(now).not.toBe(last)
      expect(await s.workspaces.byKey(last)).toBeUndefined()
      expect(await s.heldMedia(last)).toEqual({})
      expect(await s.workspaces.byKey(now)).toMatchObject({ name: 'CI', stagedAsCame: true })
      expect(await s.field(HOME, 'body', now)).toBe('From CI again')
      expect((await s.read(news, now))?.variants[0]?.name).toBe('News again')
      expect(await s.textOf(now, VIEW)).toBe(view())
      last = now
    }

    // Opened, the next is merged, measured from the one that replaced it.
    await s.editable(last)
    await s.edit(news, 'title', 'Nyheder', last, 'da-DK')
    const merged = await updated(
      s,
      last,
      s.bundle((c) => {
        two(c)
        c.value(HOME, 'body', 'A third time')
      }),
    )
    expect(merged).toMatchObject({ replaced: false, kept: [{ key: news }] })
    expect(await s.field(HOME, 'body', last)).toBe('A third time')
    expect(await s.field(news, 'title', last, 'da-DK')).toBe('Nyheder')
  }, 120_000)

  test('one opened between the check and the write is never replaced', async () => {
    const s = await site()
    const bytes = s.bundle((c) => c.value(HOME, 'body', 'From CI'))
    const conflicting = s.bundle((c) => {
      c.value(HOME, 'body', 'Next')
      c.value(HOME, 'title', 'Theirs', 'en-US')
    })
    const workspace = (await s.stage(bytes)).body.workspace as string
    /** The workspace opened, and edited, once staging again has found it as it came. */
    const openedMeanwhile = async (edited: string) => {
      const forUser = WorkspaceRepository.prototype.forUser
      const outside = AsyncLocalStorage.snapshot()
      const spy = spyOn(WorkspaceRepository.prototype, 'forUser')
      spy.mockImplementation(async function (this: WorkspaceRepository, ...args) {
        const found = await forUser.apply(this, args)
        spy.mockRestore()
        expect(found.find((w) => w.key === workspace)?.stagedAsCame).toBe(true)
        await outside(async () => {
          await s.editable(workspace)
          await s.edit(HOME, 'title', edited, workspace, 'en-US')
        })
        return found
      })
      return spy
    }

    const spy = await openedMeanwhile('Edited')
    const merged = await s.again(s.bundle((c) => c.value(HOME, 'body', 'Next')))
    spy.mockRestore()
    expect(merged.status, JSON.stringify(merged.body)).toBe(200)
    expect(merged.body).toMatchObject({
      workspace,
      opened: false,
      replaced: false,
      kept: [{ key: HOME }],
    })
    expect(await s.field(HOME, 'title', workspace, 'en-US')).toBe('Edited')
    expect(await s.field(HOME, 'body', workspace)).toBe('Next')

    // Locked again, and opened as before: what was edited clashes, and it is refused.
    const held = await s.workspaces.byKey(workspace)
    await s.workspaces.setStaged(held?.id as number, held?.stagedChanges ?? [], true)
    const other = await openedMeanwhile('Mine')
    const refusedNow = await s.again(conflicting)
    other.mockRestore()
    expect(refusedNow.status, JSON.stringify(refusedNow.body)).toBe(409)
    expect(refusedNow.body).toMatchObject({ workspace: null, refused: true, replaced: false })
    expect(await s.field(HOME, 'title', workspace, 'en-US')).toBe('Mine')
  }, 120_000)

  test('one being opened as it is replaced is said to be gone', async () => {
    const s = await site()
    const workspace = (await s.stage(s.bundle((c) => c.value(HOME, 'body', 'From CI')))).body
      .workspace as string
    const outside = AsyncLocalStorage.snapshot()
    const discard = WorkspaceRepository.prototype.discard
    let opening: Promise<Response> | undefined
    const spy = spyOn(WorkspaceRepository.prototype, 'discard')
    spy.mockImplementation(async function (this: WorkspaceRepository, ...args) {
      spy.mockRestore()
      opening = outside(() => s.send('POST', `${WORKSPACES}/${workspace}/editable`, {}))
      await discard.apply(this, args)
    })
    const done = await s.again(s.bundle((c) => c.value(HOME, 'body', 'Next')))
    spy.mockRestore()
    expect(done.body, JSON.stringify(done.body)).toMatchObject({ replaced: true })
    expect((await opening)?.status).toBe(404)
    expect(await s.workspaces.byKey(done.body.workspace as string)).toMatchObject({
      stagedAsCame: true,
    })
  }, 60_000)

  test('one that may hold somebody’s work is refused, and left as it was', async () => {
    const s = await site()
    const next = s.bundle((c) => c.value(HOME, 'body', 'Next'))
    const staged = async (into: string) => {
      const done = await s.stage(
        s.bundle((c) => c.value(HOME, 'body', 'From CI')),
        '',
        undefined,
        into,
      )
      expect(done.status, JSON.stringify(done.body)).toBe(200)
      return done.body.workspace as string
    }
    const locked = async (workspace: string) => says(await refused(s, workspace, next))[0]

    // Sent back by an approver: still locked, with what was decided about it.
    let workspace = await staged('CI')
    const requests = new WorkspaceRequestRepository(s.db)
    const sent = await requests.create({
      workspaceId: await s.idOf(workspace),
      sentBy: (await s.workspaces.byKey(workspace))?.ownerKey as string,
      note: null,
      publishAt: null,
      accepted: [],
    })
    await requests.finish(sent.id, 'sent-back', 'Not this one')
    expect(await s.workspaces.byKey(workspace)).toMatchObject({ stagedAsCame: true })
    expect(await locked(workspace)).toStartWith(
      '"CI" is locked and was sent for approval before, so nothing was staged.',
    )
    expect((await requests.forWorkspace(await s.idOf(workspace)))[0]?.state).toBe('sent-back')

    // Commented on.
    workspace = await staged('CI')
    await new PageCommentRepository(s.db).start({
      nodeId: Number((await (await s.inside(workspace)).nodes.byKey(HOME))?.id),
      workspaceId: await s.idOf(workspace),
      author: { key: key(), name: 'Someone' },
      text: 'Not yet',
      property: null,
      languageId: null,
      told: [],
    })
    expect(await locked(workspace)).toStartWith('"CI" is locked and has comments')

    // Staged into one that somebody worked in already, which locked it.
    workspace = await staged('CI')
    await s.workspaces.discard(await s.idOf(workspace))
    const made = await s.ok(await s.send('POST', WORKSPACES, { name: 'CI' }), 201)
    workspace = ((await made.json()) as { key: string }).key
    await s.edit(HOME, 'title', 'Mine', workspace, 'en-US')
    expect(await staged('CI')).toBe(workspace)
    expect(await s.workspaces.byKey(workspace)).toMatchObject({ stagedAsCame: true })
    expect(await locked(workspace)).toStartWith('"CI" is locked and holds other changes')
    expect(await s.field(HOME, 'title', workspace, 'en-US')).toBe('Mine')
  }, 120_000)

  test('a staging that cannot be made leaves the one before it there', async () => {
    const s = await site()
    const workspace = (await s.stage(s.bundle((c) => c.value(HOME, 'body', 'From CI')))).body
      .workspace as string
    await refused(
      s,
      workspace,
      s.bundle((c) => {
        c.value(HOME, 'body', 'Next')
        c.files.set(TYPE, typeText("\n    broken: { type: 'nothing', name: 'Broken' },"))
      }),
    )
    const owner = (await s.workspaces.byKey(workspace))?.ownerKey as string
    const open = (await s.workspaces.forUser(owner)).filter((w) => w.state === 'open')
    expect(open.map((w) => w.key)).toEqual([workspace])
  }, 60_000)

  test('one staged before 0.114.0 is replaced where it holds only what was staged', async () => {
    const s = await site()
    const older = async (workspace: string) => {
      const sources = new ChangeSourceRepository(s.db)
      const id = await s.idOf(workspace)
      const last = JSON.parse((await sources.stagedIn(id))?.snapshot as string)
      expect(last.alone).toBe(true)
      const { alone: _, ...rest } = last
      await sources.staged(id, 'ci', JSON.stringify(rest))
    }
    const news = key()
    const one = (c: Checkout) => {
      c.value(HOME, 'body', 'From CI')
      c.add(news, 'News')
    }
    const next = s.bundle((c) => {
      one(c)
      c.value(HOME, 'body', 'Next')
    })
    const workspace = (await s.stage(s.bundle(one))).body.workspace as string
    await older(workspace)
    const done = await s.again(next)
    expect(done.body, JSON.stringify(done.body)).toMatchObject({ replaced: true })
    const now = done.body.workspace as string
    await older(now)
    await s.write(now, VIEW, view(['// mine', ...LINES]))
    expect(says(await refused(s, now, next))[0]).toContain('holds other changes')
  }, 60_000)

  test('someone who shares it and does not own it can’t replace it', async () => {
    const s = await site()
    const workspace = (await s.stage(s.bundle((c) => c.value(HOME, 'body', 'From CI')))).body
      .workspace as string
    const groups = new UserGroupRepository(s.db)
    const editors = await groups.byAlias('editor')
    await groups.save({
      ...(editors as NonNullable<typeof editors>),
      permissions: [...(editors?.permissions ?? []), RemotePermissions.ApplyChanges],
    })
    const member = await signInAsGroup(s.h, 'editor')
    const { id } = await member.json<{ id: string }>(`${V1}/user/current`)
    await s.workspaces.addMember(await s.idOf(workspace), id)
    const next = s.bundle((c) => c.value(HOME, 'body', 'Next'))
    const answered = await s.again(next, '', await member.bearer())
    expect(answered.status, JSON.stringify(answered.body)).toBe(409)
    expect(says(answered.body)[0]).toStartWith('"CI" is locked, so nothing was staged.')
    expect(await s.field(HOME, 'body', workspace)).toBe('From CI')
  }, 60_000)
})
