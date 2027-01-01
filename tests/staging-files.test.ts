/** Story 1314: the files of a staging, held before its transaction and as they were where it fails. */
import { beforeEach, describe, expect, test } from 'bun:test'
import type { MediaStore } from '@crombolo/server'
import { holdingOf, StagingFiles, stagedKey } from '../packages/server/src/staged-media.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const WORKSPACE = 'aaaa'
const at = (key: string) => stagedKey(WORKSPACE, key)

let files: Map<string, string>
let store: MediaStore
beforeEach(() => {
  files = new Map([[at('a.png'), 'old']])
  store = {
    description: 'memory',
    async get(key) {
      const text = files.get(key)
      if (text === undefined) return undefined
      return {
        ...{ key, size: text.length, etag: text, contentType: 'image/png' },
        bytes: async () => bytes(text),
      }
    },
    async put(key, body) {
      files.set(key, new TextDecoder().decode(body as Uint8Array))
    },
    async delete(key) {
      files.delete(key)
    },
    async list(prefix) {
      return [...files.keys()].filter((key) => key.startsWith(prefix))
    },
  }
})
const now = () => Object.fromEntries([...files].map(([key, text]) => [key.split('/').at(-1), text]))
const came = (key: string, text: string, more: object = {}) => ({
  ...{ workspaceKey: WORKSPACE, key, file: bytes(text) },
  ...more,
})

test.each([
  [{}, false, 'new'],
  [{}, true, 'replaces'],
  [{ onlyInPlace: true }, false, 'left'],
  [{ onlyInPlace: true }, true, 'replaces'],
] as const)('what becomes of a file that came: %o, held already: %p, %s', (file, held, as) => {
  expect(holdingOf(file, held)).toBe(as)
})

describe('the files of a staging', () => {
  const TWO = [came('a.png', 'new'), came('b.png', 'made')]
  const use = async (held: StagingFiles, ...keys: string[]) => {
    held.begun()
    for (const each of TWO)
      if (keys.includes(each.key)) await held.hold(WORKSPACE, each.key, each.file)
  }

  test.each(['before', 'after'] as const)('stand once it does (a place taken %s)', async (when) => {
    const held = new StagingFiles(store, when)
    await held.before(TWO)
    expect(now()).toEqual({ 'a.png': when === 'before' ? 'new' : 'old', 'b.png': 'made' })
    await use(held, 'a.png', 'b.png')
    await held.stands()
    expect(now()).toEqual({ 'a.png': 'new', 'b.png': 'made' })
    // What is let go of later is of a staging that failed, and this one didn't.
    await held.letGo()
    expect(now()).toEqual({ 'a.png': 'new', 'b.png': 'made' })
  })

  test.each(['before', 'after'] as const)('are as they were where it fails (%s)', async (when) => {
    const held = new StagingFiles(store, when)
    await held.before(TWO)
    await use(held, 'a.png', 'b.png')
    await held.letGo()
    expect(now()).toEqual({ 'a.png': 'old' })
  })

  test.each(['before', 'after'] as const)(
    'it came not to need are as they were (%s)',
    async (when) => {
      const held = new StagingFiles(store, when)
      await held.before(TWO)
      // Begun again, it needs fewer.
      await use(held, 'a.png', 'b.png')
      await use(held)
      await held.stands()
      expect(now()).toEqual({ 'a.png': 'old' })
    },
  )

  test('that can’t all be read leave none', async () => {
    const held = new StagingFiles(store, 'before')
    const gone = async () => {
      throw new Error('It changed since.')
    }
    await expect(held.before([...TWO, came('c.png', '', { file: gone })])).rejects.toThrow()
    await held.letGo()
    expect(now()).toEqual({ 'a.png': 'old' })
  })

  test('two for one place leave the last, and where it fails the first that was there', async () => {
    for (const stands of [true, false]) {
      const held = new StagingFiles(store, 'before')
      await held.before([came('a.png', 'one'), came('a.png', 'two')])
      held.begun()
      await held.hold(WORKSPACE, 'a.png', bytes('two'))
      expect(now()).toEqual({ 'a.png': 'two' })
      if (stands) {
        await held.letGo()
        expect(now()).toEqual({ 'a.png': 'old' })
      } else {
        await held.stands()
        expect(now()).toEqual({ 'a.png': 'two' })
      }
    }
  })

  test('nobody foresaw are held as they are asked for', async () => {
    const held = new StagingFiles(store, 'after')
    await held.before([])
    await use(held, 'b.png')
    await held.stands()
    expect(now()).toEqual({ 'a.png': 'old', 'b.png': 'made' })
  })
})
