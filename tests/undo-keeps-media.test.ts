/**
 * Story 1140: an undo of an import written to Main leaves the file of a media item it was told to
 * leave, asks before it puts one over another that came since, and keeps what changed after it asked.
 * One that is staged gives a changed file an address of its own: import-replaces-a-media-file-cli.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import { DictionaryRepository, DocumentRepository } from '@crombolo/data'
import { finishReverts, mediaStoreFor, revertImport, seedKey } from '@crombolo/server'
import type { RevertOptions } from '@crombolo/transfer'
import {
  type ContentFilesSite,
  closeSites,
  contentFilesSite,
  EN,
} from './support/content-files-site.ts'
import { dialectUnderTest } from './support/db.ts'

setDefaultTimeout(90_000)
let watching: (() => void) | undefined
afterEach(async () => {
  watching?.()
  watching = undefined
  await closeSites()
})

const KEY = seedKey('media/harbour.txt')
const ADDRESS = `${KEY.slice(0, 8)}/harbour.txt`
const WORDS = "import { dictionary } from '@crombolo/crombolo/content'\n\nexport default dictionary"

const text = (value: string) => new TextEncoder().encode(value)

/** A site whose own content files brought Harbour and the word Greeting, then others in their place. */
async function site() {
  const s: ContentFilesSite = await contentFilesSite()
  const { db } = s
  const { config } = s.h.server
  const store = await mediaStoreFor(config)
  const given = (name: string, file: string, word: string) => {
    writeFiles(s, {
      'media/harbour.txt': file,
      'media/harbour.txt.ts': `import { media } from '@crombolo/crombolo/content'\n\nexport default media({ name: '${name}' })\n`,
      'dictionary.ts': `${WORDS}({ Greeting: { '${EN}': '${word}' } })\n`,
    })
    return s.applying({ firstContent: true })
  }
  await given('Harbour', 'the first', 'Hello')
  const run = (await given('Harbour at night', 'the second', 'Hello')).runId as string
  const repo = new DocumentRepository(db, { kind: 'media', nodeState: s.h.server.schema.nodeState })
  const words = new DictionaryRepository(db)
  const look = async () => ({
    name: (await repo.byKey(KEY))?.variants[0]?.name,
    file: new TextDecoder().decode(await (await store.get(ADDRESS))?.bytes()),
  })
  expect(await look()).toEqual({ name: 'Harbour at night', file: 'the second' })
  const undo = (answer: Pick<RevertOptions, 'resolutions' | 'resolveAll'> = {}, of = run) =>
    revertImport(db, config, of, { ...answer, nodeId: 'test', mayOpen: 'everyone' }, answer)
  return {
    ...s,
    config,
    run,
    look,
    undo,
    put: (value: string) => store.put(ADDRESS, text(value)),
    say: async (name: string, translation: string) => {
      const translations = [{ isoCode: EN, translation }]
      const found = await words.byName(name)
      const done = found
        ? await words.update(found.key, { name, translations })
        : await words.create({ key: crypto.randomUUID(), name, parentKey: null, translations })
      expect(done).toBe('Success')
    },
    words: async () =>
      Object.fromEntries(
        (await words.all()).map((w) => [w.name, w.translations.map((t) => t.translation).join()]),
      ),
  }
}

function writeFiles(s: ContentFilesSite, files: Record<string, string>) {
  mkdirSync(join(s.root, 'content', 'media'), { recursive: true })
  for (const [path, held] of Object.entries(files))
    writeFileSync(join(s.root, 'content', path), held)
}

const asked = (result: Awaited<ReturnType<typeof revertImport>>) =>
  result.check.outstanding.map(({ code, subjectKey, message }) => [code, subjectKey, message])
const CHANGED = [
  'media-file-changed-since',
  KEY,
  '"Harbour at night" has another file since the import; reverting puts the earlier one back',
]
const FIRST = { name: 'Harbour', file: 'the first' }
const SECOND = { name: 'Harbour at night', file: 'the second' }

describe(`the undo of an import and a media file (${dialectUnderTest}, story 1140)`, () => {
  test('told to leave the item, it leaves its file, and undoing that changes neither', async () => {
    const s = await site()
    const done = await s.undo({ resolutions: { [KEY]: 'skip' } })
    expect(done.runId).toBeDefined()
    expect(await s.look()).toEqual(SECOND)
    expect([done.files?.media, done.files?.mediaKept]).toEqual([undefined, [ADDRESS]])
    const again = await s.undo({}, done.runId)
    expect(asked(again)).toEqual([])
    expect(await s.look()).toEqual(SECOND)
  })

  test('a file changed since is asked about, and stays or goes as it is told', async () => {
    const s = await site()
    await s.put('put there since')
    const refused = await s.undo()
    expect(refused.runId).toBeUndefined()
    expect(asked(refused)).toEqual([CHANGED])
    expect(await s.look()).toEqual({ ...SECOND, file: 'put there since' })

    const done = await s.undo({ resolutions: { [KEY]: 'discard' } })
    expect(done.files?.media).toEqual([ADDRESS])
    expect(await s.look()).toEqual(FIRST)
    // Nothing came since, so putting it back again asks nothing.
    const back = await s.undo({}, done.runId)
    expect(asked(back)).toEqual([])
    expect(await s.look()).toEqual({ ...SECOND, file: 'put there since' })
    await s.put('and another')
    expect(asked(await s.undo({}, back.runId)).map(([code]) => code)).toEqual([
      'media-file-changed-since',
    ])
    const left = await s.undo({ resolveAll: 'skip' }, back.runId)
    expect(left.files?.mediaKept).toEqual([ADDRESS])
    expect(await s.look()).toEqual({ ...SECOND, file: 'and another' })
  })

  test('a run of an earlier release, which doesn’t say what it put, leaves the file of an item it is told to', async () => {
    const s = await site()
    rmSync(join(s.root, '.crombolo', 'transfer', s.run, 'media.json'))
    await s.put('put there since')
    await s.undo({ resolutions: { [KEY]: 'skip' } })
    expect(await s.look()).toEqual({ ...SECOND, file: 'put there since' })
  })

  test('and otherwise puts its own back as it did', async () => {
    const s = await site()
    rmSync(join(s.root, '.crombolo', 'transfer', s.run, 'media.json'))
    await s.put('put there since')
    expect((await s.undo()).files?.media).toEqual([ADDRESS])
    expect(await s.look()).toEqual(FIRST)
  })

  for (const cut of [false, true])
    test(`what changes after it asked stays, and is named${cut ? ', where it is cut short and finished later' : ''}`, async () => {
      const s = await site()
      await s.say('Greeting', 'Hello, put better')
      const meanwhile = async () => {
        await s.put('put there meanwhile')
        await s.say('Farewell', 'Written meanwhile')
      }
      watching = atStopPoints(async (at) => {
        if (at !== 'revert:committed') return
        watching?.()
        if (cut) throw new Error('stopped here')
        await meanwhile()
      })
      const undone = s.undo({ resolveAll: 'discard' })
      if (cut) {
        await expect(undone).rejects.toThrow('stopped here')
        await meanwhile()
      }
      const files = cut ? (await finishReverts(s.db, s.config))[0]?.files : (await undone).files
      expect(files).toMatchObject({ mediaKept: [ADDRESS], wordsKept: ['Farewell'] })
      expect(files?.media).toBeUndefined()
      expect(await s.look()).toEqual({ ...FIRST, file: 'put there meanwhile' })
      expect(await s.words()).toEqual({ Greeting: 'Hello', Farewell: 'Written meanwhile' })
    })
})
