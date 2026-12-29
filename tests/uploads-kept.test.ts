/**
 * Story 963: an upload is there after the save that names it, whatever happens beside or in it.
 * docs/operations.md, "Temporary uploads".
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FILE_CONTENT_TYPE_KEY, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import {
  fileSystemMediaStore,
  MediaFileStore,
  type MediaStore,
  removeUnnamedFileObjects,
} from '@crombolo/server'

import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const MINUTE = 60_000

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

const TYPE = `import { pageType, upload } from '@crombolo/crombolo/schema'

export const download = pageType({
  name: 'Download',
  allowAtRoot: true,
  properties: {
    first: { type: upload, name: 'First' },
    second: { type: upload, name: 'Second' },
  },
})
`

async function site(wrap: (store: MediaStore) => MediaStore = (store) => store) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'uploads-kept-'))
  dirs.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  mkdirSync(join(root, 'components', 'content-types'), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
  writeFileSync(join(root, 'components', 'content-types', 'download.type.ts'), TYPE)
  writeFileSync(join(root, 'components', 'content-types', 'download.tsx'), 'export default () => 1')
  const store = wrap(fileSystemMediaStore(join(root, 'media')))
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaStore: store,
    },
  })
  open.push(h)
  const upload = async (name: string, says: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([says], name))
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    return { temporaryFileId: id }
  }
  const value = (alias: string, body: unknown) => ({
    alias,
    culture: null,
    segment: null,
    value: body,
  })
  const variants = [{ culture: null, segment: null, name: 'notes.pdf' }]
  const page = async (values: Record<string, unknown>) =>
    h.post(`${V1}/document`, {
      documentType: {
        id: (await new ContentTypeRepository(h.server.db).byAlias('download'))?.key,
      },
      parent: null,
      values: Object.entries(values).map(([alias, body]) => value(alias, body)),
      variants,
    })
  const file = (body: unknown) =>
    h.post(`${V1}/document`, {
      documentType: { id: FILE_CONTENT_TYPE_KEY },
      template: null,
      parent: null,
      values: [value('body', body)],
      variants,
    })
  const media = (body: unknown) =>
    h.post(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.File },
      parent: null,
      values: [value('umbracoFile', body)],
      variants,
    })
  /** What an item just made says a value of it is stored as. */
  const srcOf = async (kind: 'document' | 'media', made: Response, alias: string) => {
    const key = made.headers.get('umb-generated-resource')
    const item = await h.json<{ values: Array<{ alias: string; value: { src: string } }> }>(
      `${V1}/${kind}/${key}`,
    )
    return item.values.find((v) => v.alias === alias)?.value.src as string
  }
  const says = async (src: string) => {
    const stored = await store.get(src.replace(/^\/media\//, ''))
    return stored && new TextDecoder().decode(await stored.bytes())
  }
  return { h, store, upload, page, file, media, srcOf, says }
}

describe(`the clean-up of uploads no version names (${dialectUnderTest})`, () => {
  test('leaves one being saved as it runs', async () => {
    let sweep = async () => {}
    const s = await site((store) => ({
      ...store,
      get: (key) => store.get(key),
      delete: (key) => store.delete(key),
      list: (prefix) => store.list(prefix),
      put: async (key, body, options) => {
        await store.put(key, body, options)
        if (key.startsWith('files/')) await sweep()
      },
    }))
    let swept = 0
    sweep = async () => {
      swept++
      await removeUnnamedFileObjects(s.h.server.db, s.store)
    }
    const made = await s.file(await s.upload('notes.pdf', '%PDF one'))
    expect(made.status, await made.clone().text()).toBe(201)
    expect(swept).toBe(1)
    expect(await s.says(await s.srcOf('document', made, 'body'))).toBe('%PDF one')
  })

  test('takes one nothing has named for an hour, and none that is named by then', async () => {
    const s = await site()
    const { db } = s.h.server
    const start = Date.now()
    const at = (minutes: number) => new Date(start + minutes * MINUTE)
    const gone = 'files/00000000-0000-0000-0000-000000000000/1/gone.pdf'
    await s.store.put(gone, new TextEncoder().encode('x'))
    expect(await removeUnnamedFileObjects(db, s.store, at(0))).toBe(0)
    expect(await removeUnnamedFileObjects(db, s.store, at(59))).toBe(0)
    const later = 'files/00000000-0000-0000-0000-000000000000/2/later.pdf'
    await s.store.put(later, new TextEncoder().encode('y'))
    const made = await s.file(await s.upload('notes.pdf', '%PDF'))
    expect(await removeUnnamedFileObjects(db, s.store, at(61))).toBe(1)
    expect(await s.store.get(gone)).toBeUndefined()
    expect(await s.store.get(later)).toBeTruthy()
    expect(await removeUnnamedFileObjects(db, s.store, at(122))).toBe(1)
    expect(await s.says(await s.srcOf('document', made, 'body'))).toBe('%PDF')
    expect(await removeUnnamedFileObjects(db, s.store, at(400))).toBe(0)
  })
})

describe(`a save refused once its upload was placed (${dialectUnderTest})`, () => {
  /** Fails the next save just after its upload is in place. */
  const failingNext = async (method: 'place' | 'placeAt', save: () => Promise<Response>) => {
    const real = MediaFileStore.prototype[method] as (...args: unknown[]) => Promise<unknown>
    const spy = spyOn(MediaFileStore.prototype, method).mockImplementationOnce(async function (
      this: MediaFileStore,
      ...args: unknown[]
    ) {
      await real.apply(this, args)
      throw new Error('the database is busy')
    } as never)
    try {
      return await save()
    } finally {
      spy.mockRestore()
    }
  }

  test('for another upload that has gone, is sent again with the same one', async () => {
    const s = await site()
    const first = await s.upload('first.pdf', 'the first')
    const refused = await s.page({ first, second: { temporaryFileId: crypto.randomUUID() } })
    expect(refused.status).toBe(400)
    const made = await s.page({ first, second: await s.upload('second.pdf', 'the second') })
    expect(made.status, await made.clone().text()).toBe(201)
    expect(await s.says(await s.srcOf('document', made, 'first'))).toBe('the first')
    expect(await s.says(await s.srcOf('document', made, 'second'))).toBe('the second')
  })

  for (const [what, method] of [
    ['page', 'place'],
    ['media', 'place'],
    ['file', 'placeAt'],
  ] as const)
    test(`as the site was busy, is sent again with the same one: ${what}`, async () => {
      const s = await site()
      const upload = await s.upload('notes.pdf', '%PDF')
      const save = () => (what === 'page' ? s.page({ first: upload }) : s[what](upload))
      const refused = await failingNext(method, save).catch(() => undefined)
      expect(refused?.ok ?? false).toBe(false)
      const made = await save()
      expect(made.status, await made.clone().text()).toBe(201)
      const [kind, alias] =
        what === 'page'
          ? (['document', 'first'] as const)
          : what === 'media'
            ? (['media', 'umbracoFile'] as const)
            : (['document', 'body'] as const)
      expect(await s.says(await s.srcOf(kind, made, alias))).toBe('%PDF')
      // Saved, it is used up.
      const left = await s.h.call(`${V1}/temporary-file/${upload.temporaryFileId}`)
      expect(left.status).toBe(404)
    })
})
