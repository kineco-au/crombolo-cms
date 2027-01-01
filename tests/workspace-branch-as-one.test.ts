/** Story 1011: several changes to one branch in a workspace are published, and undone, as one. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { inVersions } from './support/in-versions.ts'
import { differs, reasonOf, stateOf } from './support/operation-rules.ts'
import {
  changesOf,
  closeChanges,
  type Name,
  reverted,
  type SequenceSite,
  sequenceSite,
  type Tree,
} from './support/operation-site.ts'
import { deletedOut, takenOut } from './support/out-of-the-bin.ts'
import { undone } from './support/undone.ts'

setDefaultTimeout(60_000)

type Of = 'document' | 'media'
/** A site with a branch: Above holds Item, which holds Below and, for pages, Members. */
async function using(tree: Exclude<Tree, 'library'>, act: (t: Trying) => Promise<void>) {
  const s = await sequenceSite(tree)
  try {
    await act(trying(s, tree === 'pages' ? 'document' : 'media', await s.opened()))
  } finally {
    await s.close()
  }
}
type Trying = ReturnType<typeof trying>
function trying(s: SequenceSite, of: Of, here: string) {
  const key = (name: string) =>
    s.keys[name as Name] ?? [...s.labels].find(([, label]) => label === name)?.[0] ?? name
  const did = (name: string) => `/${of}/${key(name)}`
  const send = {
    change: (name: string) => s.change(of, key(name), s.fresh('Changed'), here),
    move: (name: string, to: string) =>
      s.send('PUT', `${did(name)}/move`, { target: { id: key(to) } }, here),
    bin: (name: string) => s.send('PUT', `${did(name)}/move-to-recycle-bin`, undefined, here),
    remove: (name: string) => s.send('DELETE', did(name), undefined, here),
  }
  const done = async (answer: Promise<Response>) =>
    expect(await answer.then(async (a) => (a.ok ? '' : reasonOf(a)))).toBe('')
  return {
    s,
    here,
    key,
    send,
    change: send.change,
    move: (name: string, to: string) => done(send.move(name, to)),
    bin: (name: string) => done(send.bin(name)),
    remove: (name: string) => done(send.remove(name)),
    /** What a workspace of 0.117.0 did to what is in the bin, which nobody can since story 1150. */
    earlier: {
      out: (name: string, to: string) => takenOut(s.db, of, key(name), key(to), here),
      remove: (name: string) => deletedOut(s.db, of, key(name), here),
    },
    /** Publishes, and undoes that: Main is then as it was, down to who may see what. */
    async thereAndBack(published?: () => Promise<void>) {
      const before = await stateOf(s)
      await s.publishing(here)
      await closeChanges(s)
      await published?.()
      const [change] = await changesOf(s)
      await undone(s.h, change as string)
      const now = await stateOf(s)
      // A draft beside what was live isn't put back: it is among the item's versions.
      const should = new Map(before)
      for (const [item, was] of before) {
        const isBack = was.live && now.get(item)?.live?.name === was.live.name
        if (!isBack || was.name === was.live?.name || now.get(item)?.name === was.name) continue
        should.set(item, { ...was, ...was.live })
        expect(await inVersions(s.db, item, of)).toContain(was.name)
      }
      // What the workspace made goes to the recycle bin.
      const left = differs(s.labels, should, now)
      expect(left.filter((says) => !says.endsWith('is there, in the bin'))).toEqual([])
    },
  }
}

describe(`one branch, changed more than once in a workspace (${dialectUnderTest}, story 1011)`, () => {
  describe('undone, Main is as it was', () => {
    test('a page changed and then deleted has Main’s text again', () =>
      using('pages', async (t) => {
        await t.change('item')
        await t.remove('item')
        await t.thereAndBack()
      }))

    test('one moved and then deleted, or binned, is back where Main had it', async () => {
      for (const last of ['remove', 'bin'] as const)
        for (const tree of ['pages', 'media'] as const)
          await using(tree, async (t) => {
            await t.move('item', 'target')
            await t[last]('item')
            await t.thereAndBack()
          })
    })

    test('a branch moved into a page that is then deleted, or binned, is for members only still', async () => {
      for (const last of ['remove', 'bin'] as const)
        await using('pages', async (t) => {
          await t.move('item', 'target')
          await t[last]('target')
          await t.thereAndBack()
          const members = `/umbraco/delivery/api/v2/content/item/${t.key('Members')}`
          expect((await t.s.h.call(members)).status).toBe(401)
        })
    })

    test('one binned, and then one below it, are both live again', () =>
      using('pages', async (t) => {
        await t.bin('item')
        await t.bin('below')
        await t.thereAndBack()
      }))

    test('one binned, and then what it was in deleted, is back in it', async () => {
      for (const tree of ['pages', 'media'] as const)
        await using(tree, async (t) => {
          await t.bin('item')
          await t.remove('above')
          await t.thereAndBack()
        })
    })

    test('one whose rule the workspace took off, and then binned or deleted, has it again', async () => {
      for (const last of ['remove', 'bin'] as const)
        for (const name of ['Members', 'item'])
          await using('pages', async (t) => {
            const { s, here } = t
            await s.ok('DELETE', `/document/${t.key('Members')}/public-access`, undefined, here)
            await t[last](name)
            await t.thereAndBack()
          })
    })

    test('one Main had in the bin, moved into a page that is then binned, is in the bin again', async () => {
      for (const tree of ['pages', 'media'] as const)
        await using(tree, async (t) => {
          const { s } = t
          const of = tree === 'pages' ? 'document' : 'media'
          await s.ok('PUT', `/${of}/${t.key('item')}/move-to-recycle-bin`)
          await closeChanges(s)
          await t.earlier.out('item', 'target')
          await t.bin('target')
          await t.thereAndBack()
        })
    })

    test('one binned beneath a page the workspace made is back where Main had it', () =>
      using('pages', async (t) => {
        const { s, here } = t
        const made = await s.make('document', s.fresh('Made'), t.key('target'), here)
        await t.move('item', made)
        await t.bin('target')
        await t.thereAndBack()
      }))
  })

  describe('the undo is refused only where something changed since', () => {
    for (const [says, act] of [
      ['moved out of the bin', (t: Trying) => t.earlier.out('item', 'target')],
      ['deleted', (t: Trying) => t.earlier.remove('item')],
      ['with one below it moved away', (t: Trying) => t.earlier.out('below', 'target')],
      ['with one below it deleted', (t: Trying) => t.earlier.remove('below')],
    ] as const)
      test(`binned, and then ${says}`, async () => {
        for (const tree of ['pages', 'media'] as const)
          await using(tree, async (t) => {
            await t.bin('item')
            await act(t)
            await t.thereAndBack()
          })
      })

    for (const tree of ['pages', 'media'] as const)
      test(`${tree}: undone, one deleted from between others is between them`, () =>
        using(tree, async (t) => {
          const { s } = t
          const before = await stateOf(s)
          await t.remove('below')
          await s.publishing(t.here)
          await closeChanges(s)
          const [change] = await changesOf(s)
          await undone(s.h, change as string)
          expect(differs(s.labels, before, await stateOf(s))).toEqual([])
        }))

    test('one changed since is named', () =>
      using('pages', async (t) => {
        await t.bin('item')
        await t.earlier.out('below', 'target')
        await t.s.publishing(t.here)
        await closeChanges(t.s)
        await t.s.change('document', t.key('below'), 'Since')
        await closeChanges(t.s)
        const [, change] = await changesOf(t.s)
        const answer = await reverted(t.s, change as string)
        expect(answer.status).toBe(409)
        expect(await answer.text()).toContain('Since')
      }))
  })

  describe('what is deleted there is gone from there', () => {
    const shown = async (t: Trying, name: string, of: Of) => {
      const { s, here } = t
      const parent = t.key(name === 'below' ? 'item' : 'above')
      const called = [...s.labels].find(([key]) => key === t.key(name))?.[1] as string
      const listed = async (path: string) =>
        (await s.read<{ items: Array<{ id: string }> }>(path, here)).items.some(
          (i) => i.id === t.key(name),
        )
      return {
        tree: await listed(`/tree/${of}/children?parentId=${parent}&skip=0&take=100`),
        search: await listed(`/item/${of}/search?query=${called}&skip=0&take=100`),
        read: (await s.send('GET', `/${of}/${t.key(name)}`, undefined, here)).status,
      }
    }
    const items = async (t: Trying, name: string, of: Of) =>
      (
        (await (
          await t.s.h.call(`${V1}/item/${of}?id=${t.key(name)}`, {
            headers: { 'crombolo-workspace': t.here },
          })
        ).json()) as unknown[]
      ).length

    for (const tree of ['pages', 'media'] as const) {
      const of = tree === 'pages' ? 'document' : 'media'
      test(`${tree}: from its tree, lists and search, with all below it`, () =>
        using(tree, async (t) => {
          expect(await shown(t, 'item', of)).toMatchObject({ tree: true, search: true, read: 200 })
          await t.remove('item')
          for (const name of ['item', 'below']) {
            expect(await shown(t, name, of)).toMatchObject({
              tree: false,
              search: false,
              read: 404,
            })
            expect(await items(t, name, of)).toBe(0)
          }
          // Main has it still.
          expect((await t.s.send('GET', `/${of}/${t.key('item')}`)).status).toBe(200)
        }))

      test(`${tree}: and it can’t be changed, moved, binned or made in there`, () =>
        using(tree, async (t) => {
          await t.remove('item')
          for (const name of ['item', 'below']) {
            const answers = [
              await t.send.move(name, 'target'),
              await t.send.bin(name),
              await t.send.remove(name),
              await t.send.move('target', name),
              await t.s.send('POST', `/${of}`, t.s.body(of, 'Made', t.key(name)), t.here),
            ]
            for (const { status } of answers) expect([400, 404]).toContain(status)
          }
          await t.thereAndBack()
        }))
    }

    test('undone there, it is back', () =>
      using('pages', async (t) => {
        await t.remove('item')
        await t.s.ok('DELETE', `${t.s.workspaces}/${t.here}/changes`, { page: t.key('item') })
        expect(await shown(t, 'item', 'document')).toMatchObject({ tree: true, read: 200 })
      }))

    test('one moved out of it first stays', () =>
      using('pages', async (t) => {
        await t.move('below', 'target')
        await t.remove('item')
        expect((await shown(t, 'below', 'document')).read).toBe(200)
        expect((await shown(t, 'item', 'document')).read).toBe(404)
        await t.thereAndBack()
      }))
  })
})
