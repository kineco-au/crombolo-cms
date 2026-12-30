/**
 * Story 1129: an item edited on the site that takes a deletion is not deleted there unsaid, though
 * a change taken since is what last wrote it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { DA, EN, edited, live, stands, type TwoCopies, twoCopies } from './support/two-copies.ts'

const open: TwoCopies[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
}, 30_000)

describe(`an item edited where its deletion is taken (${dialectUnderTest}, story 1129)`, () => {
  for (const [kind, name] of [
    ['document', 'Section'],
    ['media', 'Album'],
    ['element', 'Saying'],
  ] as const)
    for (const [says, when] of [
      ['before the last change taken', 1],
      ['between two taken', 2],
    ] as const)
      test(`${kind}: edited ${says}, it is a conflict and stays`, async () => {
        const both = await twoCopies()
        open.push(both)
        const { first, second } = both
        const key = both.key(name)
        const write = async (
          s: typeof first,
          title: string,
          culture: string,
          workspace?: string,
        ) => {
          await edited(s, kind, key, { title }, { culture, workspace })
          if (kind !== 'media' && !workspace)
            await s.ok('PUT', `/${kind}/${key}/publish`, live(culture))
        }
        await both.closed()
        await second.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
        for (const n of [1, 2]) {
          if (n === when) {
            await write(second, 'Skrevet her', DA)
            await second.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
          }
          const [taken] = await both.carried(() =>
            both.published((w) => write(first, `Edit ${n}`, EN, w)),
          )
          expect(taken?.conflicts).toEqual([])
        }
        expect((await stands(second, kind, key))?.text('title', DA)).toBe('Skrevet her')

        const [deletion] = await both.carried(() =>
          both.published((w) =>
            first.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, w),
          ),
        )
        expect(deletion?.conflicts.join(' ')).toContain(
          'was changed here since, so it is not deleted',
        )
        expect(await stands(second, kind, key)).toMatchObject({ binned: false })
      }, 30_000)
})
