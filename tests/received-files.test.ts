/**
 * Story 548: the files a live site received, and a copy added to its working copy's media by
 * hand. The live site's `received-files` routes (entry files and media made there, newest
 * first, by the account's rights; the audit written as a file is read for Media), and two
 * sites: the working copy's `<backoffice>/crombolo/api/live/received…` passing them through as
 * the person, and Add to Media making a media item where that person's upload would go.
 *
 * The live site in the two-site tests runs on SQLite whatever the suite's dialect, as in
 * live-published-sites.test.ts: two sites cannot share the suite's one Postgres database.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management'
import { BUILT_IN_FORM_TYPES, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  AuditLog,
  type FormEntry,
  FormEntryRepository,
  MediaAccessRepository,
  NodeRepository,
} from '@crombolo/data'
import {
  type CromboloConfig,
  encodePng,
  RECEIVED_FILES,
  REMOTE_API_PATH,
  REMOTE_DISCOVERY_PATH,
} from '@crombolo/server'
import { writtenEntryForm } from '../packages/server/src/entry-forms.ts'
import {
  ADDED_TO_LIBRARY,
  addedDetail,
  mayShowReceived,
  readAddedDetail,
  receivedFrom,
} from '../packages/server/src/live-received.ts'
import { MediaFileStore } from '../packages/server/src/media-files.ts'
import {
  createReceivedRoutes,
  entryFileId,
  entryFiles,
  extensionOfDetail,
  parseReceivedId,
} from '../packages/server/src/remote-received.ts'
import { dialectUnderTest } from './support/db.ts'
import { withFormsBefore } from './support/forms-before.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

withFormsBefore()

const CONTACT_KEY = '9c4a7d1e-0548-4b2a-9f31-6d8e2c5a7b40'
const NEWSLETTER_KEY = '9c4a7d1e-1548-4b2a-9f31-6d8e2c5a7b40'
const CLIENT = { id: 'crombolo-back-office-548', secret: 'a-working-copy-secret-548' }
const LIVE = `${BACKOFFICE}/crombolo/api/live/received`

const CONTACT = `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  key: '${CONTACT_KEY}',
  name: 'Contact us',
  pages: [
    {
      groups: [
        {
          fields: [
            { alias: 'email', type: 'email', caption: 'Email address' },
            { alias: 'cv', type: 'fileUpload', caption: 'CV' },
            { alias: 'passport', type: 'fileUpload', caption: 'Passport', sensitive: true },
          ],
        },
      ],
    },
  ],
})
`

const NEWSLETTER = `import { form } from '@crombolo/crombolo/schema'

export const newsletter = form({
  key: '${NEWSLETTER_KEY}',
  name: 'Newsletter',
  pages: [{ groups: [{ fields: [{ alias: 'email', type: 'email', caption: 'Email address' }] }] }],
})
`

const REMOTE = {
  enabled: true,
  environment: 'live',
  protected: false,
  approvals: false,
  maxUploadBytes: 16 * 1024 ** 2,
  access: 'content',
} as const

const open: Harness[] = []
const served: Array<ReturnType<typeof Bun.serve>> = []
const dirs: string[] = []
afterEach(async () => {
  while (served.length > 0) served.pop()?.stop(true)
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}, 30_000)

type Received = {
  id: string
  name: string
  bytes: number
  mime: string
  at: string
  from:
    | { kind: 'form'; form: { key: string; name: string }; entry: { id: string } }
    | { kind: 'member'; name: string }
    | { kind: 'extension'; name: string; member?: string }
  sensitive: boolean
  mediaKey?: string
  chain?: string[]
  added?: Array<{ at: string; by: string; folder: string; mediaKey: string; link: string }>
}
type Listed = { total: number; items: Received[] }

const pause = () => new Promise((resolve) => setTimeout(resolve, 15))

async function site(config: Partial<CromboloConfig> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'received-files-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/forms/contactUs.form.ts': CONTACT,
    'components/forms/newsletter.form.ts': NEWSLETTER,
  })
  const mediaDir = join(root, 'media')
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir,
      ...config,
    },
  })
  open.push(h)
  const store = new MediaFileStore(mediaDir)
  const entries = new FormEntryRepository(h.server.db)
  /** A file placed in the media store as a form upload is: no media item, only an address. */
  const placed = async (name: string, text: string) => {
    const id = crypto.randomUUID()
    await store.saveTemporary(id, new File([text], name))
    return (await store.place(id))?.src as string
  }
  const entry = (formKey: string, values: FormEntry['values']) =>
    entries.create({
      formKey,
      formAlias: formKey === CONTACT_KEY ? 'contactUs' : 'newsletter',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [{ fieldAlias: 'email', values: ['jo@example.com'] }, ...values],
    })
  const image = async (name: string, parent: string | null = null) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set(
      'File',
      new File(
        [
          encodePng({
            width: 4,
            height: 4,
            data: new Uint8Array(64).fill(200),
          }) as Uint8Array<ArrayBuffer>,
        ],
        `${name}.png`,
      ),
    )
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    const made = await h.post(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
      parent: parent ? { id: parent } : null,
      values: [
        {
          alias: 'umbracoFile',
          culture: null,
          segment: null,
          value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
        },
      ],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const folder = async (name: string) => {
    const made = await h.post(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  /** An image a member made here, through an extension when one is named. */
  const upload = async (name: string, extension?: string) => {
    const key = await image(name)
    const member = crypto.randomUUID()
    await new MediaAccessRepository(h.server.db).setCreator(key, member)
    if (extension)
      await new AuditLog(h.server.db).record({
        category: 'media',
        action: 'Create',
        source: 'request',
        entityType: 'Media',
        entityKey: key,
        detail: `A member, through ${extension} (${member})`,
      })
    return key
  }
  const remote = (by: Harness, path: string) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/${path}`, {
        headers: { cookie: by.cookie() },
      }),
    )
  return { h, root, store, entries, placed, entry, image, folder, upload, remote }
}

/** A client in a group holding these sections and verbs. */
async function asGroup(h: Harness, alias: string, sections: string[], permissions: string[]) {
  const created = await h.post(`${V1}/user-group`, {
    name: alias,
    alias,
    sections,
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: permissions,
    permissions: [],
  })
  if (created.status !== 201) throw new Error(`group ${created.status}: ${await created.text()}`)
  const signed = await signInAsGroup(h, alias, `${alias}@example.com`)
  open.push(signed)
  return signed
}

const MEDIA_GROUP = [
  ['Umb.Section.Content', 'Umb.Section.Media'],
  ['Crombolo.Media.Read', 'Crombolo.Media.Update'],
]

describe('received files: the pure parts (story 548)', () => {
  test('ids name an entry’s nth file or a media item', () => {
    const entry = '0f4a3e2d-1c2b-4a59-8e7f-000000000548'
    expect(entryFileId(entry, 2)).toBe(`e-${entry}-2`)
    expect(parseReceivedId(`e-${entry}-2`)).toEqual({ kind: 'entry', entryId: entry, n: 2 })
    expect(parseReceivedId(`m-${entry}`)).toEqual({ kind: 'media', key: entry })
    expect(parseReceivedId('e-nonsense-1')).toBeUndefined()
    expect(parseReceivedId(`x-${entry}`)).toBeUndefined()
  })

  test('an entry’s files are numbered in field order, each with its field’s sensitivity', () => {
    const form = {
      key: CONTACT_KEY,
      alias: 'contactUs',
      name: 'Contact us',
      pages: [
        {
          groups: [
            {
              fields: [
                { alias: 'cv', type: 'fileUpload' },
                { alias: 'passport', type: 'fileUpload', sensitive: true },
                { alias: 'email', type: 'email' },
              ],
            },
          ],
        },
      ],
    } as never
    const entry = {
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      createDate: new Date('2026-12-01T00:00:00Z'),
      values: [
        { fieldAlias: 'passport', values: ['/media/b/p.pdf'] },
        { fieldAlias: 'cv', values: ['/media/a/one.pdf', '/media/a/two.pdf'] },
        { fieldAlias: 'email', values: ['/not-a-file'] },
      ],
    } as never
    expect(
      entryFiles(writtenEntryForm(form, BUILT_IN_FORM_TYPES), entry).map((file) => [
        file.id.slice(-1),
        file.src,
        file.sensitive,
      ]),
    ).toEqual([
      ['0', '/media/a/one.pdf', false],
      ['1', '/media/a/two.pdf', false],
      ['2', '/media/b/p.pdf', true],
    ])
  })

  test('the extension a member’s upload came through is read from its Create entry', () => {
    expect(extensionOfDetail('A member, through Gallery (abc)')).toBe('Gallery')
    expect(extensionOfDetail('A member (abc)')).toBeUndefined()
    expect(extensionOfDetail(null)).toBeUndefined()
  })

  test('this site’s audit detail names the received id and the folder, and is read back', () => {
    const detail = addedDetail(
      'Live',
      {
        id: 'm-1',
        name: 'cv.pdf',
        from: { kind: 'form', form: { key: 'k', name: 'Contact us' }, entry: { id: 'e' } },
      },
      'Job "applications"',
    )
    expect(detail).toBe(
      'From Live: cv.pdf, sent with an entry to Contact us (received m-1), to "Job applications"',
    )
    expect(readAddedDetail(`${detail}, while viewing as Editors`)).toEqual({
      id: 'm-1',
      folder: 'Job applications',
    })
    expect(readAddedDetail('Something else')).toBeUndefined()
  })

  test('who may see which kind, and where a list draws from', () => {
    const person = (permissions: string[], sections: string[] = []) =>
      ({
        isAdmin: false,
        permissions,
        allowedSections: sections,
        groups: [{ alias: 'g', defaults: permissions }],
        startNodes: { media: { root: true, keys: [] }, document: { root: true, keys: [] } },
      }) as unknown as Principal
    const reader = person(['Crombolo.FormEntry.Read'])
    const media = person(['Crombolo.Media.Read'], ['Umb.Section.Media'])
    const fromForm = {
      from: { kind: 'form' as const, form: { key: 'k', name: 'n' }, entry: { id: 'e' } },
      sensitive: false,
    }
    expect(mayShowReceived(reader, fromForm)).toBe(true)
    expect(mayShowReceived(reader, { ...fromForm, sensitive: true })).toBe(false)
    expect(mayShowReceived(media, fromForm)).toBe(false)
    const made = {
      from: { kind: 'member' as const, name: 'Jo' },
      sensitive: false,
      mediaKey: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      chain: [],
    }
    expect(mayShowReceived(media, made)).toBe(true)
    expect(mayShowReceived(reader, made)).toBe(false)
    expect(receivedFrom(reader, null)).toEqual({ from: 'forms' })
    expect(receivedFrom(media, null)).toEqual({ from: 'media' })
    expect(receivedFrom(reader, 'media')).toBeUndefined()
    expect(receivedFrom(person([]), null)).toBeUndefined()
  })
})

describe(`the live site's received-files routes (${dialectUnderTest}, story 548)`, () => {
  test('list entry files and media made there together, newest first, paged and filtered', async () => {
    const s = await site({ remote: REMOTE })
    const discovery = (await (
      await s.h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain(RECEIVED_FILES)

    const cv = await s.placed('cv.txt', 'my cv')
    const passport = await s.placed('passport.txt', 'secret')
    const first = await s.entry(CONTACT_KEY, [
      { fieldAlias: 'cv', values: [cv] },
      { fieldAlias: 'passport', values: [passport] },
    ])
    await pause()
    const made = await s.upload('holiday', 'Gallery')
    await pause()
    const plain = await s.upload('member-photo')
    await s.image('editors-own')
    await s.entry(NEWSLETTER_KEY, [])

    const all = (await (await s.remote(s.h, 'received/files')).json()) as Listed
    expect(all.total).toBe(4)
    expect(all.items.map((item) => item.name)).toEqual([
      'member-photo',
      'holiday',
      'cv.txt',
      'passport.txt',
    ])
    const [photo, holiday, cvFile, passportFile] = all.items as Received[]
    expect(photo).toMatchObject({
      id: `m-${plain}`,
      mediaKey: plain,
      mime: 'image/png',
      sensitive: false,
      from: { kind: 'member', name: 'A member' },
      chain: [],
    })
    expect(photo?.bytes).toBeGreaterThan(0)
    expect(holiday?.from).toEqual({ kind: 'extension', name: 'Gallery' })
    expect(holiday?.mediaKey).toBe(made)
    expect(cvFile).toMatchObject({
      id: entryFileId(first.id, 0),
      bytes: 5,
      sensitive: false,
      from: {
        kind: 'form',
        form: { key: CONTACT_KEY, name: 'Contact us' },
        entry: { id: first.id },
      },
    })
    expect(cvFile?.mime).toStartWith('text/plain')
    expect(cvFile).not.toHaveProperty('mediaKey')
    expect(passportFile).toMatchObject({ id: entryFileId(first.id, 1), sensitive: true })

    const page = (await (await s.remote(s.h, 'received/files?skip=1&take=2')).json()) as Listed
    expect(page.total).toBe(4)
    expect(page.items.map((item) => item.name)).toEqual(['holiday', 'cv.txt'])
    const forms = (await (await s.remote(s.h, 'received/files?from=forms')).json()) as Listed
    expect(forms.items.map((item) => item.name)).toEqual(['cv.txt', 'passport.txt'])
    const one = (await (
      await s.remote(s.h, `received/files?form=${NEWSLETTER_KEY}`)
    ).json()) as Listed
    expect(one.total).toBe(0)
    const media = (await (await s.remote(s.h, 'received/files?from=media')).json()) as Listed
    expect(media.items.map((item) => item.name)).toEqual(['member-photo', 'holiday'])
    const withheld = (await (
      await s.remote(s.h, 'received/files?sensitive=false')
    ).json()) as Listed
    expect(withheld.items.map((item) => item.name)).not.toContain('passport.txt')

    // One by id, and its bytes.
    expect(
      ((await (await s.remote(s.h, `received/files/${cvFile?.id}`)).json()) as Received).name,
    ).toBe('cv.txt')
    const bytes = await s.remote(s.h, `received/files/${cvFile?.id}/file`)
    expect(bytes.status).toBe(200)
    expect(await bytes.text()).toBe('my cv')
    expect(bytes.headers.get('content-disposition')).toBe('attachment; filename="cv.txt"')
    expect(
      (await s.remote(s.h, `received/files/${passportFile?.id}/file?sensitive=false`)).status,
    ).toBe(404)
    expect((await s.remote(s.h, `received/files/m-${crypto.randomUUID()}`)).status).toBe(404)
    expect((await s.remote(s.h, 'received/files/nonsense/file')).status).toBe(404)
  }, 60_000)

  test('follow the account’s rights: Form entries for entry files, sensitive answers, Media', async () => {
    const s = await site({ remote: REMOTE })
    const cv = await s.placed('cv.txt', 'my cv')
    const passport = await s.placed('passport.txt', 'secret')
    await s.entry(CONTACT_KEY, [
      { fieldAlias: 'cv', values: [cv] },
      { fieldAlias: 'passport', values: [passport] },
    ])
    await s.upload('photo')
    const names = async (by: Harness) => {
      const response = await s.remote(by, 'received/files')
      return response.ok
        ? ((await response.json()) as Listed).items.map((item) => item.name)
        : response.status
    }
    const reader = await asGroup(s.h, 'entryReader', [], ['Crombolo.FormEntry.Read'])
    expect(await names(reader)).toEqual(['cv.txt'])
    const sensitive = await asGroup(
      s.h,
      'entrySensitive',
      [],
      ['Crombolo.FormEntry.Read', 'Crombolo.FormEntry.Sensitive'],
    )
    expect(await names(sensitive)).toEqual(['cv.txt', 'passport.txt'])
    const media = await asGroup(s.h, 'mediaPeople', ...(MEDIA_GROUP as [string[], string[]]))
    expect(await names(media)).toEqual(['photo'])
    const writer = await signInAsGroup(s.h, 'writer', 'writer-548@example.com')
    open.push(writer)
    expect(await names(writer)).toBe(403)

    const routes = createReceivedRoutes({
      db: s.h.server.db,
      files: async () => s.store,
      problem: (status, body) => Response.json(body, { status }),
    })
    const ci = { ci: { rule: 'r', claims: {} }, allowedSections: ['Umb.Section.Media'] }
    const url = new URL(`${ORIGIN}/x`)
    const request = new Request(url)
    const answered = await routes.routes.handle(request, 'received/files', {
      request,
      url,
      principal: ci as unknown as Principal,
    })
    expect(answered?.status).toBe(403)
  }, 60_000)

  test('a file read for Media is audited, naming the person and the site; a plain read is not', async () => {
    const s = await site({ remote: REMOTE })
    const cv = await s.placed('cv.txt', 'my cv')
    const sent = await s.entry(CONTACT_KEY, [{ fieldAlias: 'cv', values: [cv] }])
    const id = entryFileId(sent.id, 0)
    const audit = () =>
      new AuditLog(s.h.server.db).query(
        { action: 'Received file added to Media' },
        { skip: 0, take: 10 },
      )
    expect((await s.remote(s.h, `received/files/${id}/file`)).status).toBe(200)
    expect((await audit()).total).toBe(0)
    expect((await s.remote(s.h, `received/files/${id}/file?for=library&site=Staging`)).status).toBe(
      200,
    )
    const [entry] = (await audit()).items
    expect(entry).toMatchObject({
      category: 'content',
      entityType: 'FormEntry',
      entityKey: sent.id,
      entityName: 'cv.txt',
      userName: 'Administrator',
    })
    expect(entry?.detail).toStartWith('Administrator on Staging added cv.txt to their Media')
  }, 60_000)

  test('the audit does not name a sensitive field’s file (story 758)', async () => {
    const s = await site({ remote: REMOTE })
    const passport = await s.placed('passport-jo.txt', 'secret')
    const sent = await s.entry(CONTACT_KEY, [{ fieldAlias: 'passport', values: [passport] }])
    const id = entryFileId(sent.id, 0)
    expect((await s.remote(s.h, `received/files/${id}/file?for=library&site=Staging`)).status).toBe(
      200,
    )
    const { items } = await new AuditLog(s.h.server.db).query(
      { action: 'Received file added to Media' },
      { skip: 0, take: 10 },
    )
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ entityKey: sent.id, entityName: 'Contact us' })
    expect(items[0]?.detail).toStartWith(
      'Administrator on Staging added a sensitive file to their Media',
    )
    expect(JSON.stringify(items)).not.toContain('passport-jo')
  }, 60_000)
})

/** The live site and its working copy, the copy calling it through a front it can age. */
async function sites() {
  const live = await site({
    dialect: 'sqlite',
    sqliteFile: ':memory:',
    apiClient: CLIENT,
    forms: { actorsFrom: [CLIENT.id] },
    remote: REMOTE,
  })
  const front = {
    older: false,
    asked: [] as Array<{ method: string; path: string; acting: string | null }>,
  }
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      const url = new URL(request.url)
      front.asked.push({
        method: request.method,
        path: `${url.pathname}${url.search}`,
        acting: request.headers.get('crombolo-acting-for'),
      })
      const answer = await live.h.server.fetch(request)
      if (!front.older || url.pathname !== REMOTE_DISCOVERY_PATH) return answer
      const found = (await answer.json()) as { capabilities: string[] }
      found.capabilities = found.capabilities.filter((name) => name !== RECEIVED_FILES)
      return Response.json(found)
    },
  })
  served.push(server)
  const copy = await site({
    siteName: 'Staging',
    workspaces: true,
    liveSite: { address: `http://127.0.0.1:${server.port}`, client: CLIENT },
  })
  return { live, copy, front }
}

describe(`two sites: the live site's received files on its working copy (${dialectUnderTest}, story 548)`, () => {
  test('listed as the person may see them, sensitive files kept from those without the right', async () => {
    const { live, copy, front } = await sites()
    const cv = await live.placed('cv.txt', 'my cv')
    const passport = await live.placed('passport.txt', 'secret')
    await live.entry(CONTACT_KEY, [
      { fieldAlias: 'cv', values: [cv] },
      { fieldAlias: 'passport', values: [passport] },
    ])
    await pause()
    await live.upload('photo', 'Gallery')

    const all = await copy.h.json<Listed>(LIVE)
    expect(all.items.map((item) => item.name)).toEqual(['photo', 'cv.txt', 'passport.txt'])
    expect(all.items.every((item) => Array.isArray(item.added) && item.added.length === 0)).toBe(
      true,
    )
    expect((await copy.h.json<Listed>(`${LIVE}?from=media`)).items.map((i) => i.name)).toEqual([
      'photo',
    ])

    const reader = await asGroup(copy.h, 'entryReader', [], ['Crombolo.FormEntry.Read'])
    const read = await reader.json<Listed>(LIVE)
    expect(read.items.map((item) => item.name)).toEqual(['cv.txt'])
    expect((await reader.call(`${LIVE}?from=media`)).status).toBe(403)
    const passportId = all.items.find((item) => item.name === 'passport.txt')?.id
    // Withheld there for someone without sensitive answers here: as if it were not there.
    expect((await reader.call(`${LIVE}/${passportId}`)).status).toBe(404)
    expect((await reader.call(`${LIVE}/${passportId}/file`)).status).toBe(404)

    const writer = await signInAsGroup(copy.h, 'writer', 'writer-548b@example.com')
    open.push(writer)
    expect((await writer.call(LIVE)).status).toBe(403)

    // Every call named the person; none could write there.
    const calls = front.asked.filter((call) => call.path.includes('/received/'))
    expect(calls.length).toBeGreaterThan(0)
    expect(calls.every((call) => call.method === 'GET' && call.acting !== null)).toBe(true)
    // A reader without sensitive answers here asks for none.
    expect(calls.some((call) => call.path.includes('sensitive=false'))).toBe(true)

    // Downloaded through this site, as it is there.
    const cvId = all.items.find((item) => item.name === 'cv.txt')?.id
    const downloaded = await copy.h.call(`${LIVE}/${cvId}/file`)
    expect(downloaded.status).toBe(200)
    expect(await downloaded.text()).toBe('my cv')
  }, 120_000)

  test('Add to Media makes a media item in the person’s workspace, audited on both sites, and may be done again', async () => {
    const { live, copy } = await sites()
    const cv = await live.placed('cv.txt', 'my cv')
    const sent = await live.entry(CONTACT_KEY, [{ fieldAlias: 'cv', values: [cv] }])
    const id = entryFileId(sent.id, 0)
    const target = await copy.folder('Applications')

    const add = (by: Harness, folder: string | null, workspace?: string) =>
      by.call(`${LIVE}/${id}/library`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        body: JSON.stringify({ folder }),
      })

    const opened = await copy.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Hiring' })
    const workspace = ((await opened.json()) as { key: string }).key
    const first = await add(copy.h, target, workspace)
    expect(first.status, await first.clone().text()).toBe(201)
    const made = (await first.json()) as {
      key: string
      name: string
      folder: { key: string; name: string }
      link: string
      workspace?: { key: string; name: string }
    }
    expect(made).toMatchObject({
      name: 'cv.txt',
      folder: { key: target, name: 'Applications' },
      link: `section/content/media/workspace/media/edit/${made.key}`,
    })
    expect(made.workspace?.name).toBe('Hiring')
    const node = await new NodeRepository(copy.h.server.db).byKey(made.key)
    expect(node?.workspaceId).not.toBeNull()
    expect(node?.text).toBe('cv.txt')

    // The original is left as it was, still linked from its entry.
    expect((await live.entries.byId(sent.id))?.values.find((v) => v.fieldAlias === 'cv')).toEqual({
      fieldAlias: 'cv',
      values: [cv],
    })
    expect(await (await live.store.open(cv))?.bytes()).toEqual(new TextEncoder().encode('my cv'))

    // Audited here, naming the person and the source.
    const here = await new AuditLog(copy.h.server.db).query(
      { action: ADDED_TO_LIBRARY },
      { skip: 0, take: 10 },
    )
    expect(here.items[0]).toMatchObject({
      category: 'media',
      entityType: 'Media',
      entityKey: made.key,
      userName: 'Administrator',
    })
    expect(here.items[0]?.detail).toContain(`(received ${id}), to "Applications"`)
    expect(here.items[0]?.detail).toContain('sent with an entry to Contact us')
    // And there, as the file was read.
    const there = await new AuditLog(live.h.server.db).query(
      { action: 'Received file added to Media' },
      { skip: 0, take: 10 },
    )
    expect(there.total).toBe(1)
    expect(there.items[0]?.detail).toStartWith(
      'Administrator on Staging added cv.txt to their Media',
    )
    expect(there.items[0]?.actor?.name).toBe('Administrator')

    // Added before, it says so; a second Add makes another copy, in Main this time.
    const second = await add(copy.h, null)
    expect(second.status, await second.clone().text()).toBe(201)
    const again = (await second.json()) as { key: string; folder: { key: null; name: string } }
    expect(again.folder).toEqual({ key: null, name: 'Media' })
    expect((await new NodeRepository(copy.h.server.db).byKey(again.key))?.workspaceId).toBeNull()
    const listed = await copy.h.json<Listed>(LIVE)
    const added = listed.items.find((item) => item.id === id)?.added ?? []
    expect(added.map((a) => [a.mediaKey, a.folder, a.by])).toEqual([
      [again.key, 'Media', 'Administrator'],
      [made.key, 'Applications', 'Administrator'],
    ])
    expect((await copy.h.json<Received>(`${LIVE}/${id}`)).added).toHaveLength(2)
  }, 120_000)

  test('Add needs the right to make media here; media made there may be added too', async () => {
    const { live, copy } = await sites()
    const photo = await live.upload('photo')
    const reader = await asGroup(copy.h, 'entryReader', [], ['Crombolo.FormEntry.Read'])
    const post = (by: Harness, id: string) =>
      by.call(`${LIVE}/${id}/library`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ folder: null }),
      })
    expect((await post(reader, `m-${photo}`)).status).toBe(403)
    const added = await post(copy.h, `m-${photo}`)
    expect(added.status, await added.clone().text()).toBe(201)
    const { key } = (await added.json()) as { key: string }
    const node = await new NodeRepository(copy.h.server.db).byKey(key)
    expect(node?.text).toBe('photo')
    // Nothing else is ever copied: the live site's other media stays there.
    await live.image('elsewhere')
    const names = (
      await copy.h.json<{ items: Array<{ variants: Array<{ name: string }> }> }>(
        `${V1}/tree/media/root?skip=0&take=100`,
      )
    ).items.map((item) => item.variants[0]?.name)
    expect(names).toEqual(['photo'])
    // Any other method on the live reads is refused.
    expect((await copy.h.call(`${LIVE}/m-${photo}`, { method: 'POST' })).status).toBe(405)
  }, 120_000)

  test('a live site on an older release needs a newer one', async () => {
    const { copy, front } = await sites()
    front.older = true
    const older = await copy.h.call(LIVE)
    expect(older.status).toBe(409)
    expect(await older.json()).toEqual({
      code: 'needs-newer-release',
      title: 'Live site needs a newer release to show the files it received here',
    })
  }, 60_000)
})
