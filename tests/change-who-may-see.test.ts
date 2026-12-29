/**
 * Story 1077: who may see a page goes with it to the other site: copied, put in the bin or made
 * again there, and it is never open where its rule can't be put.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { servedBy } from './support/operation-rules.ts'
import { ruleOf, stands, type TwoCopies, twoCopies } from './support/two-copies.ts'

const open: TwoCopies[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
}, 30_000)
const sites = async (...args: Parameters<typeof twoCopies>) => {
  const both = await twoCopies(...args)
  open.push(both)
  return both
}

const closed = (login: string) => ({
  memberUserNames: [],
  memberGroupNames: ['Friends'],
  loginDocument: { id: login },
  errorDocument: { id: login },
})
const copyTo = (target: string | null) => ({
  target: target ? { id: target } : null,
  relateToOriginal: false,
  includeDescendants: true,
})

describe(`who may see a page, on the other site (${dialectUnderTest})`, () => {
  test('a copy of a page for members, published, is for them there and is served to nobody else', async () => {
    const both = await sites('pages')
    const { first, second } = both
    let copy = ''
    const taken = await both.carried(async () => {
      const members = both.key('Members')
      copy = first.keyOf(await first.ok('POST', `/document/${members}/copy`, copyTo(null)))
      await first.ok('PUT', `/document/${copy}/publish`, { publishSchedules: [{ culture: null }] })
    })
    expect(taken.flatMap(({ conflicts }) => conflicts)).toEqual([])
    expect(await stands(second, 'document', copy)).toBeDefined()
    expect(await ruleOf(second, copy)).toEqual({
      groups: ['Friends'],
      login: both.key('Sign in'),
      error: both.key('Sign in'),
    })
    expect([...(await servedBy(second, [copy])).keys()]).toEqual([])
  }, 30_000)

  test('a copy opened to everyone later was for members in the change that made it', async () => {
    const both = await sites('pages')
    const { first } = both
    const copy = first.keyOf(
      await first.ok('POST', `/document/${both.key('Members')}/copy`, copyTo(null)),
    )
    await first.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
    const held = async () => {
      const taken = await both.carried(async () => {
        await first.ok('DELETE', `/document/${copy}/public-access`)
      })
      return taken.map(({ change }) => change.pages.map(({ before }) => before?.access))
    }
    expect(await held()).toMatchObject([[{ memberGroups: ['Friends'] }]])
    const [made] = (await changesMaking(both, copy)).map(({ after }) => after?.access)
    expect(made).toMatchObject({ memberGroups: ['Friends'] })
  }, 30_000)

  for (const how of ['bin', 'delete'] as const)
    for (const ahead of how === 'bin' ? [false, true] : [true])
      test(`made for members, then ${how === 'bin' ? 'binned' : 'deleted'}${ahead ? ', taken while open' : ''}: it comes out of the bin there for members`, async () => {
        const both = await sites()
        const { first, second } = both
        const page = both.key('Section')
        const work = async (w: string) => {
          await first.ok('POST', `/document/${page}/public-access`, closed(both.key('Sign in')), w)
          if (how === 'bin')
            await first.ok('PUT', `/document/${page}/move-to-recycle-bin`, undefined, w)
          else await first.ok('DELETE', `/document/${page}`, undefined, w)
        }
        const taken = ahead
          ? [await both.carriedOpen(work)]
          : await both.carried(() => both.published(work))
        expect(taken.flatMap(({ conflicts }) => conflicts)).toEqual([])
        expect((await stands(second, 'document', page))?.binned).toBe(true)
        await second.ok('PUT', `/recycle-bin/document/${page}/restore`, { target: null })
        expect(await ruleOf(second, page)).toMatchObject({ groups: ['Friends'] })
      }, 30_000)

  test('restored here and deleted for good there, it is made again for members', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const page = both.key('Members')
    await both.carried(() => first.ok('PUT', `/document/${page}/move-to-recycle-bin`))
    await second.ok('DELETE', `/recycle-bin/document/${page}`)
    await second.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
    const [taken] = await both.carried(() =>
      first.ok('PUT', `/recycle-bin/document/${page}/restore`, { target: null }),
    )
    expect(taken?.conflicts).toEqual([])
    expect(await stands(second, 'document', page)).toBeDefined()
    expect(await ruleOf(second, page)).toMatchObject({ groups: ['Friends'] })
  }, 30_000)

  test('where the page they sign in on is not there, it is refused by name and stays as it was', async () => {
    const both = await sites()
    const { first, second } = both
    const page = both.key('Section')
    const login = both.key('Sign in')
    await second.ok('PUT', `/document/${login}/move-to-recycle-bin`)
    await second.ok('DELETE', `/recycle-bin/document/${login}`)
    await second.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
    const [taken] = await both.carried(() =>
      both.published(async (w) => {
        await first.ok('POST', `/document/${page}/public-access`, closed(login), w)
        await first.ok('PUT', `/document/${page}/move-to-recycle-bin`, undefined, w)
      }),
    )
    expect(taken?.status).toBe(409)
    expect(taken?.conflicts.join(' ')).toContain('"Section" needs its sign-in page')
    expect((await stands(second, 'document', page))?.binned).toBe(false)
  }, 30_000)

  test('a change of an older release, which says nothing of it, is taken as it was', async () => {
    const both = await sites('pages')
    const { first, second } = both
    let copy = ''
    const [taken] = await both.carried(
      async () => {
        const members = both.key('Members')
        copy = first.keyOf(await first.ok('POST', `/document/${members}/copy`, copyTo(null)))
      },
      (change) => {
        delete change.rules
        for (const page of change.pages) {
          if (page.after) delete page.after.access
        }
      },
    )
    expect(taken?.conflicts).toEqual([])
    expect(await stands(second, 'document', copy)).toBeDefined()
    expect(await ruleOf(second, copy)).toBeUndefined()
  }, 30_000)

  test('made for members in what an open workspace deletes, a page is for them in the bin there', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const [page, above] = [both.key('Within'), both.key('Target')]
    const taken = await both.carriedOpen(async (w) => {
      await first.ok('POST', `/document/${page}/public-access`, closed(both.key('Sign in')), w)
      await first.ok('DELETE', `/document/${above}`, undefined, w)
    })
    expect(taken.conflicts).toEqual([])
    expect((await stands(second, 'document', page))?.binned).toBe(true)
    expect(await ruleOf(second, page)).toMatchObject({ groups: ['Friends'] })
  }, 30_000)
})

/** What the change that made a page says of it, taken again. */
async function changesMaking(both: TwoCopies, key: string) {
  const changes = await both.again()
  return changes.flatMap(({ pages }) =>
    pages.filter((page) => page.key === key && page.action === 'create'),
  )
}
