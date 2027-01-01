/**
 * Story 860: a staging on a server that may not write now, one behind its database or whose
 * editing is paused, is refused as that and leaves nothing behind, rather than making each page
 * a conflict. What fails for another reason is still a conflict, and is logged.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  appendSchemaState,
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  type NodeSchemaState,
  pauseWrites,
  resumeWrites,
  WorkspaceRepository,
  WriteRejectedError,
  WritesPausedError,
} from '@crombolo/data'
import { encodePng, REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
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

const PAGE_TS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`
const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000860'
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const SECRET = 'the takeover is on Friday'
const REASON = 'restoring Monday’s backup'

interface Answer {
  workspace?: string | null
  refused?: boolean
  code?: string
  title?: string
  detail?: string
  message?: string
  conflicts?: Array<{ item: string; says: string }>
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'staging-refused-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      logsDir: join(root, 'logs'),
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
  const workspaces = new WorkspaceRepository(db)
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
  const page = async (name: string, title: string, workspace?: string, id = crypto.randomUUID()) =>
    ok(
      await send(
        'POST',
        `${V1}/document`,
        {
          id,
          documentType: { id: typeKey },
          parent: null,
          values: [{ alias: 'title', culture: null, segment: null, value: title }],
          variants: [{ culture: null, segment: null, name }],
        },
        workspace,
      ),
      201,
    )
  const image = async (name: string, workspace: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    const png = encodePng({ width: 2, height: 2, data: new Uint8Array(16).fill(200) })
    form.set('File', new File([png as Uint8Array<ArrayBuffer>], `${name}.png`))
    await ok(await h.call(`${V1}/temporary-file`, { method: 'POST', body: form }), 201)
    await ok(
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
          variants: [{ culture: null, segment: null, name }],
        },
        workspace,
      ),
      201,
    )
  }
  const remote = (path: string, init: RequestInit = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  const files = () => {
    const media = join(root, 'media')
    return existsSync(media)
      ? readdirSync(media, { recursive: true, withFileTypes: true })
          .filter((f) => f.isFile())
          .map((f) => join(f.parentPath, f.name))
          .sort()
      : []
  }
  /** A change made in a workspace that is then discarded, as one from another copy of the site. */
  const change = async (name: string, work: (workspace: string) => Promise<unknown>) => {
    const kept = files()
    const { key } = (await (await ok(await send('POST', WORKSPACES, { name }), 201)).json()) as {
      key: string
    }
    await work(key)
    const taken = await ok(await remote(`workspaces/${key}/change`))
    const bytes = new Uint8Array(await taken.arrayBuffer())
    await ok(await send('DELETE', `${WORKSPACES}/${key}`), 204)
    // Its files go once it is answered.
    for (let i = 0; i < 400 && files().some((file) => !kept.includes(file)); i++)
      await Bun.sleep(25)
    expect(files()).toEqual(kept)
    return bytes
  }
  const put = async (bytes: Uint8Array, query = 'stage=true') => {
    const response = await remote(`changes?${query}`, {
      method: 'PUT',
      body: bytes as Uint8Array<ArrayBuffer>,
      headers: {
        'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
        'content-type': 'application/gzip',
      },
    })
    return { status: response.status, body: (await response.json()) as Answer }
  }
  /** Every row a staging may write, and every file it may hold. */
  const whole = async () => {
    const rows = async (table: string) =>
      (
        await db.q
          .selectFrom(table as 'workspace')
          .selectAll()
          .execute()
      )
        .map((r) => JSON.stringify(r))
        .sort()
    return {
      workspaces: await rows('workspace'),
      nodes: await rows('node'),
      versions: await rows('content_version'),
      values: await rows('property_value'),
      pages: await rows('workspace_document'),
      pending: await rows('workspace_pending'),
      files: await rows('workspace_file'),
      media: files(),
    }
  }
  const logged = () => {
    const logs = join(root, 'logs')
    return existsSync(logs)
      ? readdirSync(logs).flatMap((f) =>
          readFileSync(join(logs, f), 'utf8').split('\n').filter(Boolean),
        )
      : []
  }
  await page('Home', 'Welcome', undefined, HOME)
  return { h, db, root, page, image, change, put, whole, logged, send, ok, workspaces }
}

const behind = async (db: Db) => {
  const { version } = await currentSchemaState(db)
  await appendSchemaState(db, { version: `${version}.1`, revision: '9', status: 'current' })
}

/** Whoever may not write now: how it comes to be, what is answered, and the error a write meets. */
const REFUSALS = [
  {
    why: 'behind its database',
    begin: behind,
    answer: {
      status: 503,
      code: 'server-behind',
      title:
        'This server has to be restarted to take the types that were published, so nothing was changed.',
      restart: true,
    },
    error: (node: NodeSchemaState) =>
      new WriteRejectedError(node, { version: '999.0.0', revision: '0' }, 'restart'),
  },
  {
    why: 'whose editing is paused',
    begin: (db: Db) => pauseWrites(db, { reason: REASON }).then(() => {}),
    answer: {
      status: 503,
      code: 'editing-paused',
      title: 'Editing is paused, so nothing was changed',
      detail: REASON,
    },
    error: (node: NodeSchemaState) =>
      new WritesPausedError(node, node, {
        reason: REASON,
        by: null,
        at: new Date().toISOString(),
        until: null,
      }),
  },
]

/** From the page numbered `nth` that is made, `fail` instead. */
function failingFrom(nth: number, fail: () => Error) {
  const make = DocumentRepository.prototype.make
  let made = 0
  return spyOn(DocumentRepository.prototype, 'make').mockImplementation(function (
    this: DocumentRepository,
    ...args: Parameters<typeof make>
  ) {
    made++
    if (made >= nth) throw fail()
    return make.apply(this, args)
  })
}

const NODE = { version: '0.1.0', revision: '0' }
/** Two pages, a picture and a file, which are what one that stops half way may leave. */
const spring = (s: Awaited<ReturnType<typeof site>>) =>
  s.change('Spring', async (w) => {
    await s.page('Offer', 'Half price', w)
    await s.page('Terms', 'Until May', w)
    await s.image('Banner', w)
  })

describe(`a staging on a server that may not write now (story 860, ${dialectUnderTest})`, () => {
  for (const { why, begin, answer, error } of REFUSALS) {
    test(`${why}: staged, checked or applied, it is refused and nothing is made`, async () => {
      const s = await site()
      const bytes = await spring(s)
      await begin(s.db)
      const before = await s.whole()
      const opened = spyOn(WorkspaceRepository.prototype, 'open')
      try {
        for (const query of ['stage=true', 'check=true', '']) {
          const { status, body } = await s.put(bytes, query)
          expect({ status, ...body }, query).toEqual(answer)
        }
        expect(opened).not.toHaveBeenCalled()
      } finally {
        opened.mockRestore()
      }
      expect(await s.whole()).toEqual(before)
    }, 60_000)

    test(`${why} once its workspace is open, nothing of it is left`, async () => {
      const s = await site()
      const bytes = await spring(s)
      const before = await s.whole()
      const open = WorkspaceRepository.prototype.open
      const opened = spyOn(WorkspaceRepository.prototype, 'open').mockImplementation(
        async function (this: WorkspaceRepository, ...args: Parameters<typeof open>) {
          const made = await open.apply(this, args)
          await begin(s.db)
          return made
        },
      )
      const { status, body } = await s.put(bytes).finally(() => opened.mockRestore())
      expect({ status, ...body }).toEqual(answer)
      expect(await s.whole()).toEqual(before)
    }, 60_000)

    test(`${why} part way, a workspace that was there before is as it was`, async () => {
      const s = await site()
      const first = await s.change('Spring', async (w) => {
        await s.page('Offer', 'Half price', w)
        await s.image('Banner', w)
      })
      const staged = await s.put(first)
      expect(staged.status).toBe(200)
      const second = await s.change('Summer', async (w) => {
        await s.page('Prices', 'From ten', w)
        await s.page('Terms', 'Until May', w)
        await s.image('Poster', w)
      })
      const before = await s.whole()
      const making = failingFrom(2, () => error(NODE))
      const { status, body } = await s
        .put(second, `stage=true&into=${staged.body.workspace}`)
        .finally(() => making.mockRestore())
      expect({ status, ...body }).toEqual(answer)
      expect(await s.whole()).toEqual(before)
      const again = await s.put(second, `stage=true&into=${staged.body.workspace}`)
      expect(again).toMatchObject({ status: 200, body: { conflicts: [] } })
    }, 60_000)

    test(`${why} as an applied change publishes, no workspace is left`, async () => {
      const s = await site()
      const bytes = await spring(s)
      const before = await s.whole()
      const setStaged = WorkspaceRepository.prototype.setStaged
      const staged = spyOn(WorkspaceRepository.prototype, 'setStaged').mockImplementation(
        async function (this: WorkspaceRepository, ...args: Parameters<typeof setStaged>) {
          await setStaged.apply(this, args)
          await begin(s.db)
        },
      )
      const { status, body } = await s
        .put(bytes, 'publish=true')
        .finally(() => staged.mockRestore())
      expect({ status, ...body }).toEqual(answer)
      expect(await s.whole()).toEqual(before)
    }, 60_000)
  }

  test('once editing resumes, the same change is staged', async () => {
    const s = await site()
    const bytes = await spring(s)
    await pauseWrites(s.db, { reason: '' })
    const refused = await s.put(bytes)
    expect(refused.status).toBe(503)
    expect(refused.body.detail).toBeUndefined()
    await resumeWrites(s.db)
    expect(await s.put(bytes)).toMatchObject({ status: 200, body: { conflicts: [] } })
  }, 60_000)

  test('any other error is still a conflict, logged with the change, page and step and no content', async () => {
    const s = await site()
    const key = crypto.randomUUID()
    const bytes = await s.change('Spring', (w) => s.page('Offer', SECRET, w, key))
    const making = failingFrom(1, () => new Error(`cannot write ${SECRET}`))
    const { status, body } = await s.put(bytes).finally(() => making.mockRestore())
    expect({ status, ...body }).toMatchObject({
      status: 409,
      conflicts: [{ says: '"Spring": "Offer" could not be made here.' }],
    })
    await Bun.sleep(1_500)
    const lines = s.logged()
    const said = lines.filter((line) => line.includes('could not be staged'))
    expect(said).toHaveLength(1)
    expect(JSON.parse(said[0] as string)).toMatchObject({ '@l': 'Error', page: key, step: 'make' })
    expect(said[0]).toContain('"change"')
    expect(lines.join('\n')).not.toContain(SECRET)
  }, 60_000)

  test('into a workspace that was there, one page that fails is a conflict and the rest are staged', async () => {
    const s = await site()
    const first = await s.put(await s.change('Spring', (w) => s.page('Offer', 'Half price', w)))
    const [terms, prices] = [crypto.randomUUID(), crypto.randomUUID()]
    const second = await s.change('Summer', async (w) => {
      await s.page('Terms', 'Until May', w, terms)
      await s.page('Prices', 'From ten', w, prices)
    })
    const make = DocumentRepository.prototype.make
    const making = spyOn(DocumentRepository.prototype, 'make').mockImplementation(async function (
      this: DocumentRepository,
      ...args: Parameters<typeof make>
    ) {
      const made = await make.apply(this, args)
      if (args[0].variants[0]?.name === 'Terms') throw new Error('after it was written')
      return made
    })
    const { status, body } = await s
      .put(second, `stage=true&into=${first.body.workspace}`)
      .finally(() => making.mockRestore())
    expect({ status, ...body }).toMatchObject({
      status: 409,
      workspace: first.body.workspace,
      conflicts: [{ says: '"Summer": "Terms" could not be made here.' }],
    })
    const { id } = (await s.workspaces.byKey(first.body.workspace as string)) as { id: number }
    const there = new DocumentRepository(s.db, { workspace: id })
    expect((await there.byKey(prices))?.variants[0]?.name).toBe('Prices')
    expect(await there.byKey(terms)).toBeUndefined()
  }, 60_000)
})
