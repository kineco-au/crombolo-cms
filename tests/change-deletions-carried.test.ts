/**
 * Story 1078, step 5: a Library folder a change puts in the recycle bin, or takes out of it, does the
 * same on another site, with what is in it there still in it.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { binnedOutOf, foldersGoing } from '@crombolo/content'
import { NodeRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import type { ChangeBundle } from '@crombolo/transfer'
import {
  folderOutTo,
  outermostFirst,
  withoutFoldersOut,
} from '../packages/server/src/change-folders.ts'
import { mergeRefusals } from '../packages/server/src/workspaces.ts'
import { someone } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { ORIGIN } from './support/harness.ts'
import { CHANGES, changesOf } from './support/operation-site.ts'
import { untar } from './support/tar.ts'
import { type TwoCopies, twoCopies } from './support/two-copies.ts'
import type { OperationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

let copies: TwoCopies | undefined
afterEach(async () => {
  await copies?.close()
  copies = undefined
})

const NAMES = ['Above', 'Item', 'Below', 'Deep', 'Newer', 'Never', 'Down']

async function begun() {
  copies = await twoCopies('library')
  const { first, second, key, carried, takeFrom: take, closed } = copies
  /** Where an item or a folder is: in which, or at the top, and whether in the bin. */
  const at = async (s: OperationsSite, of: string) => {
    const nodes = new NodeRepository(s.db)
    const node = await nodes.byKey(of)
    if (!node) return 'gone'
    const within = node.parentId > 0 ? (await nodes.byId(node.parentId))?.text : 'the top'
    return `${node.trashed ? 'bin' : 'out'}: ${within}`
  }
  const places = async (s: OperationsSite) =>
    Object.fromEntries(
      await Promise.all(NAMES.map(async (name) => [name, await at(s, key(name))] as const)),
    )
  const bin = (name: string, s = first) =>
    s.ok('PUT', `/element/folder/${key(name)}/move-to-recycle-bin`, {})
  const restore = (name: string, target?: string | null) =>
    first.ok(
      'PUT',
      `/recycle-bin/element/folder/${key(name)}/restore`,
      target === undefined ? {} : { target: target === null ? null : { id: key(target) } },
    )
  /** Does it on the first, which the second takes with nothing said, and has all where it has it. */
  const both = async (act: () => Promise<unknown>) => {
    const [taken, ...more] = await carried(act)
    expect(more).toEqual([])
    expect(taken).toMatchObject({ status: 200, conflicts: [], warnings: [] })
    expect(taken?.notes.filter((says) => /folder/.test(says))).toEqual([])
    const there = await places(second)
    expect(there).toEqual(await places(first))
    return { there, change: taken?.change as NonNullable<typeof taken>['change'] }
  }
  return { first, second, key, carried, take, closed, at, places, bin, restore, both }
}

describe(`a Library folder binned, taken by another site (${dialectUnderTest}, story 1078)`, () => {
  test('it is in the bin there with all that was in it, and an undo there puts it back', async () => {
    const { second, places, bin, both } = await begun()
    const before = await places(second)
    const { there, change } = await both(() => bin('Item'))
    expect(there).toMatchObject({
      Item: 'bin: the top',
      Below: 'bin: Item',
      Deep: 'bin: Below',
    })
    expect(change.foldersBinned?.map(({ name }) => name).sort()).toEqual(['Below', 'Item'])

    const [id] = await changesOf(second)
    const undone = await second.send('POST', `${CHANGES}/${id}/revert`, {})
    expect([undone.status, undone.ok ? '' : await undone.text()]).toEqual([200, ''])
    expect(await places(second)).toEqual(before)
  })

  test('taken out of the bin, it comes out there with all in it, where the first has it', async () => {
    const { bin, restore, both } = await begun()
    await both(() => bin('Item'))
    const { there, change } = await both(() => restore('Item'))
    expect(there).toMatchObject({ Item: 'out: Above', Below: 'out: Item', Deep: 'out: Below' })
    expect(change.foldersRestored?.map(({ name }) => name)).toEqual(['Item', 'Below'])

    await both(() => bin('Below'))
    const elsewhere = await both(() => restore('Below', 'Target'))
    expect(elsewhere.there).toMatchObject({ Below: 'out: Target', Deep: 'out: Below' })
  })

  test('one deleted there for good since is made again with what is in it (story 1279)', async () => {
    const { first, second, key, carried, places, bin, restore, both } = await begun()
    await both(() => bin('Below'))
    await second.ok('DELETE', `/recycle-bin/element/folder/${key('Below')}`)
    const [taken] = await carried(() => restore('Below'))
    expect(taken).toMatchObject({ status: 200, conflicts: [], warnings: [] })
    expect(taken?.notes).toEqual(['1 arrives not live: Deep'])
    expect(await places(second)).toEqual(await places(first))
  })

  test('one with nothing in it, deleted there for good since, is named', async () => {
    const { first, second, key, carried, at, bin, restore, both } = await begun()
    await both(() =>
      first.ok('PUT', `/element/${key('Deep')}/move`, { target: { id: key('Target') } }),
    )
    await both(() => bin('Below'))
    await second.ok('DELETE', `/recycle-bin/element/folder/${key('Below')}`)
    const [taken] = await carried(() => restore('Below'))
    expect(taken).toMatchObject({ status: 200, conflicts: [], warnings: [] })
    expect(taken?.notes).toEqual([
      expect.stringContaining('The folder "Below" isn’t here any more, so it isn’t put back.'),
    ])
    expect(await at(second, key('Below'))).toBe('gone')
  })

  test('undone on the first, both the bin and the restore are taken', async () => {
    const { first, bin, restore, both } = await begun()
    const undo = async () => {
      const [id] = await changesOf(first)
      return first.send('POST', `${CHANGES}/${id}/revert`, {})
    }
    await both(() => bin('Item'))
    expect((await both(undo)).there).toMatchObject({ Item: 'out: Above', Deep: 'out: Below' })
    await both(() => bin('Below'))
    await both(() => restore('Below'))
    expect((await both(undo)).there).toMatchObject({
      Below: 'bin: the top',
      Deep: 'bin: Below',
    })
  })
})

describe(`with something else in it there (${dialectUnderTest}, story 1078)`, () => {
  const STAYS = 'The folder "Below" stays, as something else is in it.'

  test('it stays with that, what was in it goes, and the answer names it', async () => {
    const { second, key, carried, at, bin } = await begun()
    const own = await second.make('element', 'Own', key('Below'))
    const [taken] = await carried(() => bin('Below'))
    expect(taken).toMatchObject({
      status: 200,
      conflicts: [],
      notes: [expect.stringContaining(STAYS)],
    })
    expect(taken?.warnings).toEqual([STAYS])
    expect(await at(second, key('Below'))).toBe('out: Item')
    expect(await at(second, own)).toBe('out: Below')
    expect(await at(second, key('Deep'))).toBe('bin: the top')
  })

  test('put in it after it was staged, it is named by the publish', async () => {
    const { second, key, carried, at, bin } = await begun()
    const [taken] = await carried(() => bin('Below'), {
      staged: () => second.make('element', 'Own', key('Below')),
    })
    expect(taken).toMatchObject({ status: 200, conflicts: [], notes: [], warnings: [STAYS] })
    expect(await at(second, key('Below'))).toBe('out: Item')
  })
})

describe(`while it is staged there (${dialectUnderTest}, story 1078)`, () => {
  test('one binned, then taken out by the next change staged with it, stays where it was', async () => {
    const { first, second, places, bin, restore, take, closed } = await begun()
    const before = await places(second)
    await bin('Item')
    await closed()
    await restore('Item')
    await closed()
    const [last, one] = await changesOf(first)
    const remote = (s: OperationsSite, path: string, init: RequestInit = {}) =>
      s.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
          ...init,
          headers: { cookie: s.h.cookie(), ...(init.headers as Record<string, string>) },
        }),
      )
    const taken = await take(`changes/${one}/bundle`, {
      staged: async (workspace) => {
        const given = await remote(first, `changes/${last}/bundle`)
        const answer = await remote(second, `changes?stage=true&into=${workspace}`, {
          method: 'PUT',
          body: new Uint8Array(await given.arrayBuffer()),
          headers: {
            'crombolo-sha256': given.headers.get('crombolo-sha256') as string,
            'content-type': 'application/gzip',
          },
        })
        expect([answer.status, await answer.json()]).toMatchObject([200, { conflicts: [] }])
      },
    })
    expect(taken).toMatchObject({ status: 200, conflicts: [], warnings: [] })
    expect(await places(second)).toEqual(before)
  })

  test('the open workspace names the folder to a site that takes it from there', async () => {
    const { second, key, carried, bin } = await begun()
    let named: unknown
    await carried(() => bin('Below'), {
      staged: async (workspace) => {
        const answer = await second.h.server.fetch(
          new Request(
            `${ORIGIN}${REMOTE_API_PATH}/environments/production/workspaces/${workspace}/change`,
            { headers: { cookie: second.h.cookie() } },
          ),
        )
        const packed = untar(new Uint8Array(await answer.arrayBuffer())).get('change.json')
        named = (JSON.parse(new TextDecoder().decode(packed)) as ChangeBundle).foldersBinned
      },
    })
    expect(named).toMatchObject([{ key: key('Below'), name: 'Below' }])
  })
})

describe(`an empty one (${dialectUnderTest}, story 1078)`, () => {
  test('it goes and comes back too', async () => {
    const { bin, restore, both, at, second, key } = await begun()
    await both(() => bin('Within'))
    expect(await at(second, key('Within'))).toBe('bin: the top')
    await both(() => restore('Within'))
    expect(await at(second, key('Within'))).toBe('out: Target')
  })
})

test(`a person who may not delete the folder may not publish it (${dialectUnderTest}, story 1078)`, async () => {
  const { first, key } = await begun()
  const folder = { key: key('Item'), name: 'Item', parentKey: null }
  const asks = (start: string) =>
    mergeRefusals(
      first.db,
      someone({ start: { element: { root: false, keys: [key(start)] } } }),
      { pages: [], pending: [], conflicts: [], findings: [] },
      { id: 0, stagedChanges: [{ key: key('Deep'), name: null, foldersBinned: [folder] }] },
    )
  expect(await asks('Above')).toEqual([])
  expect(await asks('Target')).toEqual(['You may not delete the folder "Item".'])
})

describe('which folders go (story 1078)', () => {
  const folder = (key: string, parentKey: string | null, ...inside: string[]) => ({
    key,
    name: key,
    parentKey,
    inside,
  })
  const keys = (list: Array<{ key: string }>) => list.map(({ key }) => key)
  const CASES = [
    ['an empty one', [folder('a', null)], [], ['a'], ['a'], []],
    ['one in another', [folder('a', null, 'b'), folder('b', 'a')], [], ['a', 'b'], ['a'], []],
    ['one with another item in it', [folder('a', null, 'x')], [], [], [], ['a']],
    ['one with what goes in it', [folder('a', null, 'x')], ['x'], ['a'], ['a'], []],
    [
      'one in another that stays',
      [folder('a', null, 'b', 'x'), folder('b', 'a')],
      [],
      ['b'],
      ['b'],
      ['a'],
    ],
    [
      'something else in the inner one',
      [folder('a', null, 'b', 'x'), folder('b', 'a', 'x')],
      [],
      [],
      [],
      ['a', 'b'],
    ],
  ] as const

  for (const [what, folders, goes, going, tops, stays] of CASES)
    test(what, () => {
      const said = foldersGoing(folders, new Set(goes))
      expect([keys(said.going), keys(said.tops), keys(said.stays)]).toEqual([
        [...going],
        [...tops],
        [...stays],
      ])
    })

  test('an item goes back in the folder it was in, where the change binned both', () => {
    const kept = (key: string, parentKey: string | null) => ({
      path: `pages/${key}`,
      before: JSON.stringify({ parentKey }),
    })
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(
      (n) => `${n.repeat(8)}-0000-4000-8000-000000000000`,
    )
    const taken = [a, b, c].map((key, n) => ({
      key: key as string,
      kind: 'element',
      action: n === 2 ? 'update' : 'recycle',
    }))
    const items = [a, b, c].map((key, n) => kept(key as string, (n === 1 ? null : d) as string))
    expect(binnedOutOf(new Set([d as string]), taken, items)).toEqual([
      { key: a as string, parentKey: d as string },
    ])
  })

  test('one is taken out of the bin to where it was, unless that is there or gone', () => {
    expect(folderOutTo('A', 'none')).toEqual({})
    expect(folderOutTo('A', 'here')).toEqual({ into: true })
    expect(folderOutTo('A', 'binned').conflict).toContain('is in the recycle bin here')
    expect(folderOutTo('A', 'missing').note).toContain('goes at the top')
  })

  test('one a later change takes out of the bin is no longer to go in it', () => {
    const entry = (...names: string[]) => ({
      key: 'one',
      name: null,
      ...(names.length > 0
        ? { foldersBinned: names.map((key) => ({ key, name: key, parentKey: null })) }
        : {}),
    })
    expect(withoutFoldersOut([entry('a', 'b')], [{ key: 'a' }])).toEqual([entry('b')])
    expect(withoutFoldersOut([entry('a')], [{ key: 'a' }])).toEqual([entry()])
  })

  test('folders are named with each after the one it is in', () => {
    const list = [folder('c', 'b'), folder('a', 'z'), folder('b', 'a')]
    expect(keys(outermostFirst(list))).toEqual(['a', 'b', 'c'])
  })
})
