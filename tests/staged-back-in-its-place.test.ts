/** Story 1164: a deletion waiting in a workspace, taken back by a later change staged there, leaves the item in its place. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, ORIGIN } from './support/harness.ts'
import { CONFIG, changesOf, reverted } from './support/operation-site.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const KINDS = ['document', 'media'] as const
type Kind = (typeof KINDS)[number]
let s: OperationsSite | undefined
const closed = async () => {
  const was = s
  s = undefined
  await was?.close()
}
afterEach(closed)

const KEYS = new Map([...'ABCD'].map((name) => [name, crypto.randomUUID()]))
const keyOf = (name: string) => KEYS.get(name) as string

/** A site with A, B, C and D at the top of a tree. */
async function letters(kind: Kind) {
  const site = await operationsSite({ config: CONFIG })
  s = site
  await giveAdminsInstallCode(site.h)
  const type = {
    document: { documentType: { id: site.pageType } },
    media: { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } },
  }[kind]
  for (const [name, id] of KEYS)
    await site.ok('POST', `/${kind}`, {
      id,
      parent: null,
      ...type,
      values:
        kind === 'media' ? [] : [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    })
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
      .flatMap(({ key }) => [...KEYS].find(([, each]) => each === key)?.[0] ?? [])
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
  return { site, remote, order, changed, newest }
}

describe(`a deletion taken back by a change staged after it (${dialectUnderTest}, story 1164)`, () => {
  for (const [kind, by] of KINDS.flatMap((kind) => [
    [kind, 'restored'] as const,
    [kind, 'undone'] as const,
  ]))
    test(`${kind}, ${by}: it is where it is on the site the changes are from`, async () => {
      const from = await letters(kind)
      const bin = await from.changed((w) =>
        from.site.ok('PUT', `/${kind}/${keyOf('B')}/move-to-recycle-bin`, undefined, w),
      )
      const sort = await from.changed(async (w) => {
        const repository = new DocumentRepository(from.site.db, {
          nodeState: from.site.h.server.schema.nodeState,
        })
        const id = (await new WorkspaceRepository(from.site.db).byKey(w))?.id as number
        const sorting = [...'DCA'].map((name, sortOrder) => ({ key: keyOf(name), sortOrder }))
        expect(await repository.ofKind(kind).inWorkspace(id).sort(null, sorting)).toBe('sorted')
      })
      if (by === 'restored')
        await from.site.ok('PUT', `/recycle-bin/${kind}/${keyOf('B')}/restore`, { target: null })
      else
        expect((await reverted(from.site, (await changesOf(from.site))[1] as string)).ok).toBe(true)
      const restore = await from.newest()
      const should = await from.order()
      expect([...should].sort().join('')).toBe('ABCD')
      await closed()

      const to = await letters(kind)
      let into = ''
      for (const change of [bin, sort, restore]) {
        const query = into ? `&into=${into}` : ''
        const answer = await to.remote(`changes?stage=true${query}`, { method: 'PUT', ...change })
        const said = (await answer.json()) as { workspace: string; conflicts: unknown[] }
        expect(said.conflicts).toEqual([])
        into = said.workspace
      }
      await to.site.publishing(into)
      expect(await to.order()).toBe(should)
    })
})
