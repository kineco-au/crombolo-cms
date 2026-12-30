/**
 * What is live on one copy of a site is live on the other once it takes the change, and what is
 * down is down (stories 1075, 1076 and 1083).
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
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
const BRING_BACK = `${BACKOFFICE}/crombolo/api/publishing/bring-back`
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

describe(`published on one site, live on the other (${dialectUnderTest}, story 1075)`, () => {
  /** Both sites with the page live alike, and what a visitor is served of it. */
  const same = async ({ first, second }: TwoCopies, page: string) => {
    const now = await servedOf(first, 'document', page)
    expect(await servedOf(second, 'document', page)).toEqual(now)
    return now
  }

  test('a draft both languages and what they share have, then published, goes live there', async () => {
    const both = await sites()
    const { first } = both
    const page = both.key('Section')
    await both.carried(() => edited(first, 'document', page, { title: 'Text' }, { culture: EN }))
    await both.carried(() => edited(first, 'document', page, { title: 'Tekst' }, { culture: DA }))
    await both.carried(() => edited(first, 'document', page, { note: 'Shared' }))
    expect(await same(both, page)).not.toContain('note all: Shared')

    const danish = await both.carried(() => first.ok('PUT', `/document/${page}/publish`, live(DA)))
    expect(conflictsOf(danish)).toEqual([])
    expect(danish[0]?.notes.join(' ')).toContain('has a newer draft where it came from')
    expect(await same(both, page)).toEqual([
      'note all: Shared',
      `title ${DA}: Tekst`,
      `title ${EN}: Section`,
    ])
    await both.carried(() => first.ok('PUT', `/document/${page}/publish`, live(EN)))
    expect(await same(both, page)).toContain(`title ${EN}: Text`)
  }, 30_000)

  test('published, then saved again, what was published goes live there', async () => {
    const both = await sites()
    const { first } = both
    const page = both.key('Section')
    const taken = await both.carried(async () => {
      await edited(first, 'document', page, { title: 'Published' }, { culture: EN })
      await first.ok('PUT', `/document/${page}/publish`, live(EN))
      await edited(first, 'document', page, { title: 'Still a draft' }, { culture: EN })
    })
    expect(conflictsOf(taken)).toEqual([])
    expect(await same(both, page)).toContain(`title ${EN}: Published`)
    await both.carried(() => first.ok('PUT', `/document/${page}/publish`, live(EN)))
    expect(await same(both, page)).toContain(`title ${EN}: Still a draft`)
  }, 30_000)

  for (const ahead of [false, true])
    test(`a page with a draft both sites have, changed in a workspace${ahead ? ' taken while open' : ''}, is no conflict`, async () => {
      const both = await sites('pages')
      const { first } = both
      const page = both.key('Newer')
      const work = (w: string) => first.change('document', page, 'By the workspace', w)
      const taken = ahead
        ? [await both.carriedOpen(work)]
        : await both.carried(() => both.published(work))
      expect(conflictsOf(taken)).toEqual([])
      expect(await same(both, page)).toEqual(['title all: By the workspace'])
    }, 30_000)

  test('a draft only the other site has is a conflict still', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const page = both.key('Newer')
    await second.change('document', page, 'Written there')
    await second.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
    const taken = await both.carried(() =>
      both.published((w) => first.change('document', page, 'By the workspace', w)),
    )
    expect(conflictsOf(taken).join(' ')).toContain('was changed here since')
  }, 30_000)

  test('with an edit left where it was written, it is put in the bin and changed there too', async () => {
    const both = await sites('pages')
    const { first, second } = both
    const page = both.key('Within')
    await both.carried(() => first.change('document', page, 'Not published'))
    expect((await stands(second, 'document', page))?.text('title')).toBe('Within')
    const binned = await both.carried(() =>
      first.ok('PUT', `/document/${page}/move-to-recycle-bin`),
    )
    expect(conflictsOf(binned)).toEqual([])
    expect((await stands(second, 'document', page))?.binned).toBe(true)
    const changed = await both.carried(() => first.change('document', page, 'In the bin'))
    expect(conflictsOf(changed)).toEqual([])
    expect((await stands(second, 'document', page))?.text('title')).toBe('In the bin')
  }, 30_000)

  for (const how of ['bin', 'delete', 'unpublish'] as const)
    test(`a page live with a newer draft, ${how === 'unpublish' ? 'taken down' : how === 'bin' ? 'binned' : 'deleted'} and brought back by an undo, is live there with its draft`, async () => {
      const both = await sites('pages')
      const { first, second } = both
      const page = both.key('Newer')
      const was = await stands(first, 'document', page)
      const wasLive = await servedOf(first, 'document', page)
      await both.carried(() =>
        how === 'bin'
          ? first.ok('PUT', `/document/${page}/move-to-recycle-bin`)
          : how === 'delete'
            ? first.ok('DELETE', `/document/${page}`)
            : first.ok('PUT', `/document/${page}/unpublish`, { cultures: null }),
      )
      expect(await servedOf(second, 'document', page)).toEqual([])
      expect(conflictsOf(await both.carried(() => both.undone()))).toEqual([])
      expect(await same(both, page)).toEqual(wasLive)
      expect(await stands(second, 'document', page)).toMatchObject({
        states: was?.states,
        values: was?.values,
      })
    }, 30_000)

  for (const ahead of [false, true])
    test(`moved and published by one workspace${ahead ? ' taken while open' : ''}, a page that was down is live there`, async () => {
      const both = await sites('pages')
      const { first } = both
      const page = both.key('Target')
      await both.carried(() => first.ok('PUT', `/document/${page}/unpublish`, { cultures: null }))
      const work = async (w: string) => {
        await first.ok('PUT', `/document/${page}/move`, { target: { id: both.key('Spare') } }, w)
        const back = await first.send('POST', BRING_BACK, { page }, w)
        expect(await back.json()).toMatchObject({ outcome: 'done' })
      }
      const taken = ahead
        ? [await both.carriedOpen(work)]
        : await both.carried(() => both.published(work))
      expect(conflictsOf(taken)).toEqual([])
      expect(await same(both, page)).toEqual(['title all: Target'])
    }, 30_000)

  for (const down of [false, true])
    test(`a page with an edit left where it was written${down ? ', then taken down,' : ''} is deleted there by a workspace taken while open`, async () => {
      const both = await sites('pages')
      const { first, second } = both
      const page = both.key('Spare')
      await both.carried(() => first.change('document', page, 'Not published'))
      if (down)
        await both.carried(() => first.ok('PUT', `/document/${page}/unpublish`, { cultures: null }))
      const taken = await both.carriedOpen((w) =>
        first.ok('PUT', `/document/${page}/move-to-recycle-bin`, undefined, w),
      )
      expect(taken.conflicts).toEqual([])
      expect((await stands(second, 'document', page))?.binned).toBe(true)
    }, 30_000)

  test('with an edit left where it was written, then taken down, it is binned and published there too', async () => {
    for (const next of ['bin', 'delete', 'publish'] as const) {
      const both = await sites('pages')
      const { first, second } = both
      const page = both.key('Spare')
      await both.carried(() => first.change('document', page, 'Not published'))
      await both.carried(() => first.ok('PUT', `/document/${page}/unpublish`, { cultures: null }))
      const taken = await both.carried(() =>
        next === 'bin'
          ? first.ok('PUT', `/document/${page}/move-to-recycle-bin`)
          : next === 'delete'
            ? first.ok('DELETE', `/document/${page}`)
            : first.ok('PUT', `/document/${page}/publish`, live(null)),
      )
      expect(`${next}: ${conflictsOf(taken)}`).toBe(`${next}: `)
      if (next !== 'publish') expect((await stands(second, 'document', page))?.binned).toBe(true)
      else expect(await same(both, page)).toEqual(['title all: Not published'])
    }
  }, 60_000)

  for (const next of ['a workspace', 'the bin', 'a deletion', 'an undo'] as const)
    test(`a draft both sites have, written over here and left there, is not in the way of ${next}`, async () => {
      const both = await sites('pages')
      const { first, second } = both
      const page = both.key('Newer')
      const steps = {
        'a workspace': [
          () => both.published((w) => first.change('document', page, 'By the workspace', w)),
        ],
        'the bin': [() => first.ok('PUT', `/document/${page}/move-to-recycle-bin`)],
        'a deletion': [() => first.ok('DELETE', `/document/${page}`)],
        'an undo': [
          () => first.ok('PUT', `/document/${page}/move-to-recycle-bin`),
          () => both.undone(),
        ],
      }[next]
      for (const text of ['Not published', 'Nor is this'])
        await both.carried(() => first.change('document', page, text))
      expect((await stands(second, 'document', page))?.text('title')).toBe('Newer draft')
      for (const step of steps) expect(conflictsOf(await both.carried(step))).toEqual([])
      const now = await same(both, page)
      if (next === 'a workspace') expect(now).toEqual(['title all: By the workspace'])
      expect((await stands(second, 'document', page))?.binned).toBe(
        next === 'the bin' || next === 'a deletion',
      )
    }, 30_000)

  test('edits since a time carry a draft written before it and published after', async () => {
    const both = await sites('pages')
    const { first } = both
    const page = both.key('Newer')
    await Bun.sleep(1100)
    const at = new Date()
    await Bun.sleep(1100)
    await first.ok('PUT', `/document/${page}/publish`, live(null))
    const taken = await both.takeFrom(`changes/since?at=${encodeURIComponent(at.toISOString())}`)
    expect(taken.conflicts).toEqual([])
    expect(await same(both, page)).toEqual(['title all: Newer draft'])
  }, 30_000)

  test('a change of an older release is taken as it was', async () => {
    const both = await sites('pages')
    const { first } = both
    const page = both.key('Newer')
    const taken = await both.carried(
      () => both.published((w) => first.change('document', page, 'By the workspace', w)),
      (change) => {
        for (const each of change.pages) {
          delete each.foundAs
          delete each.draftAfter
        }
      },
    )
    expect(conflictsOf(taken).join(' ')).toContain('was changed here since')
  }, 30_000)
})

describe(`an open workspace, taken whole (${dialectUnderTest}, story 1083)`, () => {
  /** The item on both sites once each has published the workspace. */
  const alike = async ({ first, second }: TwoCopies, kind: 'document' | 'element', key: string) => {
    const [here, there] = [await stands(first, kind, key), await stands(second, kind, key)]
    expect(there?.states).toEqual(here?.states)
    expect(await servedOf(second, kind, key)).toEqual(await servedOf(first, kind, key))
    return there?.states
  }

  for (const kind of ['document', 'element'] as const)
    test(`a ${kind === 'document' ? 'page' : 'Library item'} made in it is live there once published there`, async () => {
      const both = await sites(kind === 'document' ? 'pages' : 'library')
      let made = ''
      const taken = await both.carriedOpen(async (w) => {
        made = await both.first.make(kind, 'Made', null, w)
      })
      expect(taken.conflicts).toEqual([])
      expect(taken.notes.join(' ')).not.toContain('not live')
      expect(await alike(both, kind, made)).toEqual(['all Made: Published'])
    }, 30_000)

  test('a page in languages made in it is live there in each', async () => {
    const both = await sites()
    const { first } = both
    let made = ''
    const taken = await both.carriedOpen(async (w) => {
      made = first.keyOf(
        await first.ok(
          'POST',
          `/document/${both.key('Section')}/copy`,
          {
            target: null,
            relateToOriginal: false,
            includeDescendants: false,
          },
          w,
        ),
      )
      await edited(first, 'document', made, { title: 'Kopi' }, { culture: DA, workspace: w })
    })
    expect(taken.conflicts).toEqual([])
    await alike(both, 'document', made)
    expect(await servedOf(both.second, 'document', made)).toContain(`title ${DA}: Kopi`)
  }, 30_000)

  test('a change of an older release arrives not live, and says so', async () => {
    const both = await sites('pages')
    let made = ''
    const taken = await both.carriedOpen(
      async (w) => {
        made = await both.first.make('document', 'Made', null, w)
      },
      (change) => {
        for (const page of change.pages) {
          delete page.publishes
          if (page.after) page.after.published = false
        }
      },
    )
    expect(taken.notes.join(' ')).toContain('1 arrives not live: Made')
    expect(await servedOf(both.second, 'document', made)).toEqual([])
  }, 30_000)
})
