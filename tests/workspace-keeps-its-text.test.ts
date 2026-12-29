/** Story 1051: a workspace shows and publishes what it has of an item, whatever Main has since. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { type Item, stateOf } from './support/operation-rules.ts'
import { using } from './support/placed-in-a-workspace.ts'

setDefaultTimeout(60_000)

describe(`a workspace keeps the text it has (${dialectUnderTest}, story 1051)`, () => {
  for (const [tree, kind] of [
    ['pages', 'document'],
    ['library', 'element'],
  ] as const)
    describe(tree, () => {
      const keyNamed = (labels: ReadonlyMap<string, string>, name: string) =>
        [...labels].find(([, each]) => each === name)?.[0] as string

      for (const name of ['Never', 'Down', 'Newer', 'Deep'])
        test(`${name}, taken down there and changed in Main, is brought back with its own text`, () =>
          using(tree, async ({ s, goLive, here }) => {
            const key = keyNamed(s.labels, name)
            const was = (await stateOf(s, here)).get(key) as Item
            await s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures: null }, here)
            await s.change(kind, key, 'Main’s own')
            expect(await goLive(key)).toBe('done')
            const { name: is, title, live } = (await stateOf(s, here)).get(key) as Item
            expect([is, title]).toEqual([was.name, was.title] as never)
            expect(live).not.toMatchObject({ name: 'Main’s own' })
          }))

      test('one down in Main, set to go live and then changed there too, asks which', () =>
        using(tree, async ({ s, goLive, here }) => {
          const key = keyNamed(s.labels, 'Never')
          await s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures: null }, here)
          await s.change(kind, key, 'Main’s own')
          expect(await goLive(key)).toBe('done')
          await s.change(kind, key, 'The workspace’s', here)
          const plan = await s.read<{ conflicts: Array<{ field: string }> }>(
            `${s.workspaces}/${here}/publish`,
          )
          expect(plan.conflicts.map((c) => c.field)).toContain('@name')
        }))
    })
})
