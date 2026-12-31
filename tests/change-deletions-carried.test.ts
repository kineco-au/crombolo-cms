/**
 * Story 1078, step 5: a Library folder a change puts in the recycle bin, or takes out of it, does the
 * same on another site, with what is in it there still in it.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import type { ChangeBundle } from '@crombolo/transfer'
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
  const { first, second, key, carried } = copies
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
    expect(taken).toMatchObject({ status: 200, conflicts: [], notes: [], warnings: [] })
    const there = await places(second)
    expect(there).toEqual(await places(first))
    return { there, change: taken?.change as NonNullable<typeof taken>['change'] }
  }
  return { first, second, key, carried, at, places, bin, restore, both }
}

describe(`a Library folder binned, taken by another site (${dialectUnderTest}, story 1078)`, () => {
  test('it is in the bin there with all that was in it, and an undo there puts it back', async () => {
    const { second, places, bin, both } = await begun()
    const before = await places(second)
    const { there, change } = await both(() => bin('Item'))
    expect(there).toMatchObject({
      Item: 'bin: Recycle Bin',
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

  test('one deleted there for good since is made again, with what was in it', async () => {
    const { second, key, bin, restore, both } = await begun()
    await both(() => bin('Below'))
    await second.ok('DELETE', `/recycle-bin/element/folder/${key('Below')}`)
    const { there } = await both(() => restore('Below'))
    expect(there).toMatchObject({ Below: 'out: Item', Deep: 'out: Below' })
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
      Below: 'bin: Recycle Bin',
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
    expect(taken).toMatchObject({ status: 200, conflicts: [], notes: [STAYS], warnings: [STAYS] })
    expect(await at(second, key('Below'))).toBe('out: Item')
    expect(await at(second, own)).toBe('out: Below')
    expect(await at(second, key('Deep'))).toBe('bin: Recycle Bin')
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
