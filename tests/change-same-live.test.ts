/**
 * What is live on one copy of a site is live on the other once it takes the change, and what is
 * down is down (stories 1075, 1076 and 1083).
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import {
  DA,
  EN,
  edited,
  live,
  servedOf,
  stands,
  type TwoCopies,
  twoCopies,
} from './support/two-copies.ts'

const open: TwoCopies[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
}, 30_000)
const sites = async (...args: Parameters<typeof twoCopies>) => {
  const both = await twoCopies(...args)
  open.push(both)
  return both
}
const conflictsOf = (taken: ReadonlyArray<{ conflicts: string[] }>) =>
  taken.flatMap(({ conflicts }) => conflicts)
const title = (text: string) => ({ values: [{ alias: 'title', culture: null, value: text }] })

describe(`taken down on one site, down on the other (${dialectUnderTest}, story 1076)`, () => {
  test('a language taken down stays down through what is done to the page next', async () => {
    const both = await sites()
    const { first, second } = both
    const page = both.key('Section')
    const danish = async () =>
      (await servedOf(second, 'document', page)).filter((each) => each.includes(DA))
    const down = await both.carried(() =>
      first.ok('PUT', `/document/${page}/unpublish`, { cultures: [DA] }),
    )
    expect(conflictsOf(down)).toEqual([])
    expect(await danish()).toEqual([])

    const login = { id: both.key('Sign in') }
    const closed = await both.carried(() =>
      first.ok('POST', `/document/${page}/public-access`, {
        memberUserNames: [],
        memberGroupNames: ['Friends'],
        loginDocument: login,
        errorDocument: login,
      }),
    )
    expect(closed[0]?.change.pages[0]?.publishes).toBeUndefined()
    expect(await danish()).toEqual([])

    await both.carried(async () => {
      await edited(first, 'document', page, { title: 'In English' }, { culture: EN })
      await first.ok('PUT', `/document/${page}/publish`, live(EN))
    })
    expect(await servedOf(second, 'document', page)).toEqual([`title ${EN}: In English`])
  }, 30_000)

  test('a publish undone is undone there: one never live is down, and one live before is as it was', async () => {
    const both = await sites('pages')
    const { first, second } = both
    for (const name of ['Never', 'Newer']) {
      const page = both.key(name)
      const was = await stands(first, 'document', page)
      const wasLive = await servedOf(first, 'document', page)
      await both.carried(() => first.ok('PUT', `/document/${page}/publish`, live(null)))
      expect(await servedOf(second, 'document', page)).toEqual(
        await servedOf(first, 'document', page),
      )
      expect(await servedOf(second, 'document', page)).not.toEqual(wasLive)
      expect(conflictsOf(await both.carried(() => both.undone()))).toEqual([])
      expect(await servedOf(second, 'document', page), name).toEqual(wasLive)
      expect(await stands(second, 'document', page), name).toMatchObject({
        states: was?.states,
        values: was?.values,
      })
    }
  }, 30_000)

  test('taken down, put back by an undo and that undone too, it is down there', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const page = both.key('Below')
    const isLive = async () => (await servedOf(second, 'document', page)).length > 0
    await both.carried(() => first.ok('PUT', `/document/${page}/unpublish`, { cultures: null }))
    expect(await isLive()).toBe(false)
    await both.carried(() => both.undone())
    expect(await isLive()).toBe(true)
    await both.carried(() => both.undone())
    expect(await isLive()).toBe(false)
  }, 30_000)

  test('down on the other site alone, it stays down whatever is published here', async () => {
    const both = await sites()
    const { first, second } = both
    const [page, other] = [both.key('Section'), both.key('About')]
    await second.ok('PUT', `/document/${page}/unpublish`, { cultures: null })
    await second.ok('PUT', `/document/${other}/unpublish`, { cultures: [DA] })
    await second.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
    for (const key of [page, other])
      await both.carried(async () => {
        await edited(first, 'document', key, { title: 'Again' }, { culture: EN })
        await edited(first, 'document', key, { title: 'Igen' }, { culture: DA })
        await first.ok('PUT', `/document/${key}/publish`, live(EN, DA))
      })
    expect(await servedOf(second, 'document', page)).toEqual([])
    expect(await servedOf(second, 'document', other)).toEqual([`title ${EN}: Again`])
  }, 30_000)

  test('a change taken after a later one took the page down says it was live, as it left it', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const page = both.key('Below')
    await first.ok('PUT', `/document/${page}`, {
      ...(await first.read<object>(`/document/${page}`)),
      ...title('Edited'),
    })
    await first.ok('PUT', `/document/${page}/publish`, live(null))
    await both.closed()
    await first.ok('PUT', `/document/${page}/unpublish`, { cultures: null })
    await both.closed()
    expect((await both.take(1)).conflicts).toEqual([])
    expect(await servedOf(second, 'document', page)).toEqual(['title all: Edited'])
    expect((await both.take(0)).conflicts).toEqual([])
    expect(await servedOf(second, 'document', page)).toEqual([])
  }, 30_000)

  test('a change of an older release, which has no draft beside what is live, is taken', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const page = both.key('Newer')
    await both.carried(() => first.ok('PUT', `/document/${page}/publish`, live(null)))
    const [taken] = await both.carried(
      () => both.undone(),
      (change) => {
        for (const each of change.pages) {
          delete each.draftAfter
          delete each.foundAs
        }
      },
    )
    expect(taken?.conflicts).toEqual([])
    expect(taken?.notes.join(' ')).toContain('has a newer draft where it came from')
    expect(await servedOf(second, 'document', page)).toEqual(['title all: Newer'])
  }, 30_000)
})
