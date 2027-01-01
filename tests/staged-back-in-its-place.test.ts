/** Story 1164: a deletion waiting in a workspace, taken back by a later change staged there, leaves the item in its place. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, ORIGIN } from './support/harness.ts'
import { CONFIG } from './support/operation-site.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const KINDS = ['document', 'media'] as const
const EVERY_KIND = [...KINDS, 'element'] as const
type Kind = (typeof EVERY_KIND)[number]
let s: OperationsSite | undefined
const closed = async () => {
  const was = s
  s = undefined
  await was?.close()
}
afterEach(closed)

const KEYS = new Map([...'ABCD'].map((name) => [name, crypto.randomUUID()]))
const X = crypto.randomUUID()
const keyOf = (name: string) => (name === 'X' ? X : KEYS.get(name)) as string

/** A site with A, B, C and D at the top of a tree, made in that order unless told otherwise. */
async function letters(kind: Kind, names = 'ABCD') {
  const site = await operationsSite({ config: CONFIG })
  s = site
  await giveAdminsInstallCode(site.h)
  const type = {
    document: { documentType: { id: site.pageType } },
    media: { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } },
    element: { documentType: { id: site.promoType } },
  }[kind]
  const make = (name: string, workspace?: string) =>
    site.ok(
      'POST',
      `/${kind}`,
      {
        id: keyOf(name),
        parent: null,
        ...type,
        values:
          kind === 'media' ? [] : [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
  for (const name of names) await make(name)
  const remote = async (path: string, init: RequestInit = {}) => {
    const answer = await site.h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: site.h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
    expect(answer.status, await answer.clone().text()).toBe(200)
    return answer
  }
  const order = async () =>
    (await new DocumentRepository(site.db).ofKind(kind).children(null, 0, 100)).items
      .flatMap(({ key }) => [...'ABCDX'].find((name) => keyOf(name) === key) ?? [])
      .join('')
  /** The newest change of Main's, as it is taken from here. */
  const newest = async () => {
    const { items } = (await (await remote('changes')).json()) as { items: Array<{ id: string }> }
    const taken = await remote(`changes/${items[0]?.id}/bundle`)
    return {
      body: await taken.bytes(),
      headers: {
        'crombolo-sha256': taken.headers.get('crombolo-sha256') as string,
        'content-type': 'application/gzip',
      },
    }
  }
  const changed = async (work: (workspace: string) => Promise<unknown>) => {
    const workspace = await site.opened()
    await work(workspace)
    await site.publishing(workspace)
    return newest()
  }
  const inOrder = (names: string) =>
    changed(async (w) => {
      const repository = new DocumentRepository(site.db, {
        nodeState: site.h.server.schema.nodeState,
      })
      const id = (await new WorkspaceRepository(site.db).byKey(w))?.id as number
      const sorting = [...names].map((name, sortOrder) => ({ key: keyOf(name), sortOrder }))
      expect(await repository.ofKind(kind).inWorkspace(id).sort(null, sorting)).toBe('sorted')
    })
  const binned = (name = 'B') =>
    changed((w) => site.ok('PUT', `/${kind}/${keyOf(name)}/move-to-recycle-bin`, undefined, w))
  const restored = async (name = 'B') => {
    await site.ok('PUT', `/recycle-bin/${kind}/${keyOf(name)}/restore`, { target: null })
    return newest()
  }
  const made = () => changed((w) => make('X', w))
  return { site, remote, order, binned, inOrder, restored, made }
}

type Letters = Awaited<ReturnType<typeof letters>>
type Taken = Awaited<ReturnType<Letters['binned']>>

/** Stages each in one workspace, publishes it, and says the order then. */
async function taken(to: Letters, changes: readonly Taken[]): Promise<string> {
  let into = ''
  for (const change of changes) {
    const query = into ? `&into=${into}` : ''
    const answer = await to.remote(`changes?stage=true${query}`, { method: 'PUT', ...change })
    const said = (await answer.json()) as { workspace: string; conflicts: unknown[] }
    expect(said.conflicts).toEqual([])
    into = said.workspace
  }
  await to.site.publishing(into)
  return to.order()
}

describe(`a deletion taken back by a change staged after it (${dialectUnderTest}, story 1164)`, () => {
  for (const [kind, between] of KINDS.flatMap((kind) => [
    [kind, ''] as const,
    [kind, ', the others put in order between'] as const,
  ]))
    test(`${kind}${between}: it is where it is on the site the changes are from`, async () => {
      const from = await letters(kind)
      const changes = [await from.binned()]
      if (between) changes.push(await from.inOrder('DCA'))
      changes.push(await from.restored())
      const should = await from.order()
      expect([...should].sort().join('')).toBe('ABCD')
      await closed()
      expect(await taken(await letters(kind), changes)).toBe(should)
    })
})

describe(`what is placed after an order staged in the same workspace (${dialectUnderTest}, story 1164)`, () => {
  for (const kind of KINDS) {
    test(`${kind}: one restored that is in the recycle bin there`, async () => {
      const from = await letters(kind)
      const deletion = await from.binned()
      const changes = [await from.inOrder('DCA'), await from.restored()]
      const should = await from.order()
      await closed()
      const to = await letters(kind)
      expect(await taken(to, [deletion])).toBe('ACD')
      expect(await taken(to, changes)).toBe(should)
    })

    test(`${kind}: one made`, async () => {
      const from = await letters(kind)
      const changes = [await from.inOrder('DCAB'), await from.made()]
      expect(await from.order()).toBe('DCABX')
      await closed()
      expect(await taken(await letters(kind), changes)).toBe('DCABX')
    })

    test(`${kind}: another order`, async () => {
      const from = await letters(kind)
      const changes = [await from.inOrder('DCBA'), await from.inOrder('DCAB')]
      await closed()
      expect(await taken(await letters(kind), changes)).toBe('DCAB')
    })
  }
})

/** Each is deleted on both sites first; then what one does is staged in one workspace of the other. */
const TOGETHER: ReadonlyArray<
  readonly [says: string, gone: string, does: (from: Letters) => Promise<Taken[]>]
> = [
  [
    'restored after an order',
    'B',
    async (from) => [await from.inOrder('DCA'), await from.restored()],
  ],
  [
    'restored before an order',
    'B',
    async (from) => [await from.restored(), await from.inOrder('DCBA')],
  ],
  ['two restored', 'BC', async (from) => [await from.restored('B'), await from.restored('C')]],
  [
    'two restored, the later first',
    'BC',
    async (from) => [await from.restored('C'), await from.restored('B')],
  ],
  [
    'the last two restored',
    'CD',
    async (from) => [await from.restored('D'), await from.restored('C')],
  ],
  [
    'restored, and one made after an order',
    'B',
    async (from) => [await from.inOrder('DCA'), await from.restored(), await from.made()],
  ],
]

describe(`what is restored beside other work staged in the workspace (${dialectUnderTest}, story 1298)`, () => {
  for (const kind of EVERY_KIND)
    for (const [says, gone, does] of TOGETHER)
      for (const names of ['ABCD', 'ACBD'])
        test(`${kind}: ${says}, made ${names} there`, async () => {
          const from = await letters(kind)
          const deletions: Taken[] = []
          for (const name of gone) deletions.push(await from.binned(name))
          const changes = await does(from)
          const should = await from.order()
          await closed()
          const to = await letters(kind, names)
          await taken(to, deletions)
          expect(await taken(to, changes)).toBe(should)
        })
})
