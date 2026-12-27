/**
 * Story 926: `crombolo` with `--workspace` on Main's pages and Library items where Main has a
 * draft: in each state, in a site's folder and on a hosted site. What each publish does is held to
 * "What goes live" in docs/workspaces.md by `publish()`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { WITH_A_DRAFT } from './support/workspace-operations.ts'
import { WAYS, type Way } from './support/workspace-ways.ts'

for (const [where, start] of WAYS)
  describe(`--workspace where Main has a draft, ${where} (story 926)`, () => {
    let way: Way
    beforeAll(async () => {
      way = await start()
    }, 60_000)
    afterAll(() => way.close())

    for (const inMain of WITH_A_DRAFT)
      for (const kind of ['document', 'element'] as const)
        test(`${kind === 'document' ? 'pages' : 'Library items'}, ${inMain} in Main: updated, moved, copied and deleted`, async () => {
          const { s } = way
          s.inMain = inMain
          const [here, other] = [await s.opened(), await s.opened()]
          const look = async (workspace?: string) =>
            (await s.seen(kind, workspace)).sort((a, b) => a.key.localeCompare(b.key))
          const command = async (...args: string[]) => {
            const all = [...args, '--workspace', here, '-o', 'json']
            const done = await s.quiet(look, other, () => way.run(all))
            expect(done.code, `${all.join(' ')}: ${done.err}${done.out}`).toBe(0)
          }
          const at = async (key: string) => {
            const name = (await look(here)).find((i) => i.key === key)?.name
            return kind === 'document' ? key : `library:/${name}`
          }
          const [updated, moved, copied, deleted] = [
            await s.item(kind, 'untouched', here),
            await s.item(kind, 'changed', here),
            await s.item(kind, 'untouched', here),
            await s.item(kind, 'changed', here),
          ]
          const holder = s.fresh('Menus')
          if (kind === 'element')
            await s.ok('POST', '/element/folder', { name: holder, parent: null })
          const to = kind === 'element' ? `library:/${holder}` : await s.item(kind, 'made', here)
          await command('content', 'update', await at(updated), '--set', 'title=Updated')
          await command('content', 'move', await at(moved), '--to', to)
          await command('content', 'copy', await at(copied), '--to', to)
          await command('content', 'delete', await at(deleted))
          await s.publish(here)
          const main = await look()
          expect(main.find((i) => i.key === updated)?.title).toBe('Updated')
          expect(main.find((i) => i.key === moved)?.parent).not.toBeNull()
          expect(main.some((i) => i.key === deleted)).toBe(false)
        }, 60_000)
  })
