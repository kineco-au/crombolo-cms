/**
 * Story 1314: a save's upload is copied in the store with no transaction open and no lock held, so
 * the rest of the site goes on however long the copy takes.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  FILE_CONTENT_TYPE_KEY,
  FILE_FOLDER_CONTENT_TYPE_KEY,
  SYSTEM_MEDIA_TYPE_KEYS,
} from '@crombolo/core'
import {
  beforehand,
  ContentBusyError,
  ContentTypeRepository,
  type Db,
  insideTransaction,
  Locks,
  locksHeld,
  TIMES_RUN,
  UserGroupRepository,
  withBeforehand,
  writingIn,
} from '@crombolo/data'
import { fileSystemMediaStore, type MediaStore, uploadsNamed } from '@crombolo/server'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'

const closing: Array<() => unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const LEAFLET = {
  'components/content-types/leaflet.type.ts': `import { blockType, upload } from '@crombolo/crombolo/schema'
export const leaflet = blockType({ name: 'Leaflet', allowInLibrary: true, properties: { body: { type: upload, name: 'Body' } } })
`,
}

/** A site whose store answers a placed file only once it is let. */
async function site() {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'uploads-beside-'))
  closing.push(() => rmSync(dir, { recursive: true, force: true }))
  const store = fileSystemMediaStore(dir)
  const gate = { at: undefined as Promise<void> | undefined, came: () => {} }
  const inside: string[] = []
  let db = (): Db => {
    throw new Error('The site is not made yet.')
  }
  const seen = (what: string, key: string) => {
    // What tidies up after the commit holds the lock still, and no transaction.
    if (writingIn(db()) || (what === 'put' && locksHeld().size > 0)) inside.push(`${what} ${key}`)
  }
  const mediaStore: MediaStore = {
    ...store,
    get: async (key) => {
      seen('get', key)
      return store.get(key)
    },
    list: async (prefix) => {
      seen('list', prefix)
      return store.list(prefix)
    },
    put: async (key, body, options) => {
      seen('put', key)
      if (!key.startsWith('.temp/') && gate.at) {
        gate.came()
        await gate.at
      }
      await store.put(key, body, options)
    },
  }
  const { h, close } = await contentSite({ mediaStore, mediaDir: dir }, LEAFLET)
  closing.push(close)
  db = () => h.server.db
  const upload = async () => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File(['%PDF'], 'notes.pdf'))
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    return { temporaryFileId: id }
  }
  const made = (name: string, type: object, alias?: string, value?: unknown) => ({
    ...type,
    template: null,
    parent: null,
    values: alias ? [{ alias, culture: null, segment: null, value }] : [],
    variants: [{ culture: null, segment: null, name }],
  })
  const FILE = { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.File } }
  const FOLDER = { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } }
  const BODY = { documentType: { id: FILE_CONTENT_TYPE_KEY } }
  const leaflet = async () => ({
    documentType: { id: (await new ContentTypeRepository(h.server.db).byAlias('leaflet'))?.key },
  })
  const media = async (body: unknown) =>
    h.post(`${V1}/media`, made('Notes', FILE, 'umbracoFile', body))
  const under = (parent: string | null, body: object) => ({
    ...body,
    parent: parent === null ? null : { id: parent },
  })
  const folder = async (parent: string | null = null) => {
    const sent = await h.post(`${V1}/media`, under(parent, made('Folder', FOLDER)))
    expect(sent.status).toBe(201)
    return sent.headers.get('umb-generated-resource') as string
  }
  return {
    ...{ h, upload, media, inside, dir },
    folderIn: folder,
    mediaIn: (by: typeof h, parent: string | null, body: unknown) =>
      by.post(`${V1}/media`, under(parent, made('Notes', FILE, 'umbracoFile', body))),
    pageIn: (parent: string, body: unknown) =>
      h.post(`${V1}/document`, under(parent, made('notes.pdf', BODY, 'body', body))),
    /** The files kept for items, as the store's folder has them. */
    placed: () =>
      [...new Bun.Glob('**/*.pdf').scanSync({ cwd: dir, dot: true })].filter(
        (path) => !path.startsWith('.temp'),
      ),
    folder: () => h.post(`${V1}/media`, made('Folder', FOLDER)),
    page: async (body: unknown) => h.post(`${V1}/document`, made('notes.pdf', BODY, 'body', body)),
    item: async (body: unknown) =>
      h.post(`${V1}/element`, made('Leaflet', await leaflet(), 'body', body)),
    tree: () => h.call(`${V1}/tree/media/root?skip=0&take=10`),
    /** What `write` answers, once `meanwhile` has been answered while the store copies. */
    async while<T>(write: () => Promise<Response>, meanwhile: () => Promise<T>, within = 1500) {
      let open = () => {}
      const came = new Promise<void>((resolve) => {
        gate.came = resolve
      })
      gate.at = new Promise<void>((resolve) => {
        open = resolve
      })
      const writing = write()
      try {
        await came
        const late = Bun.sleep(within).then(() => 'not answered meanwhile' as const)
        return { beside: await Promise.race([meanwhile(), late]), written: () => writing }
      } finally {
        open()
        gate.at = undefined
      }
    },
  }
}

describe(`a save whose file takes long to copy (${dialectUnderTest}, story 1314)`, () => {
  test('on a media item: a list is read and another item saved meanwhile', async () => {
    const s = await site()
    const body = await s.upload()
    const done = await s.while(
      () => s.media(body),
      async () => [(await s.tree()).status, (await s.folder()).status],
    )
    expect(done.beside).toEqual([200, 201])
    expect((await done.written()).status).toBe(201)
  })

  for (const [on, write] of [
    ['a page', 'page'],
    ['a Library item', 'item'],
  ] as const)
    test(`on ${on}: the same`, async () => {
      const s = await site()
      const body = await s.upload()
      const done = await s.while(
        () => s[write](body),
        async () => [(await s.tree()).status, (await s.folder()).status],
      )
      expect(done.beside).toEqual([200, 201])
      const written = await done.written()
      expect(written.status, await written.clone().text()).toBe(201)
    })

  test('the store is asked nothing inside a transaction or under a lock', async () => {
    const s = await site()
    for (const write of [s.media, s.page, s.item]) {
      const body = await s.upload()
      s.inside.length = 0
      const written = await write(body)
      expect(written.status, await written.clone().text()).toBe(201)
      expect(s.inside).toEqual([])
    }
  })

  test('one refused copies nothing, and its upload is used by the next', async () => {
    const s = await site()
    const body = await s.upload()
    const missing = { temporaryFileId: crypto.randomUUID() }
    expect((await s.media(missing)).status).toBe(400)
    expect(s.placed()).toEqual([])
    expect((await s.media(body)).status).toBe(201)
    expect(s.placed()).toHaveLength(1)
  })

  test('the file of a page is kept under the page’s own key, made before the copy', async () => {
    const s = await site()
    const made = await s.page(await s.upload())
    const key = made.headers.get('umb-generated-resource') as string
    expect(s.placed()).toEqual([
      expect.stringMatching(new RegExp(`^files/${key}/[0-9]+/notes\\.pdf$`)),
    ])
  })
})

describe(`what has changed while the file was copied (${dialectUnderTest}, story 1314)`, () => {
  test('a folder gone to the bin refuses it: no file stays, and the upload is used again', async () => {
    const s = await site()
    const into = await s.folderIn()
    const body = await s.upload()
    const done = await s.while(
      () => s.mediaIn(s.h, into, body),
      async () =>
        (await s.h.call(`${V1}/media/${into}/move-to-recycle-bin`, { method: 'PUT' })).status,
    )
    expect(done.beside).toBe(200)
    expect((await done.written()).status).toBeGreaterThanOrEqual(400)
    expect(s.placed()).toEqual([])
    expect((await s.media(body)).status).toBe(201)
  })

  test('a page’s parent deleted refuses it, and no file stays', async () => {
    const s = await site()
    const parent = await s.h.post(`${V1}/document`, {
      documentType: { id: FILE_FOLDER_CONTENT_TYPE_KEY },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'downloads' }],
    })
    expect(parent.status, await parent.clone().text()).toBe(201)
    const into = parent.headers.get('umb-generated-resource') as string
    const body = await s.upload()
    const done = await s.while(
      () => s.pageIn(into, body),
      async () =>
        (await s.h.call(`${V1}/document/${into}/move-to-recycle-bin`, { method: 'PUT' })).status,
    )
    expect(done.beside).toBe(200)
    expect((await done.written()).status).toBeGreaterThanOrEqual(400)
    expect(s.placed()).toEqual([])
  })

  test('its workspace published refuses it, and no file stays (story 1330)', async () => {
    const s = await site()
    const call = async (path: string, body: unknown, workspace?: string) =>
      s.h.call(path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        body: JSON.stringify(body),
      })
    const at = `${BACKOFFICE}/crombolo/api/workspaces`
    const opened = await call(at, { name: 'Spring' })
    expect(opened.status, await opened.clone().text()).toBeLessThan(300)
    const { key } = (await opened.json()) as { key: string }
    const page = (type: string, name: string, values: unknown[]) => ({
      documentType: { id: type },
      template: null,
      parent: null,
      values,
      variants: [{ culture: null, segment: null, name }],
    })
    const first = await call(
      `${V1}/document`,
      page(FILE_FOLDER_CONTENT_TYPE_KEY, 'downloads', []),
      key,
    )
    expect(first.status, await first.clone().text()).toBe(201)
    const value = await s.upload()
    const body = { alias: 'body', culture: null, segment: null, value }
    const done = await s.while(
      () => call(`${V1}/document`, page(FILE_CONTENT_TYPE_KEY, 'notes.pdf', [body]), key),
      async () => {
        const published = await call(`${at}/${key}/publish`, { accept: [] })
        return published.ok || (await published.text())
      },
      20_000,
    )
    expect(done.beside).toBe(true)
    const written = await done.written()
    const said = await written.text()
    expect(written.status, said).toBe(409)
    expect(said).toContain('This workspace was published')
    expect(s.placed()).toEqual([])
  }, 60_000)

  test('a folder moved out of where the person may work refuses it', async () => {
    const s = await site()
    const [theirs, other] = [await s.folderIn(), await s.folderIn()]
    const into = await s.folderIn(theirs)
    const groups = new UserGroupRepository(s.h.server.db)
    const editor = await groups.byAlias('editor')
    if (!editor) throw new Error('There is no such group.')
    await groups.save({
      ...editor,
      startNodes: { ...editor.startNodes, media: { root: false, key: theirs } },
    })
    const person = await signInAsGroup(s.h, 'editor')
    const first = await s.mediaIn(person, into, await s.upload())
    expect(first.status, await first.clone().text()).toBe(201)
    const before = s.placed()
    const body = await s.upload()
    const done = await s.while(
      () => s.mediaIn(person, into, body),
      async () =>
        (
          await s.h.call(`${V1}/media/${into}/move`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ target: { id: other } }),
          })
        ).status,
    )
    expect(done.beside).toBe(200)
    expect((await done.written()).status).toBe(403)
    expect(s.placed()).toEqual(before)
  })
})

describe(`work a write asks for beforehand (${dialectUnderTest}, story 1314)`, () => {
  test('is done once, with the transaction undone and the lock free', async () => {
    const { h } = await site()
    const { db } = h.server
    const said: string[] = []
    const value = await withBeforehand(() =>
      db.locks.withLock(Locks.ContentTree, () =>
        db.transaction(async () => {
          said.push('begun')
          return beforehand('one', async () => {
            said.push(`${insideTransaction()} ${locksHeld().size}`)
            return 'done'
          })
        }),
      ),
    )
    expect(value).toBe('done')
    expect(said).toEqual(['begun', 'false 0', 'begun'])
  })

  test('is done where it is asked for, inside a transaction of somebody else’s', async () => {
    const { h } = await site()
    const { db } = h.server
    let begun = 0
    await db.transaction(() =>
      withBeforehand(async () => {
        begun += 1
        expect(await beforehand('one', async () => insideTransaction())).toBe(true)
      }),
    )
    expect(begun).toBe(1)
  })

  test('that fails fails the write', async () => {
    const { h } = await site()
    const { db } = h.server
    const write = withBeforehand(() =>
      db.transaction(() =>
        beforehand('one', async () => {
          throw new Error('The store is away.')
        }),
      ),
    )
    await expect(write).rejects.toThrow('The store is away.')
  })

  test('that is another each time is done so often, and the write is answered as busy', async () => {
    const { h } = await site()
    const { db } = h.server
    const said: string[] = []
    let runs = 0
    const write = withBeforehand(() =>
      db.transaction(async () => {
        runs += 1
        const nth = `${runs}`
        return beforehand(
          nth,
          async () => said.push(`done ${nth}`),
          async () => said.push(`undone ${nth}`),
        )
      }),
    )
    await expect(write).rejects.toBeInstanceOf(ContentBusyError)
    expect(TIMES_RUN).toBe(4)
    expect(runs).toBe(4)
    expect(said).toEqual(['done 1', 'done 2', 'done 3', 'undone 1', 'undone 2', 'undone 3'])
  })

  const UNDONE: Array<[string, { throws?: true; stands?: false; turns?: true }, string[]]> = [
    ['stays for a write that stands', {}, []],
    ['is undone for one that fails', { throws: true }, ['first']],
    ['is undone for one that is refused', { stands: false }, ['first']],
    ['is undone where the write came not to use it', { turns: true }, ['first']],
  ]
  test.each(UNDONE)('%s', async (_, { throws, stands = true, turns }, undone) => {
    const { h } = await site()
    const { db } = h.server
    const said: string[] = []
    let runs = 0
    const ask = (key: string) =>
      beforehand(
        key,
        async () => key,
        async () => said.push(key),
      )
    const write = withBeforehand(
      () =>
        db.transaction(async () => {
          runs += 1
          const got = await ask(turns && runs > 1 ? 'second' : 'first')
          if (throws) throw new Error('Refused')
          return got
        }),
      () => stands,
    )
    await write.catch(() => undefined)
    expect(said).toEqual(undone)
  })

  test('is asked for by one inside another, which runs again from the first', async () => {
    const { h } = await site()
    const { db } = h.server
    const said: string[] = []
    await withBeforehand(async () => {
      said.push('read')
      return withBeforehand(() => db.transaction(() => beforehand('one', async () => 1)))
    })
    expect(said).toEqual(['read', 'read'])
  })
})

describe('the uploads that a save names (story 1314)', () => {
  const editorOf = new Map([
    ['photo', 'Umbraco.ImageCropper'],
    ['document', 'Umbraco.UploadField'],
    ['title', 'Umbraco.TextBox'],
  ])
  const value = (alias: string, body: unknown, culture: string | null = null) => ({
    ...{ alias, culture, segment: null, value: body },
  })
  const CASES: Array<[string, Parameters<typeof uploadsNamed>[0], string[]]> = [
    ['none', [value('photo', { src: '/media/a.png' }), value('title', 'x')], []],
    ['one', [value('photo', { temporaryFileId: 'a' })], ['media:a']],
    [
      'one in two languages, once',
      [
        value('document', { temporaryFileId: 'a' }, 'en'),
        value('document', { temporaryFileId: 'a' }, 'da'),
      ],
      ['media:a'],
    ],
    ['one on a field that takes no file', [value('title', { temporaryFileId: 'a' })], []],
    ['one on a field the type lacks', [value('gone', { temporaryFileId: 'a' })], []],
  ]
  test.each(CASES)('%s', (_, values, named) => {
    expect(uploadsNamed(values, editorOf).map(({ id, as }) => `${as}:${id}`)).toEqual(named)
  })
})
