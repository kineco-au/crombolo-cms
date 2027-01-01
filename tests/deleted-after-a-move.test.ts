/** Story 1302: what a workspace deletes, and another has moved since, is asked about with where it went. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository, UserGroupRepository } from '@crombolo/data'
import {
  folderGoesWords,
  folderNoteTold,
  movedSinceDeleted,
  movedTitle,
} from '../packages/content/src/deleted-after-a-move.ts'
import { foldersGoing, withArriving } from '../packages/content/src/folders-binned.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const BINS = [-20, -21, -22]
const NO = 'To keep it there, undo its deletion in the workspace.'

describe('what was moved since it was deleted elsewhere', () => {
  const row = (kind: 'trash' | 'delete' | 'move', baseParentId: number | null, folder = false) => ({
    kind,
    baseParentId,
    ...(folder ? { folder: true as const } : {}),
  })
  for (const [says, pending, now, expected] of [
    ['binned, and moved', row('trash', 5), { parentId: 6, trashed: false }, true],
    ['deleted, and moved to the top', row('delete', 5), { parentId: -1, trashed: false }, true],
    ['binned, and where it was', row('trash', 5), { parentId: 5, trashed: false }, false],
    ['in the bin there too', row('trash', 5), { parentId: -20, trashed: true }, false],
    [
      'deleted from the bin, and restored',
      row('delete', -20),
      { parentId: 5, trashed: false },
      false,
    ],
    ['only moved there', row('move', 5), { parentId: 6, trashed: false }, false],
    ['a Library folder', row('trash', 5, true), { parentId: 6, trashed: false }, false],
    ['with no place kept', row('trash', null), { parentId: 6, trashed: false }, false],
  ] as const)
    test(says, () => expect(movedSinceDeleted(pending, now, BINS)).toBe(expected))

  test('where it went is in the question, for whoever may open that', () => {
    expect(movedTitle('Offers', { key: 'shop', name: 'Shop' })).toBe(
      'Offers was moved to Shop. Delete it anyway?',
    )
    expect(movedTitle('Offers', null)).toBe('Offers was moved to the top level. Delete it anyway?')
    expect(movedTitle('Offers')).toBe('Offers was moved elsewhere. Delete it anyway?')
  })

  test('a Library folder is named as it was, with what it is called and where it is', () => {
    const shop = { key: 'shop', name: 'Shop' }
    expect(folderGoesWords('Old', { name: 'Old', moved: false })).toBeUndefined()
    expect(folderGoesWords('Old', { name: 'New', moved: false })).toBe(
      'The folder "Old" is now called "New".',
    )
    expect(folderGoesWords('Old', { name: 'New', moved: true, movedTo: shop })).toBe(
      'The folder "Old" is now called "New", and was moved to Shop.',
    )
    expect(folderGoesWords('Old', { name: 'Old', moved: true })).toBe(
      'The folder "Old" was moved elsewhere.',
    )
  })

  test('its name now and its place are for whoever may open them', async () => {
    const note = { key: 'old', name: 'Old', says: 'elsewhere' }
    const folder = { in: 'shop', named: 'to Shop', unnamed: 'another name', goes: false }
    const told = async (opens: string[], inside: string | null = 'shop') =>
      folderNoteTold(note, { ...folder, in: inside }, async (key) => opens.includes(key))
    expect(await told(['old', 'shop'])).toEqual({ ...note, says: 'to Shop' })
    expect(await told(['old'])).toEqual(note)
    expect(await told(['old'], null)).toEqual({ ...note, says: 'to Shop' })
    expect(await told(['shop'])).toEqual({ key: null, name: 'Old', says: 'another name' })
  })

  test('one that goes is said to, before and after', async () => {
    const note = { key: 'old', name: 'Old', says: 'It moved.' }
    const folder = { in: null, named: 'It moved to Shop.', unnamed: 'Renamed.', goes: true }
    const says = async (opens: boolean, done?: boolean) =>
      (await folderNoteTold(note, folder, async () => opens, done)).says
    expect(await says(true)).toBe('It moved to Shop. It will still be deleted.')
    expect(await says(false)).toBe('Renamed. It will still be deleted.')
    expect(await says(true, true)).toBe('It moved to Shop. It was deleted.')
  })

  test('a folder stays where something is made in it or moved into it', () => {
    const folders = [
      { key: 'box', name: 'Box', parentKey: null, inside: ['inner', 'autumn'] },
      { key: 'inner', name: 'Inner', parentKey: 'box', inside: [] },
    ]
    const going = (arriving: Array<{ key: string; parentKey: string }>, goes = ['autumn']) =>
      foldersGoing(withArriving(folders, arriving), new Set(goes)).going.map(({ key }) => key)
    expect(going([])).toEqual(['box', 'inner'])
    expect(going([], [])).toEqual(['inner'])
    expect(going([{ key: 'new', parentKey: 'inner' }])).toEqual([])
    expect(going([{ key: 'new', parentKey: 'box' }])).toEqual(['inner'])
    expect(going([{ key: 'new', parentKey: 'elsewhere' }])).toEqual(['box', 'inner'])
  })
})

interface Plan {
  findings: Array<{ id: string; says: string }>
  toAccept: Array<{ title: string; says: string; loses?: string; accept: string }>
}

describe(`deleted in one workspace, and moved by another since (${dialectUnderTest})`, () => {
  let s: OperationsSite
  afterEach(async () => {
    try {
      await expectUndamaged(s.h)
    } finally {
      await s.close()
    }
  })

  for (const kind of ['document', 'media', 'element'] as const) {
    const place = async (name: string) =>
      kind === 'element'
        ? decodeURIComponent(
            (await s.ok('POST', '/element/folder', { name, parent: null })).headers.get(
              'umb-generated-resource',
            ) as string,
          )
        : s.make(kind, name)
    const move = (key: string, to: string | null) =>
      s.ok('PUT', `/${kind}/${key}/move`, { target: to && { id: to } })
    const where = async (key: string) => {
      const nodes = new NodeRepository(s.db)
      const node = await nodes.byKey(key)
      if (!node) return 'gone'
      const above = node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
      return `${node.trashed ? 'bin' : 'site'}: ${above?.text ?? 'the top'}`
    }
    const begun = async (by?: Harness, forGood = false) => {
      const offers = await s.make(kind, 'Offers', home)
      const here = by
        ? ((await (await by.post(WORKSPACES, { name: 'Theirs' })).json()) as { key: string }).key
        : await s.opened()
      const call = by ?? s.h
      const binned = await call.call(
        `${V1}/${kind}/${offers}${forGood ? '' : '/move-to-recycle-bin'}`,
        { method: forGood ? 'DELETE' : 'PUT', headers: { 'crombolo-workspace': here } },
      )
      expect(binned.status, await binned.clone().text()).toBe(200)
      return { offers, here }
    }
    const planOf = (here: string, who: Harness = s.h) =>
      who.json<Plan>(`${WORKSPACES}/${here}/publish`)
    const publish = (here: string, accept: readonly string[]) =>
      s.send('POST', `${WORKSPACES}/${here}/publish`, { accept })
    let home = ''
    let shop = ''
    const ready = async () => {
      s = await operationsSite()
      home = await place('Home')
      shop = await place('Shop')
    }

    test(`${kind}: one question names where it went, and yes bins it from there`, async () => {
      await ready()
      const { offers, here } = await begun()
      const [before] = (await planOf(here)).toAccept
      expect(before?.title).toBe('Offers deleted')
      await move(offers, shop)
      const { toAccept, findings } = await planOf(here)
      expect(toAccept).toMatchObject([
        { title: 'Offers was moved to Shop. Delete it anyway?', loses: NO },
      ])
      expect(findings[0]?.says).toBe(
        `"Offers" was moved to "Shop" in Main since. Delete it anyway? It goes to the recycle bin from there. ${NO} Accept "page-deleted" to go ahead.`,
      )
      // What was accepted before it moved is no answer to this.
      const early = await publish(here, [before?.accept as string])
      expect(early.status).toBe(409)
      expect(await early.text()).toContain('was moved to \\"Shop\\" in Main since')
      // Nor is one for a place it has left again.
      const late = await place('Later')
      await move(offers, late)
      const moved = await publish(here, [toAccept[0]?.accept as string])
      expect(moved.status).toBe(409)
      expect(await moved.text()).toContain('was moved to \\"Later\\" in Main since')
      expect(await where(offers)).toBe('site: Later')
      const [now] = (await planOf(here)).toAccept
      const done = await publish(here, [now?.accept as string])
      expect(done.status, await done.clone().text()).toBe(200)
      expect((await where(offers)).split(':')[0]).toBe('bin')
    })

    test(`${kind}: one deleted for good is asked about the same, and yes deletes it from there`, async () => {
      await ready()
      const { offers, here } = await begun(undefined, true)
      await move(offers, shop)
      const { toAccept, findings } = await planOf(here)
      expect(toAccept).toMatchObject([
        { title: 'Offers was moved to Shop. Delete it anyway?', loses: NO },
      ])
      expect(findings[0]?.says).toContain('Delete it anyway? It is deleted from there.')
      const refused = await publish(here, [])
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('was moved to \\"Shop\\" in Main since')
      expect(await where(offers)).toBe('site: Shop')
      const done = await publish(here, [toAccept[0]?.accept as string])
      expect(done.status, await done.clone().text()).toBe(200)
      expect(await where(offers)).toBe('gone')
    })

    test(`${kind}: no leaves it where it was moved to, as the deletion is undone there`, async () => {
      await ready()
      const { offers, here } = await begun()
      await move(offers, shop)
      const undone = await s.send('DELETE', `${WORKSPACES}/${here}/changes`, { page: offers })
      expect(undone.status, await undone.clone().text()).toBe(200)
      expect((await planOf(here)).toAccept).toEqual([])
      expect(await where(offers)).toBe('site: Shop')
    })

    test(`${kind}: somebody who may not open where it went is given no name`, async () => {
      await ready()
      const groups = new UserGroupRepository(s.db)
      const admins = (await groups.byAlias('admin')) as NonNullable<
        Awaited<ReturnType<typeof groups.byAlias>>
      >
      const startNodes = { ...admins.startNodes, [kind]: { root: false, key: home } }
      const made = { ...admins, startNodes, key: crypto.randomUUID(), alias: 'home', name: 'Home' }
      expect(await groups.save(made)).toBe('saved')
      const who = await signInAsGroup(s.h, 'home')
      const { offers, here } = await begun(who)
      await move(offers, shop)
      const theirs = JSON.stringify(await planOf(here, who))
      expect(theirs).toContain('Offers was moved elsewhere. Delete it anyway?')
      expect(theirs).not.toContain('Shop')
      expect(theirs).not.toContain(shop)
      const refused = await who.post(`${WORKSPACES}/${here}/publish`, { accept: [] })
      // It is out of what they may change now.
      expect(refused.status).toBe(403)
      expect(await refused.text()).not.toMatch(new RegExp(`Shop|${shop}`))
      expect((await planOf(here)).toAccept[0]?.title).toContain('moved to Shop')
    })
  }
})
