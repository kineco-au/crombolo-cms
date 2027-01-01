/** Story 1119: the undo of an undo, published, brings back exactly what the first change made. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository, NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { EN } from './support/language-site.ts'
import { closeChanges } from './support/operation-site.ts'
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

  for (const [kind, called] of [
    ['media', 'a media item'],
    ['document', 'a page'],
    ['element', 'a Library item'],
  ] as const)
    test(`${called} deleted from the bin: in the bin again, and out of it`, async () => {
      const top = await s.make(kind, s.fresh('Gone'), null)
      const below = kind === 'element' ? top : await s.make(kind, s.fresh('Below'), top)
      await new DocumentRepository(s.db, { kind }).moveToRecycleBin(top)
      // Deleted in the change that made it, there is nothing to undo.
      await closeChanges(s)
      await thereAndBack(
        async () => {
          const [a, b] = [await at(top), await at(below)]
          return [a?.name, a?.trashed, b?.name, b?.trashed]
        },
        async () => {
          await s.ok('DELETE', `/recycle-bin/${kind}/${top}`)
          return newest()
        },
      )
    })

  test('a Library folder deleted from the bin: in the bin again, and out of it', async () => {
    const answer = await s.ok('POST', '/element/folder', { name: s.fresh('Folder'), parent: null })
    const folder = decodeURIComponent(answer.headers.get('umb-generated-resource') as string)
    const inside = await s.make('element', s.fresh('Inside'), folder)
    await s.ok('PUT', `/element/folder/${folder}/move-to-recycle-bin`, {})
    await closeChanges(s)
    await thereAndBack(
      async () => [(await at(folder))?.trashed, (await at(inside))?.trashed],
      async () => {
        await s.ok('DELETE', `/recycle-bin/element/folder/${folder}`)
        return newest()
      },
    )
  })
})
