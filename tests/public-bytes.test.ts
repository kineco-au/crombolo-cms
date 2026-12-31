/** Story 1221: the bytes of public files in the media store, streamed both ways and let go once unnamed. */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Db, UNNAMED_KEPT_MS } from '@crombolo/data'
import { fileSystemMediaStore, type MediaStore } from '@crombolo/server'
import {
  hashAhead,
  keptPublicBytes,
  PublicBytesLost,
  publicLineAt,
} from '../packages/server/src/public-bytes.ts'
import { publicTooLarge } from '../packages/server/src/upload-limit.ts'
import { migratedDb } from './support/db.ts'

const open: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const db of open.splice(0)) await db.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'public-bytes-'))
  dirs.push(dir)
  const db = await migratedDb()
  open.push(db)
  const files = fileSystemMediaStore(join(dir, 'media'))
  const whole: string[] = []
  // A store that says who asks for a file whole.
  const store: MediaStore = {
    ...files,
    async get(key) {
      const file = await files.get(key)
      if (!file) return undefined
      const bytes = () => {
        whole.push(key)
        return file.bytes()
      }
      return { ...file, bytes }
    },
  }
  const write = (name: string, text: string) => {
    writeFileSync(join(dir, name), text)
    return join(dir, name)
  }
  return { dir, db, store, whole, write, kept: keptPublicBytes(db, store) }
}

describe('bytes kept', () => {
  test('are put back as they were, and never held whole', async () => {
    const { dir, store, whole, write, kept } = await site()
    const text = 'picture '.repeat(500_000)
    const bytes = await kept.keep(write('a.png', text))
    expect(bytes.size).toBe(text.length)
    await kept.place(bytes, join(dir, 'deep', 'b.png'))
    expect(readFileSync(join(dir, 'deep', 'b.png'), 'utf8')).toBe(text)
    expect(whole).toEqual([])
    expect(await store.list('.public/')).toHaveLength(1)
  })

  test('once each, whoever brings them', async () => {
    const { store, write, kept } = await site()
    const one = await kept.keep(write('a.png', 'same'))
    expect(await kept.keep(write('b.png', 'same'))).toEqual(one)
    await Promise.all(['c', 'd', 'e'].map((name) => kept.keep(write(name, 'other'))))
    expect(await store.list('.public/')).toHaveLength(2)
  })

  test('again where the store lost them', async () => {
    const { dir, store, write, kept } = await site()
    const file = write('a.png', 'lost')
    const bytes = await kept.keep(file)
    for (const key of await store.list('.public/')) await store.delete(key)
    expect(await kept.lacking([bytes])).toEqual([bytes])
    await expect(kept.place(bytes, join(dir, 'b.png'))).rejects.toThrow(PublicBytesLost)
    expect(existsSync(join(dir, 'b.png'))).toBe(false)
    await kept.keep(file)
    await kept.place(bytes, join(dir, 'b.png'))
    expect(readFileSync(join(dir, 'b.png'), 'utf8')).toBe('lost')
  })

  test('damaged in the store are never put in place', async () => {
    const { dir, store, write, kept } = await site()
    const bytes = await kept.keep(write('a.png', 'right'))
    for (const key of await store.list('.public/')) await store.put(key, new Blob(['wrong']))
    await expect(kept.place(bytes, join(dir, 'b.png'))).rejects.toThrow(PublicBytesLost)
    expect(existsSync(join(dir, 'b.png'))).toBe(false)
  })

  test('a file that is there is not written over', async () => {
    const { write, kept } = await site()
    const bytes = await kept.keep(write('a.png', 'mine'))
    const there = write('b.png', 'theirs')
    await expect(kept.place(bytes, there)).rejects.toThrow()
    expect(readFileSync(there, 'utf8')).toBe('theirs')
  })

  test('nothing named goes a day after it came, a file stored for no row with it', async () => {
    const { store, write, kept } = await site()
    await kept.keep(write('a.png', 'unnamed'))
    await store.put(`.public/${'c'.repeat(64)}/${Date.now().toString(36)}-x`, new Blob(['x']))
    await kept.letGo()
    expect(await store.list('.public/')).toHaveLength(2)
    await kept.letGo(new Date(Date.now() + UNNAMED_KEPT_MS + 60_000))
    expect(await store.list('.public/')).toEqual([])
  })
})

test('a file’s line follows its bytes', async () => {
  const { dir, write } = await site()
  const file = write('a.txt', 'one')
  const first = publicLineAt(file)
  await hashAhead([file, join(dir, 'none'), dir])
  expect(publicLineAt(file)).toBe(first)
  write('a.txt', 'another')
  expect(publicLineAt(file)).not.toBe(first)
  expect(publicLineAt(join(dir, 'none'))).toBeNull()
  expect(publicLineAt(dir)).toBeNull()
})

const GB = 1024 ** 3
test.each([
  ['under it', [GB, GB], 8 * GB, undefined],
  ['at it', [8 * GB], 8 * GB, undefined],
  [
    'one over it',
    [1, 9 * GB],
    8 * GB,
    '1.bin is 9 GB. This site takes up to 8 GB (CROMBOLO_REMOTE_MAX_UPLOAD_GB).',
  ],
  [
    'together over it',
    [5 * GB, 5 * GB],
    8 * GB,
    'Its 2 public files are 10 GB together. This site takes up to 8 GB (CROMBOLO_REMOTE_MAX_UPLOAD_GB).',
  ],
  [
    'a fraction',
    [GB],
    GB / 2,
    '0.bin is 1 GB. This site takes up to 512 MB (CROMBOLO_REMOTE_MAX_UPLOAD_GB).',
  ],
] as const)('the limit: %s', (_, sizes, limit, says) => {
  expect(
    publicTooLarge(
      sizes.map((size, n) => ({ path: `${n}.bin`, size })),
      limit,
    ),
  ).toBe(says as string)
})
