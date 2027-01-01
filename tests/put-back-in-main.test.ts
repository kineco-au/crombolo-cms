/** Story 1015: what is copied, rolled back or restored in Main is a change like any other. */

import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { folderBinnedWithItems } from './support/earlier-release.ts'
import { BACKOFFICE, ORIGIN } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { below, children, reasonOf, type State, stateOf } from './support/operation-rules.ts'
import {
  CHANGES,
  closeChanges,
  type Name,
  type SequenceSite,
  sequenceSite,
  type Tree,
} from './support/operation-site.ts'
import { expectUndamaged } from './support/undamaged.ts'

setDefaultTimeout(60_000)

/** A restore is a change with no workspace, published at once (story 1151). */

const KIND = { pages: 'document', media: 'media', library: 'element' } as const
const REMOTE = {
  remote: {
    enabled: true,
    environment: 'production',
    protected: false,
    approvals: false,
    maxUploadBytes: 16 * 1024 ** 2,
    access: 'all',
  },
}

interface Listed {
  id: string
  key: string
  kind: string
  madeBy: { name: string } | string | null
  state: string
}

const acting = (s: SequenceSite, tree: Tree) => {
  const of = KIND[tree]
  const key = (name: string) => s.keys[name as Name] ?? name
  /** The Library's folders have their own address; Deep is an item. */
  const at = (name: string) => (tree === 'library' && name !== 'deep' ? `${of}/folder` : of)
  const changes = async () => (await s.read<{ items: Listed[] }>(`${CHANGES}?skip=0&take=50`)).items
  const remote = (path: string, init: RequestInit = {}) =>
    s.h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: s.h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  return {
    s,
    key,
    changes,
    state: () => stateOf(s),
    bin: async (name: string) => {
      if (at(name) === 'element/folder') await folderBinnedWithItems(s.h, key(name))
      else await s.ok('PUT', `/${at(name)}/${key(name)}/move-to-recycle-bin`)
    },
    remove: (name: string) => s.ok('DELETE', `/${at(name)}/${key(name)}`),
    /** Bins it, answering the change that holds that; none for media. */
    async binned(name: string) {
      await closeChanges(s)
      const before = new Set((await changes()).map((c) => c.id))
      await this.bin(name)
      return (await changes()).find((c) => !before.has(c.id))?.id
    },
    emptyBin: () => s.ok('DELETE', `/recycle-bin/${of}`),
    restore: (name: string, to: string | null) =>
      s.ok('PUT', `/recycle-bin/${at(name)}/${key(name)}/restore`, {
        target: to && { id: key(to) },
      }),
    copy: async (name: string, to: string) =>
      s.keyOf(
        await s.ok('POST', `/${of}/${key(name)}/copy`, {
          target: { id: key(to) },
          relateToOriginal: false,
          includeDescendants: true,
        }),
      ),
    /** The one change that `act` made, whose own it is and what was announced of it. */
    async changeOf(act: () => Promise<unknown>) {
      await closeChanges(s)
      const before = new Set((await changes()).map((c) => c.id))
      await act()
      const made = (await changes()).filter((c) => !before.has(c.id))
      expect(made.length).toBe(1)
      const [change] = made as [Listed]
      expect(change.kind).toBe('published-workspace')
      expect(change.madeBy).toBeTruthy()
      const events = await s.db.q
        .selectFrom('content_event')
        .select('facts')
        .where('kind', 'in', ['change-published', 'workspace-merged'])
        .execute()
      const announced = events
        .map(
          (e) =>
            (
              JSON.parse(String(e.facts)) as {
                webhook: { change?: { key: string; kind?: string } }
              }
            ).webhook.change,
        )
        .flatMap((c) => (c?.key === change.key ? [c] : []))
      return { ...change, announced: announced.map((c) => c.kind ?? 'publish') }
    },
    undo: async (id: string) => {
      const answer = await s.send('POST', `${CHANGES}/${id}/revert`, {})
      if (!answer.ok) return reasonOf(answer)
      const { change } = (await answer.json()) as { change?: { key: string } }
      if (change) await publishedAsMade(s.h, change.key)
      return ''
    },
    async take(id: string) {
      const answer = await remote(`changes/${id}/bundle`)
      expect(answer.status, await answer.clone().text()).toBe(200)
      return {
        body: new Uint8Array(await answer.arrayBuffer()),
        headers: {
          'crombolo-sha256': answer.headers.get('crombolo-sha256') as string,
          'content-type': 'application/gzip',
        },
      }
    },
    async apply(change: { body: Uint8Array<ArrayBuffer>; headers: Record<string, string> }) {
      const answer = await remote('changes?accept=page-deleted', { method: 'PUT', ...change })
      expect(answer.status, await answer.clone().text()).toBe(200)
      const { workspace } = (await answer.json()) as { workspace: string }
      await publishedAsMade(s.h, workspace)
    },
  }
}

async function inMain(tree: Tree, act: (t: ReturnType<typeof acting>) => Promise<void>) {
  const s = await sequenceSite(tree, {}, undefined, true)
  try {
    await act(acting(s, tree))
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
}

/** What is at an item and below it: each name, what it is in, and whether it is in the bin and live. */
/** By name, as what is in a Library folder has no order of its own. */
const branch = (state: State, key: string) =>
  [key, ...below(state, key)]
    .flatMap((each) => state.get(each) ?? [])
    .map((item) => [item.name, item.parent, item.binned, item.live !== null])
    .sort(([one], [other]) => String(one).localeCompare(String(other)))

describe(`put back in Main (story 1015, ${dialectUnderTest})`, () => {
  describe('copied', () => {
    for (const [tree, name] of [
      ['pages', 'item'],
      ['library', 'deep'],
    ] as const)
      test(`${tree}: a change that holds it and what is below it, and is undone`, () =>
        inMain(tree, async ({ copy, changeOf, undo, state, key }) => {
          const was = await state()
          let copied = ''
          const change = await changeOf(async () => {
            copied = await copy(name, 'target')
          })
          expect(change.announced).toEqual(['publish'])
          const now = await state()
          const made = [copied, ...below(now, copied)]
          expect(made.length).toBe(1 + below(was, key(name)).length)
          expect(await undo(change.id)).toBe('')
          const after = await state()
          expect(made.map((each) => after.get(each)?.binned)).toEqual(made.map(() => true))
          expect(after.get(copied)?.parent).toBe(null)
          expect(branch(after, key('above'))).toEqual(branch(was, key('above')))
        }))
  })

  describe('an earlier version put back', () => {
    for (const [tree, name] of [
      ['pages', 'item'],
      ['media', 'item'],
      ['library', 'deep'],
    ] as const)
      test(`${tree}: a change, and undone`, () =>
        inMain(tree, async ({ s, changeOf, undo, state, key }) => {
          const of = KIND[tree]
          await s.change(of, key(name), 'First')
          await s.change(of, key(name), 'Second')
          const node = await s.db.q
            .selectFrom('node')
            .select('id')
            .where('unique_id', '=', key(name))
            .executeTakeFirstOrThrow()
          const versions = await s.db.q
            .selectFrom('content_version')
            .select(['id', 'text'])
            .where('node_id', '=', Number(node.id))
            .orderBy('id', 'desc')
            .execute()
          const first = versions.find(({ text }) => text === 'First')?.id
          const change = await changeOf(() =>
            s.ok(
              'POST',
              tree === 'media'
                ? `${BACKOFFICE}/crombolo/api/media-history/${key(name)}/versions/${first}/rollback`
                : `/${of}-version/${first}/rollback`,
              tree === 'media' ? {} : undefined,
            ),
          )
          // It is a workspace's, so what it puts back is live once that is published.
          expect(change.announced).toEqual(['publish'])
          expect((await state()).get(key(name))?.name).toBe('First')
          expect(await undo(change.id)).toBe('')
          expect((await state()).get(key(name))?.name).toBe('Second')
        }))
  })

  describe('restored', () => {
    for (const tree of ['media', 'library'] as const)
      test(`${tree}: something moved out of it since stops the undo, and stays where it is`, () =>
        inMain(tree, async ({ bin, restore, changeOf, undo, state, key, s }) => {
          await bin('item')
          const change = await changeOf(() => restore('item', 'above'))
          await s.ok('PUT', `/${KIND[tree]}/${key('deep')}/move`, { target: { id: key('target') } })
          expect(await undo(change.id)).toBe(
            'Something changed later touches the same things; revert that first.',
          )
          const deep = (await state()).get(key('deep'))
          expect([deep?.parent, deep?.binned]).toEqual([key('target'), false])
        }))

    for (const [tree, name, from] of [
      ['pages', 'item', 'above'],
      ['media', 'item', 'above'],
      ['media', 'deep', 'below'],
      ['library', 'item', 'above'],
      ['library', 'deep', 'below'],
    ] as const) {
      test(`${tree}: ${name} is a finished change, announced once, and undone`, () =>
        inMain(tree, async ({ bin, restore, changeOf, undo, state, key, changes }) => {
          await bin(name)
          const binned = await state()
          const change = await changeOf(() => restore(name, from))
          const restored = await state()
          expect(change.state).toBe('published')
          expect(change.announced).toEqual(['publish'])
          expect((await state()).get(key(name))?.parent).toBe(key(from))
          expect(await undo(change.id)).toBe('')
          expect(branch(await state(), key(name))).toEqual(branch(binned, key(name)))
          const [undone] = await changes()
          expect(await undo(undone?.id as string)).toBe('')
          expect(branch(await state(), key(name))).toEqual(branch(restored, key(name)))
        }))

      test(`${tree}: ${name} is restored on the site that takes the change`, async () => {
        const here = acting(await sequenceSite(tree, REMOTE, undefined, true), tree)
        const there = acting(await sequenceSite(tree, REMOTE, undefined, true), tree)
        try {
          const gone = await here.binned(name)
          // Media binned by hand is in no change (docs/changes.md).
          if (gone) await there.apply(await here.take(gone))
          else await there.bin(name)
          const change = await here.changeOf(() => here.restore(name, from))
          await there.apply(await here.take(change.id))
          const [mine, theirs] = [await here.state(), await there.state()]
          expect(branch(theirs, there.key(name))).toEqual(branch(mine, here.key(name)))
          expect(children(theirs, there.key(from)).map((c) => c.name)).toEqual(
            children(mine, here.key(from)).map((c) => c.name),
          )
          await expectUndamaged(there.s.h)
        } finally {
          await here.s.close()
          await there.s.close()
        }
      })

      // Fails for `item` until story 1279: what is in it isn't sent with it.
      if (tree !== 'pages')
        test(`${tree}: ${name} is made again, with what is below it, where it was deleted`, async () => {
          const here = acting(await sequenceSite(tree, REMOTE, undefined, true), tree)
          const there = acting(await sequenceSite(tree, REMOTE, undefined, true), tree)
          try {
            await here.bin(name)
            await there.bin(name)
            await there.emptyBin()
            const change = await here.changeOf(() => here.restore(name, from))
            await there.apply(await here.take(change.id))
            const [mine, theirs] = [await here.state(), await there.state()]
            const names = (state: State, key: string) =>
              branch(state, key)
                .map((item) => item?.[0])
                .sort()
            expect(names(theirs, there.key(name))).toEqual(names(mine, here.key(name)))
            await expectUndamaged(there.s.h)
          } finally {
            await here.s.close()
            await there.s.close()
          }
        })
    }

    for (const tree of ['media', 'library'] as const)
      test(`${tree}: something made in it since stops the undo`, () =>
        inMain(tree, async ({ s, bin, restore, changeOf, undo, state, key }) => {
          await bin('item')
          const change = await changeOf(() => restore('item', 'above'))
          await s.make(KIND[tree], 'Since', key('below'))
          expect(await undo(change.id)).toBe('Something it changed was changed again since.')
          expect((await state()).get(key('item'))?.binned).toBe(false)
        }))
  })

  describe('deleted by hand and undone, a page goes back to its place', () => {
    const order = async (t: ReturnType<typeof acting>, parent: string) =>
      children(await t.state(), t.key(parent)).map((c) => c.name)

    test('from the recycle bin', () =>
      inMain('pages', async (t) => {
        expect(await order(t, 'above')).toEqual(['Before', 'Item', 'After'])
        const change = await t.changeOf(() => t.bin('item'))
        expect(await t.undo(change.id)).toBe('')
        expect(await order(t, 'above')).toEqual(['Before', 'Item', 'After'])
      }))

    test('two of them binned one after the other', () =>
      inMain('pages', async (t) => {
        const first = await t.changeOf(() => t.bin('before'))
        const second = await t.changeOf(() => t.bin('item'))
        expect(await t.undo(second.id)).toBe('')
        expect(await t.undo(first.id)).toBe('')
        expect(await order(t, 'above')).toEqual(['Before', 'Item', 'After'])
      }))

    test('a page moved in beside it by a workspace since', () =>
      inMain('pages', async (t) => {
        const change = await t.changeOf(() => t.remove('within'))
        const here = await t.s.opened('Here')
        await t.s.ok(
          'PUT',
          `/document/${t.key('deep')}/move`,
          { target: { id: t.key('target') } },
          here,
        )
        await t.s.publishing(here)
        expect(await t.undo(change.id)).toBe('')
        expect(await order(t, 'target')).toEqual(['Within', 'Deep'])
      }))
  })
})
