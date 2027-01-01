/**
 * Story 831: what is made with a key whoever asks chose is made once, however often it is asked
 * for; and the key of anything else is answered as any other conflict, whatever has it.
 */
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management/domain'
import { WorkspaceRepository } from '@crombolo/data'
import { CommandRefusal } from '@crombolo/server'
import * as commands from '@crombolo/server/content-commands'
import { seedKey } from '../packages/server/src/seed/keys.ts'
import { accountOf, askedOf, contentSite, madeBy, someone } from './support/content-site.ts'

setDefaultTimeout(120_000)

const TAKEN = 'Nothing was made: that key is taken.'

let site: Awaited<ReturnType<typeof contentSite>>
let ada: Principal
beforeEach(async () => {
  site = await contentSite()
  ada = someone({ id: await accountOf(site, 'admin', 'ada@example.com') })
})
afterEach(() => site.close())

const as = (person?: Principal, workspace = 'Work') => askedOf(site, person, workspace)
const newKey = () => crypto.randomUUID()
const nodes = async () =>
  Number(
    (
      await site.h.server.db.q
        .selectFrom('node')
        .select((eb) => eb.fn.countAll().as('n'))
        .executeTakeFirstOrThrow()
    ).n,
  )

/** Asked for twice, it answers the same and makes nothing more the second time. */
async function once<T>(work: () => Promise<T>): Promise<T> {
  const first = await work()
  const there = await nodes()
  expect(await work()).toEqual(first)
  expect(await nodes()).toBe(there)
  return first
}

async function refused(work: Promise<unknown>): Promise<[string, string, unknown]> {
  const error = await work.then(
    () => undefined,
    (error: unknown) => error,
  )
  if (!(error instanceof CommandRefusal)) throw error ?? new Error('It was not refused.')
  return [error.kind, error.message, error.hint ?? error.details]
}

const page = (person: Principal | undefined, path: string, more: object = {}, workspace?: string) =>
  commands.newContent(as(person, workspace), { path, type: 'contentPage', sets: [], ...more })

test('a page is made once, with the name it took', async () => {
  await page(ada, '/Home')
  const key = newKey()
  const made = await once(() => page(ada, '/Home', { key, sets: [['title', 'x']] }))
  expect(made).toMatchObject({ key, name: 'Home (1)', path: '/Home (1)' })
  expect(made.named).toHaveLength(1)
  // Asked for without a key, there is another, as in a folder.
  expect((await page(ada, '/Home')).name).toBe('Home (2)')
})

test('two requests at once make one page', async () => {
  await page(ada, '/Other')
  const key = newKey()
  const both = await Promise.all([page(ada, '/Home', { key }), page(ada, '/Home', { key })])
  expect(both[0]).toEqual(both[1] as never)
  const rows = await site.h.server.db.q
    .selectFrom('node')
    .select('id')
    .where('unique_id', '=', key)
    .execute()
  expect(rows).toHaveLength(1)
})

test('a page in a workspace is made once, and is not one in Main', async () => {
  const key = newKey()
  const made = await once(() => page(ada, '/Home', { key }, 'Spring'))
  expect(made.workspace).toBe('Spring')
  expect(await refused(page(ada, '/Home', { key }))).toEqual(['refused', TAKEN, undefined])
  const inMain = await madeBy(
    site,
    async (asked) =>
      (await commands.newContent(asked, { path: '/Main', type: 'contentPage', sets: [] })).key,
  )
  await refused(page(ada, '/Main', { key: inMain }, 'Summer'))
  const names = (await new WorkspaceRepository(site.h.server.db).all())
    .filter((w) => w.state === 'open')
    .map((w) => w.name)
  expect(names).toEqual(['Spring'])
})

test('a Library element, a copy, a copied branch and a blueprint are made once', async () => {
  await page(ada, '/Home')
  await page(ada, '/Home/About')
  const quote = { path: 'library:/Quote', type: 'highlight', sets: [] }
  const element = newKey()
  await once(() => commands.newContent(as(ada), { ...quote, key: element }))
  expect((await refused(commands.newContent(as(ada), quote)))[1]).toContain('there is already')

  const copies: Array<[string, string, boolean]> = [
    ['/Home', '/', true],
    ['library:/Quote', 'library:/', false],
  ]
  for (const [ref, to, descendants] of copies) {
    const key = newKey()
    const copy = () => commands.copyContent(as(ada), { key, ref, to, descendants, dryRun: false })
    expect((await once(copy)).key).toBe(key)
  }

  const key = newKey()
  const blueprint = () => commands.newBlueprint(as(ada), { key, name: 'Landing', from: '/Home' })
  const first = await blueprint()
  expect(await blueprint()).toEqual({ ...first, again: true })
  expect((await commands.listBlueprints(as(ada), {})).items).toHaveLength(1)
  expect(
    (await refused(commands.newBlueprint(as(ada), { name: 'Landing', from: '/Home' })))[1],
  ).toBe('Nothing was made: "Page" already has a blueprint called "Landing".')
})

test('a block and a menu item are added once', async () => {
  await page(ada, '/Home')
  await commands.newContent(as(ada), {
    path: 'library:/Main',
    type: 'menu',
    sets: [['alias', 'main']],
  })
  const key = newKey()
  const block = {
    ...{ key, page: '/Home', property: 'blocks', type: 'highlight', alias: 'one' },
    ...{ sets: [], settings: [], place: {} },
  }
  const added = await once(() => commands.addBlock(as(ada), block))
  expect(added.block).toEqual({ key, alias: 'one' })
  await commands.removeBlock(as(ada), { page: '/Home', property: 'blocks', block: key })

  await commands.addMenuItem(as(ada), { menu: 'main', label: 'About', place: {} })
  const item = newKey()
  const place = { under: 'About' }
  const add = () => commands.addMenuItem(as(ada), { key: item, menu: 'main', label: 'Team', place })
  expect(await once(add)).toMatchObject({ item, label: 'Team', under: 'About' })
  const [about] = (await commands.showMenu(as(ada), { menu: 'main' })).items
  expect(about?.items.map((i) => i.key)).toEqual([item])
})

test('the key of anything else is refused in the same words, seen or not', async () => {
  const theirs = newKey()
  const gone = newKey()
  const element = newKey()
  const { home, hidden } = await madeBy(site, async (asked) => {
    const make = (path: string, more = {}) =>
      commands.newContent(asked, { path, type: 'contentPage', sets: [], ...more })
    const made = { home: (await make('/Home')).key, hidden: (await make('/Secret')).key }
    await make('/Home/Theirs', { key: theirs })
    await make('/Home/Gone', { key: gone })
    await make('library:/Quote', { key: element, type: 'highlight' })
    return made
  })
  await madeBy(site, (asked) => commands.deleteContent(asked, { refs: [gone], dryRun: false }))
  const bo = someone({
    id: await accountOf(site, 'admin', 'bo@example.com'),
    start: { document: { root: false, keys: [home] } },
  })
  const waiting = newKey()
  await page(ada, '/Home/Waiting', { key: waiting }, 'Spring')
  const typeKey = await site.h.server.db.q
    .selectFrom('node')
    .select('unique_id')
    .where('text', '=', 'Highlight')
    .executeTakeFirstOrThrow()
  const there = await nodes()
  const keys = [home, hidden, theirs, gone, waiting, element, String(typeKey.unique_id)]
  for (const key of keys) {
    const words: [string, string, unknown] = ['refused', TAKEN, undefined]
    expect(await refused(page(bo, '/Home/Mine', { key }))).toEqual(words)
    const copy = { key, ref: '/Home/Theirs', to: '/Home', descendants: false, dryRun: false }
    expect(await refused(commands.copyContent(as(bo), copy))).toEqual(words)
    const blueprint = { key, name: 'Mine', from: '/Home/Theirs' }
    expect(await refused(commands.newBlueprint(as(bo), blueprint))).toEqual(words)
    const library = { key, path: 'library:/Mine', type: 'highlight', sets: [] }
    expect(await refused(commands.newContent(as(bo), library))).toEqual(words)
  }
  // A key another place would be made with is not theirs to give.
  const place = seedKey('content/home/elsewhere')
  expect((await refused(page(bo, '/Home/Mine', { key: place })))[1]).toBe(TAKEN)
  expect(await refused(page(bo, '/Home/Mine', { key: 'mine' }))).toEqual([
    'usage',
    'The key is not a uuid.',
    undefined,
  ])
  expect(await nodes()).toBe(there)

  // Their own, made of another type or under another page, is another thing.
  const own = newKey()
  await page(bo, '/Home/Mine', { key: own })
  expect((await refused(page(bo, '/Home/Theirs/Mine', { key: own })))[1]).toBe(TAKEN)
})
