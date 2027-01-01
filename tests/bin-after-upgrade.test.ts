/** Story 1155: what 0.117 left in the recycle bin is listed, restored and deleted after the upgrade. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { type Db, DocumentRepository, followingState } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { changedInTheBin } from './support/out-of-the-bin.ts'
import { remoteAs } from './support/remote-as.ts'
import { closeSites, workspaceSite } from './support/workspace-site.ts'

setDefaultTimeout(60_000)
closeSites()

const KINDS = ['document', 'media', 'element'] as const
type Kind = (typeof KINDS)[number]

interface Listed {
  key: string
  name: string
  from: { key: string | null; path: string | null; gone: boolean }
  trashedAt: string | null
}

/** Put in the bin by its row alone, so that no change says anything of it, as by hand in 0.117. */
async function binnedByHand(db: Db, kind: Kind, key: string) {
  const repo = new DocumentRepository(db, { kind, nodeState: await followingState(db) })
  const done = await repo.moveToRecycleBin(key)
  if (!done) throw new Error('not put in the bin')
}

async function site(kind: Kind) {
  const s = await workspaceSite()
  const { h } = s
  const db = h.server.db
  const remote = await remoteAs(h)
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await s.send(h, method, `${V1}${path}`, body)
    expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBeLessThan(300)
    return answer
  }
  const holder = async (name: string) =>
    kind === 'element' ? s.folder('element', name) : s.make(kind, name, null)
  const place = await holder('Place')
  const item = (name: string) => s.make(kind, name, place)
  const at = kind === 'element' ? 'element' : kind
  const bin = (key: string, folder = false) =>
    ok(
      'PUT',
      `/${at}${folder && kind === 'element' ? '/folder' : ''}/${key}/move-to-recycle-bin`,
      {},
    )
  const tree = { document: 'content', media: 'media', element: 'library' }[kind]
  const listed = async () =>
    ((await (await remote(`recycle-bin?kind=${tree}`)).json()) as { items: Listed[] }).items
  const restore = (key: string, body: { target?: string | null } = {}) =>
    remote(`recycle-bin/${key}/restore`, 'POST', body)
  const restored = async (key: string, body: { target?: string | null } = {}) => {
    const answer = await restore(key, body)
    expect(answer.status, await answer.clone().text()).toBe(200)
    expect((await listed()).map((one) => one.key)).not.toContain(key)
  }
  const read = async (key: string, of: string = at) => {
    const answer = await s.send(h, 'GET', `${V1}/${of}/${key}`)
    if (answer.status !== 200) return undefined
    const it = (await answer.json()) as {
      isTrashed: boolean
      parent?: { id: string } | null
      variants: Array<{ name: string; state?: string }>
    }
    return { trashed: it.isTrashed, name: it.variants[0]?.name, state: it.variants[0]?.state }
  }
  const children = async (parent: string) =>
    (
      (await (
        await s.send(h, 'GET', `${V1}/tree/${at}/children?parentId=${parent}&skip=0&take=100`)
      ).json()) as { items: Array<{ id: string }> }
    ).items.map(({ id }) => id)
  const emptied = async () => {
    await ok('DELETE', `/recycle-bin/${at}`)
    expect(await listed()).toEqual([])
  }
  return {
    ...s,
    db,
    ok,
    place,
    holder,
    item,
    bin,
    listed,
    restore,
    restored,
    read,
    children,
    emptied,
  }
}

for (const kind of KINDS)
  describe(`${kind} left in the recycle bin by 0.117 (${dialectUnderTest}, story 1155)`, () => {
    test('changed there since: it comes back unpublished, with its newest text', async () => {
      const s = await site(kind)
      const [key, other] = [await s.item('Before'), await s.item('Other')]
      for (const each of [key, other]) {
        await s.bin(each)
        await changedInTheBin(s.db, kind, each, `${each === key ? 'Newer' : 'Lost'} words`)
      }
      expect((await s.listed()).map(({ name }) => name).sort()).toEqual([
        'Lost words',
        'Newer words',
      ])
      await s.restored(key)
      const now = await s.read(key)
      expect(now).toMatchObject({ trashed: false, name: 'Newer words' })
      if (kind !== 'media') expect(now?.state).toBe('Draft')
      expect(await s.children(s.place)).toEqual([key])
      await s.emptied()
      expect(await s.read(other)).toBeUndefined()
    })

    test('put in order there: it is listed by what it is in, and restored and deleted with it', async () => {
      const s = await site(kind)
      const held = async (name: string) => {
        const holder = await s.holder(name)
        const inside = [
          await s.make(kind, `${name} first`, holder),
          await s.make(kind, `${name} second`, holder),
        ]
        await s.bin(holder, kind === 'element')
        // The Library is in the order of its names, and nobody puts it in another.
        if (kind === 'element') return { holder, inside }
        inside.reverse()
        const repo = new DocumentRepository(s.db, { kind, nodeState: await followingState(s.db) })
        const sorting = inside.map((key, sortOrder) => ({ key, sortOrder }))
        expect(await repo.sort(holder, sorting)).toBe('sorted')
        return { holder, inside }
      }
      const [one, two] = [await held('One'), await held('Two')]
      expect((await s.listed()).map(({ name }) => name).sort()).toEqual(['One', 'Two'])
      await s.restored(one.holder)
      expect(await s.children(one.holder)).toEqual(one.inside)
      for (const key of one.inside) expect((await s.read(key))?.trashed).toBe(false)
      await s.emptied()
      for (const key of two.inside) expect(await s.read(key)).toBeUndefined()
    })

    test('deleted by hand, in no change: it goes back to where it was', async () => {
      const s = await site(kind)
      const [key, other] = [await s.item('By hand'), await s.item('Other')]
      for (const each of [key, other]) await binnedByHand(s.db, kind, each)
      const [found] = (await s.listed()).filter((one) => one.key === key)
      expect(found?.from).toMatchObject({ key: s.place, gone: false })
      await s.restored(key)
      expect(await s.children(s.place)).toEqual([key])
      await s.emptied()
      expect(await s.read(other)).toBeUndefined()
    })

    test('with no date, or its place gone: it is listed so, and asks for a place', async () => {
      const s = await site(kind)
      const [undated, lost] = [await s.item('Undated'), await s.item('Lost')]
      for (const each of [undated, lost]) await binnedByHand(s.db, kind, each)
      await s.db.q
        .updateTable('document')
        .set({ trashed_date: null })
        .where('node_id', 'in', (q) =>
          q.selectFrom('node').select('id').where('unique_id', '=', undated),
        )
        .execute()
      await s.bin(s.place, kind === 'element')
      const held = await s.listed()
      expect(held.find(({ key }) => key === undated)?.trashedAt).toBeNull()
      expect(held.find(({ key }) => key === lost)?.from).toMatchObject({ gone: true, path: null })
      const refused = await s.restore(lost)
      expect(refused.status).toBe(409)
      const to = await s.holder('Elsewhere')
      for (const each of [lost, undated]) await s.restored(each, { target: to })
      expect((await s.children(to)).sort()).toEqual([lost, undated].sort())
      await s.emptied()
    })
  })
