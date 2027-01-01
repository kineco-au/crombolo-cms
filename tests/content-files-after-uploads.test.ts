/** Story 1108: a site's own content files are applied to it once media was uploaded to it. */

import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { MediaFileStore, mediaStoreFor } from '@crombolo/server'
import { dropBesides } from './support/beside.ts'
import { command } from './support/command.ts'
import {
  type ContentFilesSite,
  closeSites,
  contentFilesSite,
} from './support/content-files-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { picture } from './support/media-languages.ts'
import { commandLive } from './support/published.ts'

setDefaultTimeout(90_000)
afterEach(closeSites)
afterAll(dropBesides, 120_000)

const HARBOUR = 'harbour.png'

const envOf = (s: ContentFilesSite) => ({
  ...process.env,
  CROMBOLO_SQLITE_FILE: join(s.root, 'site.sqlite'),
  CROMBOLO_SCHEMA_DIR: join(s.root, 'schema'),
  CROMBOLO_COMPONENTS_DIR: join(s.root, 'components'),
  CROMBOLO_MEDIA_DIR: join(s.root, 'media'),
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
})

function crombolo(s: ContentFilesSite, ...args: string[]) {
  const ran = commandLive(args, { cwd: s.root, env: envOf(s) })
  expect(ran.code, `${args.join(' ')}\n${ran.out}${ran.err}`).toBe(0)
  return ran.out
}

const imported = (s: ContentFilesSite, name: string, bytes: Uint8Array) => {
  writeFileSync(join(s.root, name), bytes)
  crombolo(s, 'media', 'import', name)
}

/** Uploads a file as a client of the Management API does; `more` is what the back office adds. */
async function uploaded(
  s: ContentFilesSite,
  type: string,
  name: string,
  bytes: Uint8Array,
  more: Record<string, unknown> = {},
) {
  const id = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', id)
  form.set('File', new File([bytes as BlobPart], name))
  expect((await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
  const mediaType = await new ContentTypeRepository(s.db, { kind: 'media' }).byAlias(type)
  const made = await s.h.post(`${V1}/media`, {
    mediaType: { id: mediaType?.key },
    parent: null,
    values: [
      {
        alias: 'umbracoFile',
        culture: null,
        segment: null,
        value: { temporaryFileId: id, ...more },
      },
    ],
    variants: [{ culture: null, segment: null, name }],
  })
  expect(made.status).toBe(201)
  return made.headers.get('umb-generated-resource') as string
}
const inBackOffice = { src: '', crops: [], focalPoint: { left: 0.25, top: 0.75 } }

/** Each media item as people have it: what its file holds and not where it is, unless `at`. */
async function media(s: ContentFilesSite, at = false) {
  const files = new MediaFileStore(await mediaStoreFor(s.h.server.config))
  const repo = new DocumentRepository(s.db, {
    kind: 'media',
    nodeState: s.h.server.schema.nodeState,
  })
  const items = []
  for (const [name, key] of await s.listed(ObjectTypes.Media)) {
    const values = []
    for (const { alias, value } of (await repo.byKey(key as string))?.values ?? []) {
      if (alias !== 'umbracoFile') {
        values.push([alias, String(value)])
        continue
      }
      const { src, ...rest } =
        typeof value === 'string' ? { src: value } : (value as { src: string })
      const file = await files.open(src)
      const held = file ? Bun.hash(await file.bytes()).toString(16) : 'gone'
      values.push([alias, held, rest, ...(at ? [src] : [])])
    }
    items.push([name, key, values.sort()])
  }
  return items
}
const stored = (s: ContentFilesSite) =>
  readdirSync(join(s.root, 'media'), { recursive: true, encoding: 'utf8' })
    .filter((path) => !path.startsWith('.'))
    .sort()

const outstanding = (result: Awaited<ReturnType<ContentFilesSite['applying']>>) =>
  result.check.outstanding.map((f) => f.message)

describe(`content files after an upload (story 1108, ${dialectUnderTest})`, () => {
  test('what media import, the back office and the API uploaded is applied to the site as it is', async () => {
    const s = await contentFilesSite()
    imported(s, 'pier.png', picture(6, 4))
    await uploaded(s, 'Image', HARBOUR, picture(5, 3), inBackOffice)
    await uploaded(s, 'Image', 'plain.png', picture(3, 5))
    await uploaded(s, 'File', 'notes.txt', new TextEncoder().encode('Some notes'))
    const [was, files] = [await media(s, true), stored(s)]
    expect(was).toHaveLength(4)

    crombolo(s, 'content', 'export', '--all')
    const said = crombolo(s, 'site', 'apply', '--backup-taken')
    expect(said).toContain('Nothing to import: this site has it already.')
    expect(await media(s, true)).toEqual(was)
    expect(stored(s)).toEqual(files)
    // A second time what the first remembered is compared with.
    expect(crombolo(s, 'site', 'apply', '--backup-taken')).toContain('Nothing to import')
    expect(await media(s, true)).toEqual(was)

    const other = await contentFilesSite()
    await s.writeOut(other.root)
    await other.apply()
    expect(await media(other)).toEqual(await media(s))
    expect((await other.apply()).check.counts).toMatchObject({ create: 0, update: 0 })
  })

  const notes = (text: string) => new TextEncoder().encode(text)
  const fileIn = async (s: ContentFilesSite, name: string) => {
    const [, , values] = (await media(s, true)).find(([of]) => of === name) as unknown as [
      string,
      string,
      unknown[][],
    ]
    return values.find(([alias]) => alias === 'umbracoFile')
  }

  test('a file that isn’t the one here is named, whatever its size, and the one here is kept', async () => {
    const s = await contentFilesSite()
    await uploaded(s, 'File', 'notes.txt', notes('Some notes'))
    await uploaded(s, 'File', 'other.txt', notes('Others'))
    await s.writeOut()
    const [was, other, files] = [
      await fileIn(s, 'notes.txt'),
      await fileIn(s, 'other.txt'),
      stored(s),
    ]
    s.write('media/notes.txt', 'Same notes')
    const { check } = await s.applying()
    expect(check.findings.filter((f) => f.code === 'replaced-here').map((f) => f.message)).toEqual([
      expect.stringMatching(/"notes\.txt".*umbracoFile/),
    ])

    // Put beside the one here, which a revert goes back to.
    const now = await fileIn(s, 'notes.txt')
    expect(now?.[1]).toBe(Bun.hash(notes('Same notes')).toString(16))
    expect(now?.[3]).not.toBe(was?.[3])
    expect(stored(s)).toEqual(expect.arrayContaining(files))
    const here = await new MediaFileStore(await mediaStoreFor(s.h.server.config)).open(
      was?.[3] as string,
    )
    expect(new TextDecoder().decode(await here?.bytes())).toBe('Some notes')
    expect(await fileIn(s, 'other.txt')).toEqual(other)
  })

  test('one changed here and in the files since it was applied is refused, naming it', async () => {
    const s = await contentFilesSite()
    const key = await uploaded(s, 'File', 'notes.txt', notes('Some notes'))
    await uploaded(s, 'File', 'other.txt', notes('Others'))
    await s.writeOut()
    await s.apply()
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([notes('Here notes') as BlobPart], 'notes.txt'))
    expect((await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(
      201,
    )
    const put = await s.h.put(`${V1}/media/${key}`, {
      values: [
        { alias: 'umbracoFile', culture: null, segment: null, value: { temporaryFileId: id } },
      ],
      variants: [{ culture: null, segment: null, name: 'notes.txt' }],
    })
    expect(put.status, await put.clone().text()).toBe(200)
    const was = [await media(s, true), stored(s)]
    s.write('media/notes.txt', 'Same notes')
    const refused = await s.applying()
    expect(refused.runId).toBeUndefined()
    expect(outstanding(refused)).toEqual([
      expect.stringContaining('"notes.txt" is already here and its umbracoFile differs'),
    ])
    expect([await media(s, true), stored(s)]).toEqual(was)
  })

  test('what else its file says is taken, its picture staying where it is', async () => {
    const s = await contentFilesSite()
    await uploaded(s, 'Image', HARBOUR, picture(5, 3), inBackOffice)
    await s.writeOut()
    await s.apply()
    const [[, key, was]] = (await media(s, true)) as [[string, string, unknown[][]]]
    const files = stored(s)
    const sidecar = s.read(`media/${HARBOUR}.ts`)
    s.write(`media/${HARBOUR}.ts`, sidecar.replace(/left: 0?\.25/, 'left: 0.5'))
    expect(s.read(`media/${HARBOUR}.ts`)).not.toBe(sidecar)
    await s.apply()
    const [[, , now]] = (await media(s, true)) as [[string, string, unknown[][]]]
    const file = (values: unknown[][]) => values.find(([alias]) => alias === 'umbracoFile')
    expect(file(now)).toEqual([
      'umbracoFile',
      file(was)?.[1],
      { crops: [], focalPoint: { left: 0.5, top: 0.75 } },
      file(was)?.[3],
    ])
    expect(stored(s)).toEqual(files)

    // Its file changed since it was applied, and not here: the new one is taken.
    writeFileSync(join(s.root, 'content', 'media', HARBOUR), picture(7, 7))
    await s.apply()
    const [[, still, replaced]] = (await media(s)) as [[string, string, unknown[][]]]
    expect(still).toBe(key)
    expect(file(replaced)?.[1]).toBe(Bun.hash(picture(7, 7)).toString(16))
  })

  test('one renamed in the files is given that name', async () => {
    const s = await contentFilesSite()
    const key = await uploaded(s, 'File', 'notes.txt', new TextEncoder().encode('Some notes'))
    await s.writeOut()
    const at = (name: string) => join(s.root, 'content', 'media', name)
    renameSync(at('notes.txt'), at('words.txt'))
    renameSync(at('notes.txt.ts'), at('words.txt.ts'))
    expect(readFileSync(at('words.txt.ts'), 'utf8')).toContain(key)
    await s.apply()
    expect((await media(s)).map(([name, id]) => [name, id])).toEqual([['words.txt', key]])
  })

  test('staged into a workspace, it brings what changed and nothing of its files', async () => {
    const s = await contentFilesSite()
    await uploaded(s, 'Image', HARBOUR, picture(5, 3), inBackOffice)
    await s.writeOut()
    const staged = () => {
      const args = ['site', 'apply', '--workspace', 'Deploy', '--new', '--keep-edits']
      const ran = command(args, { cwd: s.root, env: envOf(s) })
      expect(ran.code, ran.out + ran.err).toBe(0)
    }
    staged()
    expect(crombolo(s, 'workspace', 'list')).not.toContain('Deploy')
    const was = await media(s, true)
    const sidecar = s.read(`media/${HARBOUR}.ts`)
    s.write(`media/${HARBOUR}.ts`, sidecar.replace(/left: 0?\.25/, 'left: 0.5'))
    staged()
    expect(await media(s, true)).toEqual(was)
    crombolo(s, 'workspace', 'publish', 'Deploy', '--yes')
    const text = JSON.stringify(was).replace('"left":0.25', '"left":0.5')
    expect(JSON.stringify(await media(s, true))).toBe(text)
  })
})
