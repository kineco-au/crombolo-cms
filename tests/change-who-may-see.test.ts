/**
 * Story 1077: who may see a page goes with it to the other site: copied, put in the bin or made
 * again there, and it is never open where its rule can't be put.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import type { ChangeBundle } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { signInAsGroup, V1 } from './support/harness.ts'
import { servedBy } from './support/operation-rules.ts'
import { changesOf, closeChanges } from './support/operation-site.ts'
import { takenOut } from './support/out-of-the-bin.ts'
import {
  edited,
  live,
  publishedThere,
  ruleOf,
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

const closed = (login: string) => ({
  memberUserNames: [],
  memberGroupNames: ['Friends'],
  loginDocument: { id: login },
  errorDocument: { id: login },
})
const ruled = (group: string, login: string) => ({
  memberGroups: [group],
  memberUserNames: [],
  loginNode: login,
  errorNode: login,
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

  /** Deletes a page for good on the second site, as one of its own changes. */
  const goneThere = async ({ second }: TwoCopies, page: string) => {
    if (!(await stands(second, 'document', page))?.binned)
      await second.ok('PUT', `/document/${page}/move-to-recycle-bin`)
    await second.ok('DELETE', `/recycle-bin/document/${page}`)
    await second.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
  }

  for (const ahead of [false, true])
    test(`deleted for good there, a page edited${ahead ? ' in a workspace taken while open' : ''} is made again for members`, async () => {
      const both = await sites('pages')
      const { first, second } = both
      const page = both.key('Members')
      await goneThere(both, page)
      const taken = ahead
        ? [
            await both.carriedOpen((workspace) =>
              edited(first, 'document', page, { title: 'Edited' }, { workspace }),
            ),
          ]
        : await both.carried(async () => {
            await edited(first, 'document', page, { title: 'Edited' })
            await first.ok('PUT', `/document/${page}/publish`, live(null))
          })
      expect(taken.flatMap(({ conflicts }) => conflicts)).toEqual([])
      expect((await stands(second, 'document', page))?.text('title')).toBe('Edited')
      expect(await ruleOf(second, page)).toMatchObject({ groups: ['Friends'] })
      expect([...(await servedBy(second, [page])).keys()]).toEqual([])
    }, 30_000)

  test('deleted for good there, a page an open workspace of 0.117.0 took out of the bin is made again for members', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const page = both.key('Members')
    await both.carried(() => first.ok('PUT', `/document/${page}/move-to-recycle-bin`))
    await goneThere(both, page)
    const taken = await both.carriedOpen((w) =>
      takenOut(first.db, 'document', page, both.key('Above'), w),
    )
    expect(taken.conflicts).toEqual([])
    expect((await stands(second, 'document', page))?.binned).toBe(false)
    expect(await ruleOf(second, page)).toMatchObject({ groups: ['Friends'] })
  }, 30_000)

  test('a page for everyone is made again for everyone', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const page = both.key('Newer')
    await goneThere(both, page)
    const [taken] = await both.carried(() => first.change('document', page, 'Edited'))
    expect(taken?.conflicts).toEqual([])
    expect((await stands(second, 'document', page))?.binned).toBe(false)
    expect(await ruleOf(second, page)).toBeUndefined()
  }, 30_000)

  /** As an older release made it: nothing of who may see what it holds. */
  const unsaid = (change: ChangeBundle) => {
    delete change.rules
    for (const page of change.pages) {
      delete page.rule
      if (page.after) delete page.after.access
    }
  }

  test('a change of an older release makes no page it doesn’t say who may see, and names it', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const members = both.key('Members')
    let copy = ''
    const copied = await both.carried(async () => {
      copy = first.keyOf(await first.ok('POST', `/document/${members}/copy`, copyTo(null)))
    }, unsaid)
    expect(copied[0]?.conflicts.join(' ')).toContain('doesn’t say who may see it')
    expect(await stands(second, 'document', copy)).toBeUndefined()

    const page = both.key('Newer')
    const change = () => edited(first, 'document', page, { title: 'Edited' })
    expect((await both.carried(change, unsaid))[0]?.conflicts).toEqual([])
    await goneThere(both, page)
    const [again] = await both.carried(
      () => edited(first, 'document', page, { title: 'Again' }),
      unsaid,
    )
    expect(again?.conflicts.join(' ')).toContain('"Newer')
    expect(await stands(second, 'document', page)).toBeUndefined()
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

  /** Opens Members to everyone and puts it, or what it is in, in the bin, in one change. */
  const openedAndBinned = async (both: TwoCopies, name = 'Members') => {
    const { first } = both
    await both.closed()
    await both.published(async (w) => {
      await first.ok('DELETE', `/document/${both.key('Members')}/public-access`, undefined, w)
      await first.ok('PUT', `/document/${both.key(name)}/move-to-recycle-bin`, undefined, w)
    })
    await both.closed()
  }

  for (const name of ['Members', 'Item'])
    test(`opened and binned${name === 'Item' ? ' with what it is in' : ''}, a page that isn’t deleted there stays for members`, async () => {
      const both = await sites('pages')
      const { second } = both
      const page = both.key('Members')
      await openedAndBinned(both, name)
      await edited(second, 'document', both.key(name), { title: 'Edited there' })
      await second.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
      const taken = await both.take()
      expect(taken.conflicts.join(' ')).toContain('was changed here since, so it is not deleted')
      if (taken.workspace) await publishedThere(second, taken.workspace)
      expect((await stands(second, 'document', page))?.binned).toBe(false)
      expect(await ruleOf(second, page)).toMatchObject({ groups: ['Friends'] })
    }, 30_000)

  test('who may see a page the change doesn’t delete is not taken, and is said', async () => {
    const both = await sites('pages')
    const { second } = both
    const page = both.key('Members')
    await openedAndBinned(both)
    const taken = await both.take(0, (change) => {
      change.pages = []
    })
    expect(taken.conflicts.join(' ')).toContain('"Members"')
    if (taken.workspace) await publishedThere(second, taken.workspace)
    expect(await ruleOf(second, page)).toMatchObject({ groups: ['Friends'] })
  }, 30_000)

  /** Closes or opens a page in a workspace that bins it too, binned in Main before its publish. */
  const binnedFirst = async (both: TwoCopies, name: string, rule: unknown, also?: string) => {
    const { first } = both
    const page = both.key(name)
    const [at, bin] = [`/document/${page}/public-access`, `/document/${page}/move-to-recycle-bin`]
    const w = await first.opened(first.fresh('Work'))
    await (rule ? first.ok('POST', at, rule, w) : first.ok('DELETE', at, undefined, w))
    await first.ok('PUT', bin, undefined, w)
    if (also) await first.ok('PUT', `/document/${both.key(also)}/move-to-recycle-bin`, undefined, w)
    await both.carried(() => first.ok('PUT', bin))
    return (await both.carried(() => publishedThere(first, w))).flatMap((t) => t.conflicts)
  }
  const restored = async ({ second }: TwoCopies, page: string) =>
    second.ok('PUT', `/recycle-bin/document/${page}/restore`, { target: null })

  for (const also of [undefined, 'Spare'])
    test(`made for members by a change that finds it in the bin${also ? ' and bins another' : ''}, it comes out of the bin there for members`, async () => {
      const both = await sites('pages')
      const page = both.key('Newer')
      expect(await binnedFirst(both, 'Newer', closed(both.key('Sign in')), also)).toEqual([])
      expect((await stands(both.second, 'document', page))?.binned).toBe(true)
      expect(await ruleOf(both.second, page)).toMatchObject({ groups: ['Friends'] })
      await restored(both, page)
      expect(await ruleOf(both.second, page)).toMatchObject({ groups: ['Friends'] })
      expect([...(await servedBy(both.second, [page])).keys()]).toEqual([])
    }, 30_000)

  test('made for members by a change taken with the one that binned it, it is for members in the bin there', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const page = both.key('Newer')
    const held = new Set(await changesOf(first))
    const [at, bin] = [`/document/${page}/public-access`, `/document/${page}/move-to-recycle-bin`]
    const w = await first.opened(first.fresh('Work'))
    await first.ok('POST', at, closed(both.key('Sign in')), w)
    await first.ok('PUT', bin, undefined, w)
    await first.ok('PUT', bin)
    await both.closed()
    expect((await publishedThere(first, w)).ok).toBe(true)
    await both.closed()
    const ids = (await changesOf(first)).filter((id) => !held.has(id)).reverse()
    expect(ids).toHaveLength(2)
    const { workspace, conflicts } = await both.stagedTogether(ids)
    expect(conflicts).toEqual([])
    expect((await publishedThere(second, workspace)).ok).toBe(true)
    expect((await stands(second, 'document', page))?.binned).toBe(true)
    expect(await ruleOf(second, page)).toMatchObject({ groups: ['Friends'] })
  }, 30_000)

  test('opened by a change that finds it in the bin, it is for everyone there, as where it came from', async () => {
    const both = await sites('pages')
    expect(await binnedFirst(both, 'Members', null)).toEqual([])
    expect(await ruleOf(both.first, both.key('Members'))).toBeUndefined()
    expect(await ruleOf(both.second, both.key('Members'))).toBeUndefined()
  }, 30_000)

  for (const [name, closes] of [
    ['Newer', true],
    ['Members', true],
    ['Members', false],
  ] as const)
    test(`${name} in the bin there with a rule of that site’s own keeps it, and is a conflict, where the change ${closes ? 'closes' : 'opens'} it`, async () => {
      const both = await sites('pages')
      const { first, second } = both
      const page = both.key(name)
      const at = `/document/${page}/public-access`
      await second.ok('POST', '/member-group', { name: 'Staff' })
      await second.ok(name === 'Members' ? 'PUT' : 'POST', at, {
        ...closed(both.key('Target')),
        memberGroupNames: ['Staff'],
      })
      await closeChanges(second)
      await both.carried(() => first.ok('PUT', `/document/${page}/move-to-recycle-bin`))
      if (!(await stands(second, 'document', page))?.binned)
        await second.ok('PUT', `/document/${page}/move-to-recycle-bin`)
      const held = await ruleOf(second, page)
      expect(held).toMatchObject({ groups: ['Staff'] })
      const rule = {
        page,
        before: name === 'Members' ? ruled('Friends', both.key('Sign in')) : null,
        after: closes ? ruled('Others', both.key('Sign in')) : null,
      }
      await both.closed()
      await edited(first, 'document', both.key('Spare'), { title: 'Edited' })
      await both.closed()
      const taken = await both.take(0, (change) => {
        change.rules = [rule]
      })
      expect(taken.conflicts.join(' ')).toContain('was changed here since, so it stays as it is')
      if (taken.workspace) await publishedThere(second, taken.workspace)
      expect(await ruleOf(second, page)).toEqual(held)
    }, 30_000)

  test('whoever takes a change is told whose page it opens as it is binned', async () => {
    const both = await sites('pages')
    await openedAndBinned(both, 'Item')
    const answer = (await (await both.checked()).json()) as {
      rules?: unknown
      notes?: Array<{ says: string }>
    }
    expect(answer.rules).toEqual([{ key: both.key('Members'), name: 'Members', open: true }])
    expect(answer.notes?.map(({ says }) => says).join(' ')).toContain(
      '"Members" is for everyone once it is out of the recycle bin',
    )
  }, 30_000)

  test('a page somebody may not open isn’t named to them', async () => {
    const both = await sites('pages')
    const { second } = both
    await openedAndBinned(both, 'Item')
    const made = await second.h.post(`${V1}/user-group`, {
      name: 'Bringers',
      alias: 'bringers',
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: { id: both.key('Target') },
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: true,
      elementStartNode: null,
      fallbackPermissions: ['Crombolo.Remote.ApplyChanges'],
      permissions: [],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const person = await signInAsGroup(second.h, 'bringers')
    for (const act of [
      async () => {},
      () => second.ok('DELETE', `/document/${both.key('Members')}/public-access`),
      () =>
        second.ok('POST', `/document/${both.key('Members')}/public-access`, {
          memberUserNames: [],
          memberGroupNames: ['Friends'],
          loginDocument: { id: both.key('Target') },
          errorDocument: { id: both.key('Target') },
        }),
    ]) {
      await act()
      const answer = await both.checked(0, undefined, person)
      expect(await answer.text()).not.toContain('"Members')
    }
  }, 30_000)

  test('copied and then opened since a time, a page is for everyone there', async () => {
    const both = await sites('pages')
    const { first, second } = both
    await both.closed()
    const at = new Date().toISOString()
    await Bun.sleep(20)
    const copy = first.keyOf(
      await first.ok('POST', `/document/${both.key('Members')}/copy`, copyTo(null)),
    )
    await both.closed()
    await first.ok('DELETE', `/document/${copy}/public-access`)
    const taken = await both.takeFrom(`changes/since?at=${encodeURIComponent(at)}`)
    expect(taken.conflicts).toEqual([])
    expect(await stands(second, 'document', copy)).toBeDefined()
    expect(await ruleOf(second, copy)).toBeUndefined()
  }, 30_000)
})

/** What the change that made a page says of it, taken again. */
async function changesMaking(both: TwoCopies, key: string) {
  const changes = await both.again()
  return changes.flatMap(({ pages }) =>
    pages.filter((page) => page.key === key && page.action === 'create'),
  )
}
