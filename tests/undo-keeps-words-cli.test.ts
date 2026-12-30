/** Story 985: undoing an import asks before it loses words of the dictionary changed since. */
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { DictionaryRepository } from '@crombolo/data'
import { type Cleanup, folderSite } from './support/one-language-sites.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

test('site revert names the words changed since, and keeps or puts back as it is told', async () => {
  const place = await folderSite(cleanup, {}, false)
  const words = () =>
    place.inDb(async (db) =>
      Object.fromEntries(
        (await new DictionaryRepository(db).all()).map((item) => [
          item.name,
          item.translations.map((t) => t.translation).join(),
        ]),
      ),
    )
  const say = (name: string, translation: string) =>
    place.inDb(async (db) => {
      const repo = new DictionaryRepository(db)
      const translations = [{ isoCode: 'en-US', translation }]
      const found = await repo.byName(name)
      const done = found
        ? await repo.update(found.key, { name, translations })
        : await repo.create({ key: crypto.randomUUID(), name, parentKey: null, translations })
      expect(done).toBe('Success')
    })
  await say('Hello', 'Hello from the file')
  await say('Bye', 'Bye from the file')
  const file = join(place.here.dir, 'site-file.tgz')
  const made = await place.run('admin', 'site', 'export', '--out', file)
  expect(made.code, made.err).toBe(0)
  await say('Hello', 'Hello')
  await say('Bye', 'Bye')
  const before = await words()
  const replaced = await place.run('admin', 'site', 'import', file, '--replace', '-o', 'json')
  expect(replaced.code, replaced.err).toBe(0)
  const brought = await words()
  expect(brought).toMatchObject({ Hello: 'Hello from the file', Bye: 'Bye from the file' })

  await say('Hello', 'Hello, put better')
  await say('Since', 'Written since')
  const since = await words()
  const refused = await place.run('admin', 'site', 'revert', '--last')
  expect(refused.code).not.toBe(0)
  expect(`${refused.out}${refused.err}`).toContain('Hello')
  expect(`${refused.out}${refused.err}`).toContain('Since')
  expect(`${refused.out}${refused.err}`).not.toContain('Bye')
  expect(await words()).toEqual(since)

  const kept = await place.run(
    'admin',
    'site',
    'revert',
    '--last',
    '--resolve',
    'dictionary=skip',
    '-o',
    'json',
  )
  expect(kept.code, kept.err).toBe(0)
  expect(await words()).toEqual({
    ...before,
    Hello: 'Hello, put better',
    Since: 'Written since',
  })

  // Nothing was changed since, so undoing that asks nothing.
  const { runId } = JSON.parse(kept.out)
  const again = await place.run('admin', 'site', 'revert', runId, '-o', 'json')
  expect(again.code, again.err).toBe(0)
  expect(await words()).toEqual(since)
  await say('Bye', 'Bye, put better')
  const lost = await place.run(
    'admin',
    'site',
    'revert',
    '--last',
    '--resolve',
    'dictionary=discard',
  )
  expect(lost.code, lost.err).toBe(0)
  expect(await words()).toEqual({ ...before, Hello: 'Hello, put better', Since: 'Written since' })
})

test('words written after an undo was cut short stay as they are, and finishing it names them (story 1140)', async () => {
  const place = await folderSite(cleanup, {}, false)
  const say = (name: string, translation: string) =>
    place.inDb(async (db) => {
      const repo = new DictionaryRepository(db)
      const translations = [{ isoCode: 'en-US', translation }]
      const found = await repo.byName(name)
      const done = found
        ? await repo.update(found.key, { name, translations })
        : await repo.create({ key: crypto.randomUUID(), name, parentKey: null, translations })
      expect(done).toBe('Success')
    })
  const said = () =>
    place.inDb(async (db) =>
      Object.fromEntries(
        (await new DictionaryRepository(db).all()).map((item) => [
          item.name,
          item.translations.map((t) => t.translation).join(),
        ]),
      ),
    )
  await say('Hello', 'Hello from the file')
  await say('Bye', 'Bye from the file')
  const file = join(place.here.dir, 'site-file.tgz')
  const made = await place.run('admin', 'site', 'export', '--out', file)
  expect(made.code, made.err).toBe(0)
  await say('Hello', 'Hello')
  await say('Bye', 'Bye')
  const replaced = await place.run('admin', 'site', 'import', file, '--replace', '-o', 'json')
  expect(replaced.code, replaced.err).toBe(0)

  // Nothing was changed since, so it asks nothing.
  const child = Bun.spawn(
    [
      process.execPath,
      join(import.meta.dir, 'support', 'stops-command.ts'),
      ...['revert:committed', '1', 'site', 'revert', '--last'],
    ],
    { cwd: place.here.dir, env: place.here.env(), stdout: 'pipe', stderr: 'pipe' },
  )
  const why = await new Response(child.stderr).text()
  await child.exited
  expect(child.signalCode, why).toBe('SIGKILL')
  await say('Hello', 'Hello, put better')

  const done = await place.run('admin', 'site', 'revert', '--last')
  expect(done.code, done.err).toBe(0)
  expect(`${done.out}${done.err}`).toContain('left     "Hello" in the dictionary')
  expect(await said()).toEqual({ Hello: 'Hello, put better', Bye: 'Bye' })
})
