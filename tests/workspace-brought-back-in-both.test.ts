/** Story 1055: what a workspace brings back that Main has taken down too, or that is beneath what Main has down. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { stateOf } from './support/operation-rules.ts'
import { type SequenceSite, sequenceSite, type Tree } from './support/operation-site.ts'
import { expectUndamaged } from './support/undamaged.ts'

setDefaultTimeout(60_000)

async function on(tree: Tree, act: (s: SequenceSite, workspace: string) => Promise<void>) {
  const s = await sequenceSite(tree)
  try {
    await act(s, await s.opened('Here'))
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
}
const bringBack = async (s: SequenceSite, workspace: string, key: string) => {
  const answer = await s.send('POST', s.bringBack, { page: key }, workspace)
  const { outcome, reasons } = (await answer.json()) as { outcome: string; reasons?: string[] }
  return { outcome, says: reasons?.join(' ') ?? '' }
}
const down = (s: SequenceSite, key: string, workspace?: string) =>
  s.ok(
    'PUT',
    `/${s.tree === 'pages' ? 'document' : 'element'}/${key}/unpublish`,
    { cultures: null },
    workspace,
  )
const publish = async (s: SequenceSite, workspace: string) => {
  const at = `${s.workspaces}/${workspace}/publish`
  const { findings } = await s.read<{ findings: Array<{ id: string }> }>(at)
  const accept = findings.map(({ id }) => id)
  await s.ok('POST', at, { accept })
  return accept.map((id) => id.split(':')[0])
}

describe(`brought back in a workspace (story 1055, ${dialectUnderTest})`, () => {
  for (const tree of ['pages', 'library'] as const)
    test(`${tree}: taken down there and then in Main, it goes live with the workspace`, () =>
      on(tree, async (s, workspace) => {
        const key = s.keys.deep
        const was = (await stateOf(s)).get(key)
        await down(s, key, workspace)
        await down(s, key)
        expect(await bringBack(s, workspace, key)).toEqual({ outcome: 'done', says: '' })
        expect((await stateOf(s, workspace)).get(key)?.live).toEqual(was?.live)
        await publish(s, workspace)
        expect((await stateOf(s)).get(key)?.live).toEqual(was?.live)
      }))

  test('taken down there and then in Main, beneath a page Main has down, it is refused', () =>
    on('pages', async (s, workspace) => {
      const { item, above } = s.keys
      await down(s, item, workspace)
      await down(s, item)
      await down(s, above)
      const { outcome, says } = await bringBack(s, workspace, item)
      expect(outcome).toBe('refused')
      expect(says).toBeTruthy()
      expect((await stateOf(s, workspace)).get(item)?.live).toBeNull()
    }))

  test('taken down there alone, beneath a page Main has down, it is as Main has it', () =>
    on('pages', async (s, workspace) => {
      const { item, above } = s.keys
      const was = (await stateOf(s)).get(item)
      await down(s, above)
      await down(s, item, workspace)
      expect(await bringBack(s, workspace, item)).toEqual({ outcome: 'done', says: '' })
      expect(await publish(s, workspace)).toEqual([])
      expect((await stateOf(s)).get(item)).toEqual(was as never)
    }))
})
