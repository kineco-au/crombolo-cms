/** Story 1119: the undo of an undo, published, brings back exactly what the first change made. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository, NodeRepository, standsAsLeft } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { EN } from './support/language-site.ts'
import { daysPass } from './support/operation-days.ts'
import { changesOf, closeChanges } from './support/operation-site.ts'
import { undone } from './support/undone.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

describe(`an undo undone (${dialectUnderTest}, story 1119)`, () => {
  let s: OperationsSite
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  const newest = async () =>
    (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
  const changed = async (act: (workspace: string) => Promise<unknown>) => {
    const here = await s.opened()
    await act(here)
    await s.publishing(here)
    return newest()
  }
  const at = async (key: string) => {
    const node = await new NodeRepository(s.db).byKey(key)
    return node && { name: node.text, trashed: node.trashed, parent: node.parentId }
  }
  const hosts = async (key: string) => {
    const answer = await s.send('GET', `/document/${key}/domains`)
    return answer.ok ? await answer.json() : null
  }
  /**
   * What the change made is what undoing its undo leaves, and what was before it is what each of the
   * two undos of it leaves.
   */
  const thereAndBack = async (state: () => Promise<unknown>, change: () => Promise<string>) => {
    const before = await state()
    const first = await change()
    const after = await state()
    expect(after).not.toEqual(before)
    const undo = await undone(s.h, first)
    expect([undo.left, await state()]).toEqual([[], before])
    const again = await undone(s.h, undo.revertId)
    expect([again.left, await state()]).toEqual([[], after])
    const last = await undone(s.h, again.revertId)
    expect([last.left, await state()]).toEqual([[], before])
  }

  test('a page moved to the bin, with its hostnames', async () => {
    const top = await s.make('document', s.fresh('Top'), null)
    const below = await s.make('document', s.fresh('Below'), top)
    const names = [`${crypto.randomUUID()}.example.com`, `${crypto.randomUUID()}.example.com`]
    for (const [n, key] of [top, below].entries())
      await s.ok('PUT', `/document/${key}/domains`, {
        defaultIsoCode: n ? null : EN,
        domains: [{ domainName: names[n], isoCode: EN }],
      })
    await thereAndBack(
      async () => [await at(top), await at(below), await hosts(top), await hosts(below)],
      () => changed((here) => s.ok('PUT', `/document/${top}/move-to-recycle-bin`, undefined, here)),
    )
  })

  test('a page deleted, with its hostnames', async () => {
    const top = await s.make('document', s.fresh('Top'), null)
    const domains = [{ domainName: `${crypto.randomUUID()}.example.com`, isoCode: EN }]
    await s.ok('PUT', `/document/${top}/domains`, { defaultIsoCode: EN, domains })
    const live = async () => {
      const now = await at(top)
      return now && !now.trashed ? [now.name, await hosts(top)] : 'not on the site'
    }
    await thereAndBack(live, () =>
      changed((here) => s.ok('DELETE', `/document/${top}`, undefined, here)),
    )
  })

  test('a media item changed: each version is there to go back to', async () => {
    const [was, is] = [s.fresh('Was'), s.fresh('Is')]
    const key = await s.make('media', was, null)
    await thereAndBack(
      () => at(key),
      () => changed((here) => s.change('media', key, is, here)),
    )
    const versions = await s.db.q
      .selectFrom('content_version as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .select('v.text')
      .where('n.unique_id', '=', key)
      .where('v.workspace_id', 'is', null)
      .execute()
    expect(new Set(versions.map(({ text }) => text))).toEqual(new Set([was, is]))
  })

  /** The change that deletes from the bin what is in no change: by hand for media, or as its days pass. */
  const deletedFromBin = async (act: () => Promise<unknown>) => {
    const before = new Set(await changesOf(s))
    await act()
    const [change, ...more] = (await changesOf(s)).filter((id) => !before.has(id))
    expect(more).toEqual([])
    return change as string
  }

  for (const [kind, called] of [
    ['media', 'a media item'],
    ['document', 'a page'],
    ['element', 'a Library item'],
  ] as const)
    test(`${called} deleted from the bin: in the bin again, and out of it`, async () => {
      const top = await s.make(kind, s.fresh('Gone'), null)
      const below = kind === 'element' ? top : await s.make(kind, s.fresh('Below'), top)
      await closeChanges(s)
      await new DocumentRepository(s.db, { kind }).moveToRecycleBin(top)
      const act = () =>
        kind === 'media' ? s.ok('DELETE', `/recycle-bin/media/${top}`) : daysPass(s)
      await thereAndBack(
        async () => {
          const [a, b] = [await at(top), await at(below)]
          return [a?.name, a?.trashed, b?.name, b?.trashed]
        },
        () => deletedFromBin(act),
      )
    })

  // Its undo and the undo of that changed nothing between them, so neither is in the way.
  for (const kind of ['document', 'media', 'element'] as const) {
    const all = async (key: string) => {
      const node = await at(key)
      if (!node || node.trashed) return 'not on the site'
      return [node, await s.read(`/${kind}/${key}`).then(said)]
    }
    const said = (one: unknown) => {
      const { values, variants } = one as {
        values: unknown
        variants: Array<{ name: string; state?: string }>
      }
      return [values, variants.map(({ name, state }) => [name, state])]
    }
    const acts: Record<string, () => Promise<[string, () => Promise<string>]>> = {
      made: async () => {
        const key = crypto.randomUUID()
        const make = () =>
          changed(async (here) => {
            keys.set(key, await s.make(kind, s.fresh('Made'), null, here))
          })
        return [key, make]
      },
      changed: async () => {
        const key = await s.make(kind, s.fresh('Was'), null)
        return [key, () => changed((here) => s.change(kind, key, s.fresh('Is'), here))]
      },
      binned: async () => {
        const key = await s.make(kind, s.fresh('Binned'), null)
        const bin = `/${kind}/${key}/move-to-recycle-bin`
        return [key, () => changed((here) => s.ok('PUT', bin, undefined, here))]
      },
      ...(kind === 'element'
        ? {}
        : {
            'in another, binned': async () => {
              const into = await s.make(kind, s.fresh('Into'), null)
              const key = await s.make(kind, s.fresh('Binned'), into)
              const bin = `/${kind}/${key}/move-to-recycle-bin`
              return [key, () => changed((here) => s.ok('PUT', bin, undefined, here))]
            },
            'made in another': async () => {
              const into = await s.make(kind, s.fresh('Into'), null)
              const key = crypto.randomUUID()
              const make = () =>
                changed(async (here) => {
                  keys.set(key, await s.make(kind, s.fresh('Made'), into, here))
                })
              return [key, make]
            },
            moved: async () => {
              const [key, into] = [
                await s.make(kind, s.fresh('Moved'), null),
                await s.make(kind, s.fresh('Into'), null),
              ]
              const move = `/${kind}/${key}/move`
              return [
                key,
                () => changed((here) => s.ok('PUT', move, { target: { id: into } }, here)),
              ]
            },
          }),
    }
    const keys = new Map<string, string>()
    for (const [did, begin] of Object.entries(acts))
      test(`a ${kind} ${did}: once its undo is undone, it can be undone again`, async () => {
        const [named, act] = await begin()
        const state = async () => {
          const key = keys.get(named) ?? named
          return (await at(key)) ? all(key) : 'not on the site'
        }
        const before = await state()
        const first = await act()
        const after = await state()
        expect(after).not.toEqual(before)
        const undo = await undone(s.h, first)
        expect(await state()).toEqual(before)
        await undone(s.h, undo.revertId)
        expect(await state()).toEqual(after)
        const last = await undone(s.h, first)
        expect(await state()).toEqual(before)
        const { undoneBy } = await s.read<{ undoneBy?: { id: string } }>(`${CHANGES}/${first}`)
        expect(undoneBy?.id).toBe(last.revertId)
      })
  }
})

describe('whether an item stands where a change left it', () => {
  const at = (parentKey: string | null, trashed = false) => ({ parentKey, trashed })
  const said = (parentKey: string | null, more: object = {}) => ({
    parentKey,
    published: true,
    ...more,
  })
  const wasBinned = (binnedFrom?: string | null) => said('bin', { trashed: true, binnedFrom })
  test.each([
    ['nothing said where it was: it has not moved', false, undefined, at('a'), true],
    ['nor in the bin, where nothing says what it was in', true, undefined, at('bin', true), false],
    ['moved and back', false, said('a'), at('a'), true],
    ['moved', false, said('a'), at('b'), false],
    ['binned, and out again where it was', false, wasBinned('a'), at('a'), true],
    ['to the top, where it was', false, wasBinned(null), at(null), true],
    ['into another', false, wasBinned('a'), at('b'), false],
    ['from where nothing says', false, wasBinned(), at(null), false],
    ['moved, and binned since', false, said('a'), at('a', true), false],
    ['taken out of the bin, and binned again', true, wasBinned('a'), at('bin', true), true],
    ['binned again with what it is in', true, wasBinned('a'), at('b', true), false],
    ['taken out of the bin', true, wasBinned('a'), at('a'), false],
    ['where it was before is not kept', false, null, at(null), false],
  ] as const)('%s', (_, binned, first, now, stands) => {
    expect(standsAsLeft(binned, first, now)).toBe(stands)
  })
})
