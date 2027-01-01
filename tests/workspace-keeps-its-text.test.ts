/** Story 1051: a workspace shows and publishes what it has of an item, whatever Main has since. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { DocumentAggregate } from '@crombolo/core'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { type Item, stateOf } from './support/operation-rules.ts'
import { using } from './support/placed-in-a-workspace.ts'
import { expectUndamaged } from './support/undamaged.ts'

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
            const inMain = (await stateOf(s)).get(key)?.live
            expect(await goLive(key)).toBe('done')
            const { name: is, title, live } = (await stateOf(s, here)).get(key) as Item
            expect([is, title]).toEqual([was.name, was.title] as never)
            // What Main has live stays so, as the workspace changed none of it.
            expect(live).toEqual(inMain ?? { name: was.name, title: was.title })
          }))

      test('one Main changed and published since is live there with its own name and text', () =>
        using(tree, async ({ s, goLive, here }) => {
          const key = keyNamed(s.labels, 'Deep')
          const was = (await stateOf(s, here)).get(key) as Item
          await s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures: null })
          await s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures: null }, here)
          await s.change(kind, key, 'Main’s own')
          await s.ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
          expect(await goLive(key)).toBe('done')
          const own = { name: was.name, title: was.title }
          expect((await stateOf(s, here)).get(key)).toMatchObject({ ...own, live: own })
          // Main's text is live already and the workspace changed none, so nothing is asked.
          const at = `${s.workspaces}/${here}/publish`
          const asked = async () => {
            const { conflicts, findings } = await s.read<{
              conflicts: Array<{ field: string }>
              findings: Array<{ id: string }>
            }>(at)
            return [...conflicts.map((c) => c.field), ...findings.map((f) => f.id.split(':')[0])]
          }
          expect(await asked()).toEqual([])
          await s.change(kind, key, 'Main’s since')
          expect(await asked()).toEqual([])
          await s.change(kind, key, 'The workspace’s', here)
          expect(await asked()).toContain('@name')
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

  for (const cultures of [[DA], [EN, DA]] as const)
    test(`in ${cultures.join(' and ')}, the name and the text it is set live with are one version’s`, async () => {
      const s = await languageSite({ varies: true, workspaces: true })
      const send = async (method: string, path: string, body: unknown, workspace?: string) => {
        const answer = await s.h.call(path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(workspace ? { 'crombolo-workspace': workspace } : {}),
          },
          body: JSON.stringify(body),
        })
        expect(answer.status, await answer.clone().text()).toBeLessThan(300)
        return answer
      }
      try {
        const names: Record<string, string> = { [EN]: 'Home', [DA]: 'Hjem' }
        const titles: Record<string, string> = { [EN]: 'Welcome', [DA]: 'Velkommen' }
        const home = await s.create(names, titles)
        await s.publish(home, [EN, DA])
        const opened = await send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Here' })
        const { key } = (await opened.json()) as { key: string }
        const id = (await new WorkspaceRepository(s.db).byKey(key))?.id as number
        const here = new DocumentRepository(s.db).inWorkspace(id)
        const said = (doc: DocumentAggregate | undefined) => ({
          names: Object.fromEntries((doc?.variants ?? []).map((v) => [v.culture, v.name])),
          titles: Object.fromEntries(
            (doc?.values ?? []).filter((v) => v.alias === 'title').map((v) => [v.culture, v.value]),
          ),
        })
        const path = `${V1}/document/${home}`
        await send('PUT', `${path}/unpublish`, { cultures })
        await send('PUT', `${path}/unpublish`, { cultures }, key)
        await s.save(
          home,
          { [EN]: 'Home now', [DA]: 'Hjem nu' },
          { [EN]: 'Welcome now', [DA]: 'Velkommen nu' },
        )
        await s.publish(home, [EN, DA])
        const bringBack = `${BACKOFFICE}/crombolo/api/publishing/bring-back`
        const back = await send('POST', bringBack, { page: home, cultures }, key)
        expect(await back.json()).toMatchObject({ outcome: 'done' })
        expect(said(await here.byKey(home))).toEqual({ names, titles })
        const up = (await here.workspaceLiveness(home))?.cultures.filter((c) => c.live)
        expect(up?.map((c) => c.culture).sort()).toEqual([DA, EN].sort())
        await expectUndamaged(s.h)
      } finally {
        await s.close()
      }
    })
})
