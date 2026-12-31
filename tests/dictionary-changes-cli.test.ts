/**
 * Story 864: a dictionary change from the command line is recorded as the back office records one,
 * here and on a hosted site, and `crombolo revert` undoes it.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ChangeRepository, type Db, DictionaryRepository } from '@crombolo/data'
import { commandBeside, type Ran } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { ADMIN, ASKS_MAIN, V1 } from './support/harness.ts'
import { hostedContent } from './support/hosted-content.ts'
import { keepSignIn, localSite, sessionFor, withSiteDb } from './support/local-site.ts'
import { undoneByCommand } from './support/undone.ts'

setDefaultTimeout(180_000)

const FILE = 'content/dictionary.jsonl'
const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

interface Site {
  dir: string
  run(...args: string[]): Promise<Ran>
  use<T>(work: (db: Db) => Promise<T>): Promise<T>
}

/** What the five commands leave behind them, the same wherever they run. */
async function follow({ dir, run, use }: Site) {
  const ok = async (...args: string[]) => {
    const done = await run(...args)
    expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    return done.out
  }
  const changeOf = async (...args: string[]) =>
    (JSON.parse(await ok('dictionary', ...args, '-o', 'json')) as { change: string | null }).change
  const set = (name: string, value: string) =>
    changeOf('set', name, value, '--culture', 'en-US') as Promise<string>
  const recorded = () =>
    use(async (db) => {
      const changes = new ChangeRepository(db)
      const { items } = await changes.list(0, 100)
      const held = []
      for (const { id, madeBy, status } of items)
        for (const item of await changes.itemsOf(id))
          if (item.path === FILE) held.push({ ...item, id, madeBy, status })
      return held
    })
  const words = () =>
    use(async (db) =>
      Object.fromEntries(
        (await new DictionaryRepository(db).all()).map((i) => [
          i.name,
          i.translations.find((t) => t.isoCode === 'en-US')?.translation ?? '',
        ]),
      ),
    )
  const revert = async (id: string) => {
    expect(await ok('revert', id)).toContain('goes back')
    await undoneByCommand((args) => run(...args), id, ['dictionary-item-removed'])
  }

  // The four that change one item gather in one change, as the back office's edits do.
  const first = await set('Greeting', 'Hello')
  expect(await set('Bye', 'Bye')).toBe(first)
  expect(await changeOf('rename', 'Bye', 'Farewell')).toBe(first)
  expect(await changeOf('move', 'Farewell', '--parent', 'Greeting')).toBe(first)
  expect(await changeOf('remove', 'Farewell')).toBe(first)
  const [edit, ...none] = await recorded()
  expect(none).toEqual([])
  expect(edit).toMatchObject({ id: first, status: 'applied', before: '' })
  expect(edit?.madeBy).toBeTruthy()
  expect(edit?.after).toContain('Hello')
  expect(edit?.after).not.toContain('Farewell')
  expect(await ok('changes')).toContain(first)

  // What changed nothing, and a dry run, record nothing.
  expect(await set('Greeting', 'Hello')).toBeNull()
  expect(await changeOf('rename', 'Greeting', 'Greeting')).toBeNull()
  expect(await changeOf('move', 'Greeting', '--top')).toBeNull()
  expect(await changeOf('remove', 'Greeting', '--dry-run')).toBeNull()
  const file = join(dir, 'words.ts')
  writeFileSync(
    file,
    `import { dictionary } from '@crombolo/crombolo/content'\n\nexport default dictionary({ Greeting: { 'en-US': 'Hi' }, Thanks: { 'en-US': 'Thanks' } })\n`,
  )
  expect(await changeOf('import', file, '--dry-run')).toBeNull()
  expect(await recorded()).toEqual([edit as NonNullable<typeof edit>])

  // An import is a change of its own, and what follows it another.
  const brought = (await changeOf('import', file)) as string
  expect(brought).not.toBe(first)
  expect(await changeOf('import', file)).toBeNull()
  expect(await words()).toEqual({ Greeting: 'Hi', Thanks: 'Thanks' })
  await revert(brought)
  expect(await words()).toEqual({ Greeting: 'Hello' })
  const again = (await changeOf('import', file)) as string
  const after = await set('Thanks', 'Thank you')
  expect([first, brought, again]).not.toContain(after)

  // Undone newest first; one with a later change to the dictionary is refused, as anywhere.
  const early = await run('revert', again, '--yes')
  expect(early.code).not.toBe(0)
  expect(await words()).toEqual({ Greeting: 'Hi', Thanks: 'Thank you' })
  await revert(after)
  expect(await words()).toEqual({ Greeting: 'Hi', Thanks: 'Thanks' })
  await revert(again)
  await revert(first)
  expect(await words()).toEqual({})
  return { by: edit?.madeBy, set, recorded, words, revert, file, changeOf }
}

describe('dictionary changes from the command line', () => {
  test(`on a hosted site, beside the back office's (${dialectUnderTest})`, async () => {
    const hosted = await hostedContent()
    cleanup.push(hosted.close)
    const { set, recorded, words, revert, file, changeOf } = await follow({
      dir: hosted.dir,
      run: hosted.run,
      use: (work) => work(hosted.db),
    })
    // One made in the back office by the same person is in the same change.
    const id = await set('Greeting', 'Hello')
    const made = await hosted.h.call(`${V1}/dictionary`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [ASKS_MAIN]: '1' },
      body: JSON.stringify({
        name: 'Bye',
        translations: [{ isoCode: 'en-US', translation: 'Bye' }],
      }),
    })
    expect(made.status).toBe(201)
    expect((await recorded()).filter((c) => c.after?.includes('"Bye"')).map((c) => c.id)).toEqual([
      id,
    ])
    // Someone else's edit after an import is not kept in the change they had open before it.
    const other = await hosted.person('words', { sections: ['translation'] })
    const theirs = async (value: string) => {
      const done = await hosted.runAs(
        other,
        ...['dictionary', 'set', 'Bye', value, '--culture', 'en-US', '-o', 'json'],
      )
      expect(done.code, done.err).toBe(0)
      return (JSON.parse(done.out) as { change: string }).change
    }
    const before = await theirs('Cheerio')
    const brought = (await changeOf('import', file)) as string
    const since = await theirs('So long')
    expect(since).not.toBe(before)
    expect((await hosted.run('revert', brought, '--yes')).code).not.toBe(0)
    await revert(since)
    await revert(brought)
    expect(await words()).toEqual({ Greeting: 'Hello', Bye: 'Cheerio' })
  })

  test('in a site’s own folder, with nobody signed in and with someone', async () => {
    const here = localSite('dictionary-changes')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    const site: Site = {
      dir: here.dir,
      run: (...args) => commandBeside(args, { cwd: here.dir, env: here.env() }),
      use: (work) => withSiteDb(here, work),
    }
    expect((await site.run('types', 'sync')).code).toBe(0)
    const { by, recorded } = await follow(site)
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    const done = await site.run('dictionary', 'set', 'Mine', 'Mine', '--culture', 'en-US')
    expect(done.code, done.err).toBe(0)
    const mine = (await recorded()).find((c) => c.after?.includes('"Mine"'))
    expect(mine?.madeBy).toBeTruthy()
    expect(mine?.madeBy).not.toBe(by)
  })
})
