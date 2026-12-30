/**
 * Story 934: undoing a move to the recycle bin puts live again all that it took down, as each item
 * was; and what is deleted for good inside a branch in the bin is kept by the change that moved it.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { DocumentPermissions } from '@crombolo/core'
import {
  ChangeRepository,
  DocumentRepository,
  MediaAccessRepository,
  PublicAccessRepository,
  UserGroupRepository,
} from '@crombolo/data'
import { revertRun } from '@crombolo/transfer'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { pictureOf } from './support/workspace-content-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const MEDIA_ACCESS = `${BACKOFFICE}/crombolo/api/media-access`
const LOST = (name: string) => `Back as a draft, as who could see it can’t be put back: "${name}".`
const DRAFTS = (name: string) =>
  `Anything live below "${name}" comes back as a draft: this was deleted before changes kept that.`
const CLOSED = (name: string) =>
  `Back, but closed to visitors, as this was deleted before changes kept who may see a file: "${name}".`

type Undone = {
  undoWorkspace?: { key: string }
  notBack: Array<{ name: string; what: string }>
  left: string[]
}
type Stands = { key: string; parent: string | null; name: string; served: string | null }
type Kind = 'document' | 'media'

let s: OperationsSite

const WHERE = ['in Main', 'in a workspace'] as const
type Where = (typeof WHERE)[number]
const live = (key: string) =>
  s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
const lastChange = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
const preview = (id: string, where: Where = 'in Main') =>
  s.read<Undone & { items: Array<{ key: string; below?: number }>; inTheWay: unknown[] }>(
    `${CHANGES}/${id}/revert${where === 'in Main' ? '' : '?inWorkspace=true'}`,
  )
async function undo(id: string, where: Where = 'in Main'): Promise<Undone> {
  const inWorkspace = where === 'in a workspace'
  const done = (await (
    await s.ok('POST', `${CHANGES}/${id}/revert`, inWorkspace ? { inWorkspace } : {})
  ).json()) as Undone
  if (inWorkspace) await s.publishing(done.undoWorkspace?.key as string, ['publishes-shared-draft'])
  return done
}

/** What is there from an item down, in order: where each stands, its draft's name and what is live. */
async function standing(top: string, kind: Kind = 'document'): Promise<Stands[]> {
  const repo = new DocumentRepository(s.db, { kind, nodeState: s.h.server.schema.nodeState })
  const served = new Map((await repo.loadPublished()).map((p) => [p.key, p.name]))
  const out: Stands[] = []
  const walk = async (key: string, parent: string | null) => {
    if ((await s.status(`/${kind}/${key}`)) !== 200) return
    const { variants } = await s.read<{ variants: Array<{ name: string }> }>(`/${kind}/${key}`)
    out.push({ key, parent, name: variants[0]?.name as string, served: served.get(key) ?? null })
    const { items } = await s.read<{ items: Array<{ id: string }> }>(
      `/tree/${kind}/children?parentId=${key}&skip=0&take=100`,
    )
    for (const { id } of items) await walk(id, key)
  }
  await walk(top, null)
  return out
}
/** As a workspace's publish leaves it: it holds no draft on top of what is live. */
const as = (where: Where, list: Stands[]) =>
  where === 'in Main' ? list : list.map((p) => (p.served ? { ...p, name: p.served } : p))

/** A page with others two levels below it: live, a draft, live with a newer draft, taken down. */
async function pages() {
  const top = await s.make('document', s.fresh('Top'))
  await live(top)
  const first = await s.make('document', s.fresh('Live'), top)
  await live(first)
  const draft = await s.make('document', s.fresh('Draft'), top)
  const newer = await s.make('document', s.fresh('Newer'), top)
  await live(newer)
  await s.change('document', newer, s.fresh('Newer draft'))
  const under = await s.make('document', s.fresh('Under'), first)
  await live(under)
  const down = await s.make('document', s.fresh('Down'), first)
  await live(down)
  await s.ok('PUT', `/document/${down}/unpublish`, { cultures: null })
  return { top, first, draft, newer, under, down }
}

/** Each moves the item to the bin, and answers the change that is undone. */
const WAYS: Record<string, (key: string, kind?: Kind) => Promise<string>> = {
  'by hand in Main': async (key) => {
    await s.ok('PUT', `/document/${key}/move-to-recycle-bin`)
    return lastChange()
  },
  'by a publish': async (key, kind = 'document') => {
    const here = await s.opened()
    await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, here)
    await s.publishing(here)
    return lastChange()
  },
}
const binned = (key: string) => (WAYS['by hand in Main'] as (typeof WAYS)[string])(key)
const published = (key: string, kind: Kind) =>
  (WAYS['by a publish'] as (typeof WAYS)[string])(key, kind)

/** The change as a release before this one recorded it: the item at the top, and no rules. */
async function asBefore(change: string, top: string) {
  const changes = new ChangeRepository(s.db)
  const item = (await changes.itemsOf(change, { pages: true })).find(
    (i) => i.path === `pages/${top}`,
  )
  const { limits: _, ...was } = JSON.parse(item?.before ?? '{}')
  await s.db.q
    .deleteFrom('change_item')
    .where('run_id', '=', change)
    .where('path', 'like', 'pages/%')
    .execute()
  await changes.item(change, {
    path: `pages/${top}`,
    kind: 'page',
    class: 'none',
    before: JSON.stringify(was),
    after: null,
  })
}

const group = async () => {
  const name = s.fresh('Group')
  await s.ok('POST', '/member-group', { name })
  return name
}
const closeTo = (key: string, groups: string[], login: string, method = 'POST') =>
  s.ok(method, `/document/${key}/public-access`, {
    memberUserNames: [],
    memberGroupNames: groups,
    loginDocument: { id: login },
    errorDocument: { id: login },
  })
const isLive = async (key: string) => (await standing(key))[0]?.served !== null
const called = async (key: string) => (await standing(key))[0]?.name as string
async function livePage(name: string, parent: string | null = null) {
  const key = await s.make('document', s.fresh(name), parent)
  await live(key)
  return key
}

describe(`undoing a move to the recycle bin (${dialectUnderTest}, story 934)`, () => {
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  for (const [how, go] of Object.entries(WAYS))
    for (const where of WHERE) {
      test(`${how}, undone ${where}: every page is served as it was, a newer draft beside`, async () => {
        aboutMain('1123')
        const { top, newer } = await pages()
        const before = await standing(top)
        const change = await go(top)
        const said = await preview(change, where)
        expect(said).toMatchObject({ left: [], inTheWay: [], items: [{ key: top, below: 5 }] })
        const done = await undo(change, where)
        expect(done.left).toEqual([])
        expect(await standing(top)).toEqual(as(where, before))
        const drafted = before.find((p) => p.key === newer)?.name as string
        expect(done.notBack).toEqual(where === 'in Main' ? [] : [{ name: drafted, what: 'draft' }])
      })

      test(`${how}, the bin emptied, undone ${where}: the same`, async () => {
        const { top } = await pages()
        await s.change('document', top, s.fresh('Top draft'))
        const before = await standing(top)
        const change = await go(top)
        await s.ok('DELETE', '/recycle-bin/document')
        expect(await standing(top)).toEqual([])
        expect((await undo(change, where)).left).toEqual([])
        expect(await standing(top)).toEqual(as(where, before))
      })

      test(`${how}, some below deleted for good in the bin, undone ${where}: all come back`, async () => {
        const { top, first, draft } = await pages()
        const before = await standing(top)
        const change = await go(top)
        await s.ok('DELETE', `/recycle-bin/document/${first}`)
        await s.ok('DELETE', `/recycle-bin/document/${draft}`)
        expect(await preview(change, where)).toMatchObject({ left: [], items: [{ below: 5 }] })
        expect((await undo(change, where)).left).toEqual([])
        const after = await standing(top)
        const byKey = (list: Stands[]) => list.toSorted((a, b) => (a.key < b.key ? -1 : 1))
        expect(byKey(after)).toEqual(byKey(as(where, before)))
      })
    }

  test('some below deleted for good in the bin, and then the rest: all come back', async () => {
    const { top, first } = await pages()
    const before = await standing(top)
    const change = await binned(top)
    await s.ok('DELETE', `/recycle-bin/document/${first}`)
    await s.ok('DELETE', `/recycle-bin/document/${top}`)
    await undo(change)
    expect(await standing(top)).toEqual(before)
  })

  for (const where of WHERE)
    test(`undone, that undone, and undone again: served as it was, ${where}`, async () => {
      const { top } = await pages()
      const before = await standing(top)
      await undo(await binned(top), where)
      await undo(await lastChange(), where)
      expect(await s.read(`/document/${top}`)).toMatchObject({ isTrashed: true })
      await undo(await lastChange(), where)
      expect(await standing(top)).toEqual(as(where, before))
    })

  test('undone as a run, as the command line’s site revert does, it is the same', async () => {
    const { top } = await pages()
    const before = await standing(top)
    const change = await binned(top)
    expect((await revertRun(s.db, change, { nodeId: 'test' })).runId).toBeDefined()
    expect(await standing(top)).toEqual(before)
  })

  test('a draft saved below in the same change comes back with it', async () => {
    const { top, under } = await pages()
    await s.change('document', under, s.fresh('Just saved'))
    const before = await standing(top)
    await undo(await binned(top))
    expect(await standing(top)).toEqual(before)
  })

  test('one put in the bin there itself, and then the one above it: both come back', async () => {
    const { top, first } = await pages()
    const before = await standing(top)
    const here = await s.opened()
    for (const key of [first, top])
      await s.ok('PUT', `/document/${key}/move-to-recycle-bin`, undefined, here)
    await s.publishing(here)
    await undo(await lastChange())
    expect(new Set(await standing(top))).toEqual(new Set(before))
  })

  for (const where of WHERE)
    test(`Library items moved to the bin by a publish are live again, a newer draft beside, ${where}`, async () => {
      const library = () =>
        new DocumentRepository(s.db, { kind: 'element', nodeState: s.h.server.schema.nodeState })
      const [one, two] = [
        await s.make('element', s.fresh('One')),
        await s.make('element', s.fresh('Two')),
      ]
      for (const key of [one, two]) await library().publish(key, null)
      await s.change('element', two, s.fresh('Newer'))
      const stands = async () => {
        const served = new Map((await library().loadPublished()).map((p) => [p.key, p.name]))
        return [one, two].map((key) => served.get(key) ?? null)
      }
      const before = await stands()
      const here = await s.opened()
      for (const key of [one, two])
        await s.ok('PUT', `/element/${key}/move-to-recycle-bin`, undefined, here)
      await s.publishing(here)
      expect(await stands()).toEqual([null, null])
      expect((await undo(await lastChange(), where)).left).toEqual([])
      expect(await stands()).toEqual(before)
    })

  test('restored from the bin by hand, all of it is a draft', async () => {
    const { top } = await pages()
    const before = await standing(top)
    await binned(top)
    await s.ok('PUT', `/recycle-bin/document/${top}/restore`, { target: null })
    expect(await standing(top)).toEqual(before.map((page) => ({ ...page, served: null })))
  })

  test('one taken out of the bin by itself is left where it was put', async () => {
    const { top, first } = await pages()
    const change = await binned(top)
    await s.ok('PUT', `/recycle-bin/document/${first}/restore`, { target: null })
    await undo(change)
    expect((await standing(top)).map(({ key }) => key)).not.toContain(first)
    expect((await standing(first)).every(({ served }) => served === null)).toBe(true)
  })

  for (const where of WHERE)
    test(`moved out of a draft by the publish that moved it, it is back in that, ${where}`, async () => {
      const { top, draft } = await pages()
      const deep = await s.make('document', s.fresh('Deep'), draft)
      const before = await standing(top)
      const here = await s.opened()
      await s.ok('PUT', `/document/${deep}/move`, { target: null }, here)
      await s.ok('PUT', `/document/${top}/move-to-recycle-bin`, undefined, here)
      await s.publishing(here)
      expect((await standing(top)).map(({ key }) => key)).not.toContain(deep)
      await undo(await lastChange(), where)
      expect(await standing(top)).toEqual(as(where, before))
    })

  for (const [where, emptied] of [
    ...WHERE.map((w) => [w, false] as const),
    ['in Main', true],
  ] as Array<[Where, boolean]>)
    test(`edited, moved in and moved out by the publish that moved it, each is as before, ${where}${emptied ? ', the bin emptied' : ''}`, async () => {
      const { top, first, under } = await pages()
      const other = await livePage('Other')
      const from = await livePage('From elsewhere', other)
      const before = [await standing(top), await standing(other)]
      const here = await s.opened()
      await s.change('document', first, s.fresh('Edited there'), here)
      await s.ok('PUT', `/document/${under}/move`, { target: null }, here)
      await s.ok('PUT', `/document/${from}/move`, { target: { id: top } }, here)
      await s.ok('PUT', `/document/${top}/move-to-recycle-bin`, undefined, here)
      await s.publishing(here)
      const change = await lastChange()
      if (emptied) await s.ok('DELETE', '/recycle-bin/document')
      await undo(change, where)
      expect([await standing(top), await standing(other)]).toEqual(
        before.map((list) => as(where, list)),
      )
    })

  test('someone who may not publish one of them is refused', async () => {
    const { top, under } = await pages()
    const change = await binned(top)
    const groups = new UserGroupRepository(s.db)
    const editor = (await groups.byAlias('editor')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    await groups.save({
      ...editor,
      key: crypto.randomUUID(),
      alias: 'someone',
      name: 'someone',
      granular: editor.permissions
        .filter((p) => p !== DocumentPermissions.Publish)
        .map((permission) => ({ key: under, permission, context: 'Document' })),
    } as never)
    const who = await signInAsGroup(s.h, 'someone')
    expect((await who.post(`${CHANGES}/${change}/revert`, {})).status).toBe(403)
    expect(await s.read(`/document/${top}`)).toMatchObject({ isTrashed: true })
    const may = await signInAsGroup(s.h, 'editor')
    expect((await may.post(`${CHANGES}/${change}/revert`, {})).status).toBe(200)
  })

  test('someone who may not open where one of them goes back to is refused', async () => {
    const mine = await livePage('Mine')
    const top = await livePage('Top', mine)
    const from = await livePage('From elsewhere', await livePage('Not mine'))
    const here = await s.opened()
    await s.ok('PUT', `/document/${from}/move`, { target: { id: top } }, here)
    await s.ok('PUT', `/document/${top}/move-to-recycle-bin`, undefined, here)
    await s.publishing(here)
    const change = await lastChange()
    const alone = await binned(await livePage('Alone', mine))
    const groups = new UserGroupRepository(s.db)
    const editor = (await groups.byAlias('editor')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    await groups.save({
      ...editor,
      key: crypto.randomUUID(),
      alias: 'startsthere',
      name: 'startsthere',
      startNodes: { ...editor.startNodes, document: { root: false, key: mine } },
    } as never)
    const who = await signInAsGroup(s.h, 'startsthere')
    expect((await who.post(`${CHANGES}/${change}/revert`, {})).status).toBe(403)
    const may = await who.post(`${CHANGES}/${alone}/revert`, {})
    expect(may.status, await may.clone().text()).toBe(200)
  })

  for (const where of WHERE) {
    test(`one below whose rule stood above it, and is gone since, is a draft, ${where}`, async () => {
      const some = await group()
      const login = await livePage('Sign in')
      const above = await livePage('Above')
      const top = await livePage('Top', above)
      const own = await livePage('Own', top)
      const below = await livePage('Below', own)
      await closeTo(above, [some], login)
      await closeTo(own, [some], login)
      const change = await binned(top)
      await s.ok('DELETE', `/document/${above}/public-access`)
      const name = await called(top)
      expect((await undo(change, where)).left).toEqual([LOST(name)])
      expect(await isLive(top)).toBe(false)
      expect((await new PublicAccessRepository(s.db).entryFor(below))?.memberGroupNames).toEqual([
        some,
      ])
    })

    test(`a media folder below keeps its rule, though it was taken off in the bin, ${where}`, async () => {
      const some = await group()
      const top = await s.make('media', s.fresh('Folder'))
      const inner = await s.make('media', s.fresh('Inner'), top)
      const picture = await pictureOf(s, 'untouched', '')
      await s.ok('PUT', `/media/${picture.key}/move`, { target: { id: inner } })
      await s.ok('PUT', `${MEDIA_ACCESS}/${inner}`, {
        rule: { publicRead: false, groups: [{ name: some, read: true, write: false }] },
      })
      const before = await standing(top, 'media')
      const change = await published(top, 'media')
      const access = new MediaAccessRepository(s.db)
      await access.remove(inner)
      expect(await preview(change, where)).toMatchObject({ items: [{ below: 2 }], left: [] })
      await undo(change, where)
      expect(await standing(top, 'media')).toEqual(before)
      expect((await access.byNodeKey(inner))?.groups).toEqual([
        { name: some, read: true, write: false },
      ])
    })

    test(`a change of an earlier release brings those below back as drafts, and says so, ${where}`, async () => {
      const { top } = await pages()
      const before = await standing(top)
      const change = await binned(top)
      await asBefore(change, top)
      const says = [DRAFTS(before[0]?.name as string)]
      expect((await preview(change, where)).left).toEqual(says)
      expect((await undo(change, where)).left).toEqual(says)
      expect(await standing(top)).toEqual(
        before.map((page) => ({ ...page, served: page.key === top ? page.served : null })),
      )
    })
  }

  describe('a move of an earlier release, undone from the bin', () => {
    const OLD: Record<
      string,
      { held: boolean; since(at: { top: string; above: string; login: string }): Promise<unknown> }
    > = {
      'nothing changed since': { held: false, since: async () => {} },
      'a rule elsewhere changed since': {
        held: false,
        since: async ({ login }) => closeTo(await livePage('Elsewhere'), [await group()], login),
      },
      'the rule above changed since': {
        held: true,
        since: async ({ above, login }) =>
          closeTo(above, [await group(), await group()], login, 'PUT'),
      },
      'the rule above taken off since': {
        held: true,
        since: ({ above }) => s.ok('DELETE', `/document/${above}/public-access`),
      },
      'the rule above taken off by a publish since': {
        held: true,
        since: async ({ above }) => {
          const here = await s.opened()
          await s.ok('DELETE', `/document/${above}/public-access`, undefined, here)
          await s.publishing(here)
        },
      },
      'the page above moved out from under the rule since': {
        held: true,
        since: async ({ above }) => {
          const mid = (
            await s.read<{ items: Array<{ id: string }> }>(
              `/tree/document/children?parentId=${above}&skip=0&take=10`,
            )
          ).items[0]?.id
          await s.ok('PUT', `/document/${mid}/move`, { target: null })
        },
      },
      'the log no longer going back so far': {
        held: true,
        since: () => s.db.q.deleteFrom('audit_entry').execute(),
      },
    }
    for (const [what, { held, since }] of Object.entries(OLD))
      for (const where of WHERE)
        test(`${what}: ${held ? 'a draft, and said' : 'live'}, ${where}`, async () => {
          const login = await livePage('Sign in')
          const above = await livePage('Above')
          await closeTo(above, [await group()], login)
          const mid = await livePage('Mid', above)
          const top = await livePage('Top', mid)
          const name = await called(top)
          const change = await binned(top)
          await asBefore(change, top)
          await since({ top, above, login })
          expect((await undo(change, where)).left).toEqual(held ? [LOST(name)] : [])
          expect(await isLive(top)).toBe(!held)
        })

    test('a file whose folder’s rule was taken off since is closed to visitors, and said', async () => {
      const folder = await s.make('media', s.fresh('Folder'))
      const pictures = [await pictureOf(s, 'untouched', ''), await pictureOf(s, 'untouched', '')]
      const [first, second] = pictures as [(typeof pictures)[0], (typeof pictures)[0]]
      await s.ok('PUT', `/media/${first.key}/move`, { target: { id: folder } })
      const guarded = {
        publicRead: false,
        groups: [{ name: await group(), read: true, write: false }],
      }
      await s.ok('PUT', `${MEDIA_ACCESS}/${folder}`, { rule: guarded })
      const name = (await standing(first.key, 'media'))[0]?.name as string
      for (const { key } of pictures) {
        const change = await published(key, 'media')
        await asBefore(change, key)
        if (key === first.key) await s.ok('PUT', `${MEDIA_ACCESS}/${folder}`, { rule: null })
        expect((await undo(change)).left).toEqual(key === first.key ? [CLOSED(name)] : [])
      }
      const access = new MediaAccessRepository(s.db)
      expect((await access.itemAccess(first.key))?.readPolicy).toBe('none')
      expect((await access.itemAccess(second.key))?.readPolicy).toBe('inherit')
    })
  })
})

describe(`undoing a move to the recycle bin, by language (${dialectUnderTest}, story 934)`, () => {
  let l: Awaited<ReturnType<typeof languageSite>>
  beforeAll(async () => {
    l = await languageSite({ varies: true, workspaces: true })
  })
  afterAll(() => l.close())

  for (const emptied of [false, true])
    test(`each language is live or a draft as it was, with a newer draft beside${emptied ? ', the bin emptied' : ''}`, async () => {
      const both = (what: string) => ({ [EN]: `${what} ${emptied}`, [DA]: `${what} da ${emptied}` })
      const top = await l.create(both('Top'), both('Top'))
      await l.publish(top, [EN, DA])
      const mid = await l.create(both('Mid'), both('Mid'), top)
      await l.publish(mid, [EN])
      const deep = await l.create(both('Deep'), both('Deep'), mid)
      await l.publish(deep, [EN])
      await l.save(deep, both('Deep'), { [EN]: 'Newer', [DA]: 'Never live' })
      // One language served from an older version than the other.
      const apart = await l.create(both('Apart'), both('Apart'), top)
      await l.publish(apart, [EN, DA])
      await l.save(apart, both('Apart'), { [EN]: 'Later', [DA]: 'Unpublished' })
      await l.publish(apart, [EN])
      const stands = async () => {
        const out = []
        for (const key of [top, mid, deep, apart])
          out.push([await l.languages(key), await l.live(key), await l.draft(key)])
        return out
      }
      const before = await stands()
      expect((await l.h.put(`${V1}/document/${top}/move-to-recycle-bin`, {})).status).toBe(200)
      const { items } = await l.h.json<{ items: Array<{ id: string }> }>(CHANGES)
      if (emptied) expect((await l.h.del(`${V1}/recycle-bin/document`)).status).toBe(200)
      const undone = await l.h.post(`${CHANGES}/${items[0]?.id}/revert`, {})
      expect(undone.status, await undone.clone().text()).toBe(200)
      expect(await stands()).toEqual(before)
    })
})
