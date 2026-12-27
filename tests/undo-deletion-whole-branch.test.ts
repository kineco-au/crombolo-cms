/**
 * Story 931: undoing a deletion for good brings back all that was below what was deleted, as each
 * was: by a publish, straight in Main, and from the recycle bin; and says what it leaves.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { createMediaOperations, systemActor } from '@crombolo/content'
import { DocumentPermissions } from '@crombolo/core'
import { ChangeRepository, DocumentRepository, UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { pictureOf } from './support/workspace-content-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

type Item = { key: string; name: string; becomes: string; below?: number }
type Preview = {
  items: Item[]
  inTheWay: Array<{ name: string }>
  says: string[]
  notBack: Array<{ name: string; what: string }>
  left?: string[]
}
type Undone = {
  undoWorkspace?: { key: string }
  notBack: Array<{ name: string; what: string }>
  left?: string[]
}
/** Where an item stands, and what it is. */
type Stands = { key: string; parent: string | null; name: string; served: string | null }

let s: OperationsSite

type Kind = 'document' | 'media'
const live = (key: string) =>
  s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })

/** What is there from an item down, in order, or nothing. */
async function standing(kind: Kind, top: string): Promise<Stands[]> {
  const repo = new DocumentRepository(s.db, { kind, nodeState: s.h.server.schema.nodeState })
  const served = new Map((await repo.loadPublished()).map((p) => [p.key, p.name]))
  const out: Stands[] = []
  const walk = async (key: string, parent: string | null) => {
    if ((await s.status(`/${kind}/${key}`)) !== 200) return
    const { variants } = await s.read<{ variants: Array<{ name: string }> }>(`/${kind}/${key}`)
    const name = variants[0]?.name as string
    out.push({ key, parent, name, served: kind === 'media' ? null : (served.get(key) ?? null) })
    const { items } = await s.read<{ items: Array<{ id: string }> }>(
      `/tree/${kind}/children?parentId=${key}&skip=0&take=100`,
    )
    for (const { id } of items) await walk(id, key)
  }
  await walk(top, null)
  return out
}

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
  const last = await s.make('document', s.fresh('Last'), draft)
  await s.ok('PUT', '/document/sort', {
    parent: { id: top },
    sorting: [newer, draft, first].map((id, sortOrder) => ({ id, sortOrder })),
  })
  return { top, first, draft, newer, under, down, last }
}
async function folders() {
  const top = await s.make('media', s.fresh('Folder'))
  const inner = await s.make('media', s.fresh('Inner'), top)
  const empty = await s.make('media', s.fresh('Empty'), top)
  const deep = await s.make('media', s.fresh('Deep'), inner)
  const picture = await pictureOf(s, 'untouched', '')
  await s.ok('PUT', `/media/${picture.key}/move`, { target: { id: deep } })
  return { top, inner, empty, deep, picture }
}

const lastChange = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
const preview = (id: string, inWorkspace = false) =>
  s.read<Preview>(`${CHANGES}/${id}/revert${inWorkspace ? '?inWorkspace=true' : ''}`)
const WHERE = ['in Main', 'in a workspace'] as const
type Where = (typeof WHERE)[number]
/** Undone, and published where it was put in a workspace. */
async function undo(id: string, where: Where): Promise<Undone> {
  const inWorkspace = where === 'in a workspace'
  const done = (await (
    await s.ok('POST', `${CHANGES}/${id}/revert`, inWorkspace ? { inWorkspace } : {})
  ).json()) as Undone
  if (inWorkspace) await s.publishing(done.undoWorkspace?.key as string)
  return done
}

/** Each deletes the item for good, and answers the change that is undone. */
const WAYS: Record<
  string,
  { kinds: Kind[]; bin: boolean; go(kind: Kind, key: string): Promise<string> }
> = {
  'by a workspace’s publish': {
    kinds: ['document', 'media'],
    bin: false,
    async go(kind, key) {
      const here = await s.opened()
      await s.ok('DELETE', `/${kind}/${key}`, undefined, here)
      await s.publishing(here)
      return lastChange()
    },
  },
  'straight in Main': {
    kinds: ['document'],
    bin: false,
    async go(kind, key) {
      await s.ok('DELETE', `/${kind}/${key}`)
      return lastChange()
    },
  },
  'moved to the bin in Main, and deleted from it': {
    kinds: ['document'],
    bin: true,
    async go(kind, key) {
      await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`)
      const change = await lastChange()
      await s.ok('DELETE', `/recycle-bin/${kind}/${key}`)
      return change
    },
  },
  'moved to the bin in Main, and the bin emptied': {
    kinds: ['document'],
    bin: true,
    async go(kind, key) {
      await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`)
      const change = await lastChange()
      await s.ok('DELETE', `/recycle-bin/${kind}`)
      return change
    },
  },
  'moved to the bin by a publish, and the bin emptied': {
    kinds: ['document', 'media'],
    bin: true,
    async go(kind, key) {
      const here = await s.opened()
      await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, here)
      await s.publishing(here)
      const change = await lastChange()
      await s.ok('DELETE', `/recycle-bin/${kind}`)
      return change
    },
  },
}

describe(`undoing a deletion for good (${dialectUnderTest}, story 931)`, () => {
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  for (const [how, { kinds, bin, go }] of Object.entries(WAYS))
    for (const where of WHERE) {
      test(`${how}, ${where}: every page below comes back, as it was`, async () => {
        const branch = await pages()
        const before = await standing('document', branch.top)
        expect(before.map((p) => p.key)).toEqual([
          branch.top,
          branch.newer,
          branch.draft,
          branch.last,
          branch.first,
          branch.under,
          branch.down,
        ])
        const change = await go('document', branch.top)
        expect(await standing('document', branch.top)).toEqual([])
        const said = await preview(change, where === 'in a workspace')
        expect(said).toMatchObject({ inTheWay: [], says: [], left: [] })
        expect(said.items).toMatchObject([{ key: branch.top, below: 6 }])
        const done = await undo(change, where)
        const newer = before[1] as Stands
        const inWorkspace = where === 'in a workspace'
        expect(await standing('document', branch.top)).toEqual(
          before.map((page) => ({
            ...page,
            // The bin takes a whole branch down, as an undo from it finds it.
            served: bin && page.key !== branch.top ? null : page.served,
            // A workspace holds no draft on top of what is live.
            ...(inWorkspace && !bin && page.key === branch.newer ? { name: page.served } : {}),
          })) as Stands[],
        )
        expect(done.notBack).toEqual(
          inWorkspace && !bin ? [{ name: newer.name, what: 'draft' }] : [],
        )
      })

      if (kinds.includes('media'))
        test(`${how}, ${where}: every folder below comes back, and a file only where there is one`, async () => {
          const branch = await folders()
          const before = await standing('media', branch.top)
          expect(before).toHaveLength(5)
          const change = await go('media', branch.top)
          expect(existsSync(branch.picture.file)).toBe(!bin)
          const { left, items } = await preview(change, where === 'in a workspace')
          expect(items).toMatchObject([{ key: branch.top, below: bin ? 3 : 4 }])
          const picture = before.find((one) => one.key === branch.picture.key)?.name as string
          expect(left).toEqual(
            bin ? [`Not back, as its file was deleted for good: "${picture}".`] : [],
          )
          const done = await undo(change, where)
          expect(done.left).toEqual(left)
          expect(await standing('media', branch.top)).toEqual(
            before.filter((one) => !bin || one.key !== branch.picture.key),
          )
          if (!bin) expect((await s.h.call(branch.picture.src)).status).toBe(200)
        })
    }

  test('the change says how many it holds, and the undo undone deletes them all again', async () => {
    const { top } = await pages()
    const before = await standing('document', top)
    const change = await WAYS['by a workspace’s publish']?.go('document', top)
    const { pageChanges } = await s.read<{
      pageChanges: Array<{ key: string; below?: number }>
    }>(`${CHANGES}/${change}`)
    expect(pageChanges).toMatchObject([{ key: top, below: 6 }])
    const listed = (
      await s.read<{ items: Array<{ id: string; files: number; pages: number }> }>(CHANGES)
    ).items[0]
    expect(listed).toMatchObject({ id: change, pages: 7 })
    await undo(change as string, 'in Main')
    await undo(await lastChange(), 'in Main')
    for (const { key } of before)
      expect((await s.read<{ isTrashed: boolean }>(`/document/${key}`)).isTrashed).toBe(true)
  })

  test('a page below has its rule and hostname back as the one at the top has, and no schedule', async () => {
    const top = await s.make('document', s.fresh('Top'))
    await live(top)
    const below = await s.make('document', s.fresh('Below'), top)
    await live(below)
    const login = await s.make('document', s.fresh('Sign in'))
    await live(login)
    const group = s.fresh('Group')
    await s.ok('POST', '/member-group', { name: group })
    const unpublishTime = new Date(Date.now() + 86_400_000).toISOString()
    for (const key of [top, below]) {
      await s.ok('PUT', `/document/${key}/domains`, {
        defaultIsoCode: null,
        domains: [{ domainName: `${s.fresh('site').replace(' ', '')}.example.com`, isoCode: EN }],
      })
      await s.ok('POST', `/document/${key}/public-access`, {
        memberUserNames: [],
        memberGroupNames: [group],
        loginDocument: { id: login },
        errorDocument: { id: login },
      })
      await s.ok('PUT', `/document/${key}/publish`, {
        publishSchedules: [{ culture: null, schedule: { unpublishTime } }],
      })
    }
    const has = async (key: string) => ({
      domains: (await s.read<{ domains: unknown[] }>(`/document/${key}/domains`)).domains.length,
      rule: await s.status(`/document/${key}/public-access`),
      times: (
        await new DocumentRepository(s.db, {
          nodeState: s.h.server.schema.nodeState,
        }).schedules(key)
      ).length,
    })
    expect(await has(below)).toEqual({ domains: 1, rule: 200, times: 1 })
    const change = await WAYS['by a workspace’s publish']?.go('document', top)
    const { notBack } = await undo(change as string, 'in Main')
    const now = await has(top)
    expect(now).toEqual({ domains: 1, rule: 200, times: 0 })
    expect(await has(below)).toEqual(now)
    expect(notBack.map(({ what }) => what)).toEqual(['schedule', 'schedule'])
  })

  test('edited in the workspace that deletes the one above it, it comes back as it was before', async () => {
    const { top, first } = await pages()
    const before = await standing('document', top)
    const here = await s.opened()
    await s.change('document', first, s.fresh('Edited there'), here)
    await s.ok('DELETE', `/document/${top}`, undefined, here)
    await s.publishing(here)
    await undo(await lastChange(), 'in Main')
    expect(await standing('document', top)).toEqual(before)
  })

  test('deleted there itself, and then the one above it: both come back', async () => {
    const { top, first, under } = await pages()
    const before = await standing('document', top)
    const here = await s.opened()
    await s.ok('DELETE', `/document/${under}`, undefined, here)
    await s.ok('DELETE', `/document/${first}`, undefined, here)
    await s.ok('DELETE', `/document/${top}`, undefined, here)
    await s.publishing(here)
    await undo(await lastChange(), 'in Main')
    expect(new Set(await standing('document', top))).toEqual(new Set(before))
  })

  for (const where of WHERE)
    test(`moved out of it, or into it, in the workspace that deletes it, each goes back where it was, ${where}`, async () => {
      const { top, under } = await pages()
      const other = await s.make('document', s.fresh('Other'))
      await live(other)
      const from = await s.make('document', s.fresh('From elsewhere'), other)
      await live(from)
      const before = [await standing('document', top), await standing('document', other)]
      const here = await s.opened()
      await s.ok('PUT', `/document/${under}/move`, { target: null }, here)
      await s.ok('PUT', `/document/${from}/move`, { target: { id: top } }, here)
      await s.ok('DELETE', `/document/${top}`, undefined, here)
      await s.publishing(here)
      expect(await s.status(`/document/${from}`)).toBe(404)
      expect(await standing('document', under)).toHaveLength(1)
      await undo(await lastChange(), where)
      const after = [await standing('document', top), await standing('document', other)]
      // A workspace holds no draft on top of what is live.
      const drafted = (list: Stands[]) =>
        where === 'in Main' ? list : list.map((p) => (p.served ? { ...p, name: p.served } : p))
      expect(after).toEqual(before.map(drafted))
    })

  for (const how of ['by a workspace’s publish', 'straight in Main'])
    test(`${how}: the item at the top goes back between those beside it, live`, async () => {
      const { top, draft } = await pages()
      await live(draft)
      const before = await standing('document', top)
      await undo((await WAYS[how]?.go('document', draft)) as string, 'in Main')
      expect(await standing('document', top)).toEqual(before)
    })

  test('a draft saved below in the same change as the deletion comes back with it', async () => {
    const { top, last } = await pages()
    await s.change('document', last, s.fresh('Just saved'))
    const before = await standing('document', top)
    await undo((await WAYS['straight in Main']?.go('document', top)) as string, 'in Main')
    expect(await standing('document', top)).toEqual(before)
  })

  test('what was in the bin by itself stays there, and is said', async () => {
    const { top, under } = await pages()
    const name = (await standing('document', under))[0]?.name
    await s.ok('PUT', `/document/${under}/move-to-recycle-bin`)
    const change = (await WAYS['by a workspace’s publish']?.go('document', top)) as string
    const { left, items } = await preview(change)
    expect(left).toEqual([`Left in the recycle bin: "${name}".`])
    expect(items).toMatchObject([{ below: 5 }])
    expect((await undo(change, 'in Main')).left).toEqual(left)
    expect(await s.read(`/document/${under}`)).toMatchObject({ isTrashed: true })
  })

  for (const where of WHERE)
    test(`one made again elsewhere under its key is left there, ${where}, with what was below it beneath it`, async () => {
      const { top, first, under } = await pages()
      const change = (await WAYS['by a workspace’s publish']?.go('document', top)) as string
      const name = s.fresh('Again')
      await s.ok('POST', '/document', {
        ...(await s.read<Record<string, unknown>>(`/document/${await s.make('document', name)}`)),
        id: first,
        parent: null,
        variants: [{ culture: null, segment: null, name: `${name} there` }],
      })
      const { left } = await preview(change)
      expect(left).toEqual([`Left as it is, as it has been made again: "${name} there".`])
      expect((await undo(change, where)).left).toEqual(left)
      const [again, below] = await standing('document', first)
      expect(again).toMatchObject({ key: first, name: `${name} there` })
      expect(below).toMatchObject({ key: under, parent: first })
      expect((await standing('document', top)).map((p) => p.key)).not.toContain(first)
    })

  test('a change that kept the top item alone brings it back alone, and says so', async () => {
    const { top } = await pages()
    const [{ name }] = (await standing('document', top)) as [Stands]
    const change = (await WAYS['by a workspace’s publish']?.go('document', top)) as string
    await asBefore(change, top)
    const { left, items } = await preview(change)
    expect(left).toEqual([
      `Anything that was below "${name}" doesn’t come back: this was deleted before changes kept that.`,
    ])
    expect(items[0]?.below).toBeUndefined()
    expect((await undo(change, 'in Main')).left).toEqual(left)
    expect(await standing('document', top)).toHaveLength(1)
  })

  test('someone who may not restore one of them is refused, and one they may not open is not named', async () => {
    const { top, under, last } = await pages()
    const names = new Map((await standing('document', top)).map((p) => [p.key, p.name]))
    const change = (await WAYS['by a workspace’s publish']?.go('document', top)) as string
    const groups = new UserGroupRepository(s.db)
    const editor = (await groups.byAlias('editor')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    const only = (key: string, without: string) =>
      editor.permissions
        .filter((p) => p !== without)
        .map((permission) => ({ key, permission, context: 'Document' }))
    await groups.save({
      ...editor,
      key: crypto.randomUUID(),
      alias: 'someone',
      name: 'someone',
      granular: [
        ...only(under, DocumentPermissions.Delete),
        { key: last, permission: DocumentPermissions.Create, context: 'Document' },
      ],
    } as never)
    const who = await signInAsGroup(s.h, 'someone')
    const refused = await who.call(`${CHANGES}/${change}/revert`)
    expect(refused.status).toBe(403)
    const text = await refused.text()
    expect(text).toContain(names.get(under) as string)
    expect(text).not.toContain(names.get(last) as string)
    expect(text).toContain('It holds something you may not open.')
    const done = await who.post(`${CHANGES}/${change}/revert`, {})
    expect(done.status).toBe(403)
    expect(await s.status(`/document/${top}`)).toBe(404)
  })

  test('someone who may do all of it undoes it', async () => {
    const { top } = await pages()
    const before = await standing('document', top)
    const change = (await WAYS['by a workspace’s publish']?.go('document', top)) as string
    const who = await signInAsGroup(s.h, 'editor')
    const done = await who.post(`${CHANGES}/${change}/revert`, {})
    expect(done.status, await done.clone().text()).toBe(200)
    expect(await standing('document', top)).toEqual(before)
  })

  test('still in the bin, all of it comes out, live at the top and drafts below, as it does once emptied', async () => {
    const { top } = await pages()
    const before = await standing('document', top)
    await s.ok('PUT', `/document/${top}/move-to-recycle-bin`)
    await undo(await lastChange(), 'in Main')
    expect(await standing('document', top)).toEqual(
      before.map((page) => ({ ...page, served: page.key === top ? page.served : null })),
    )
  })

  test('a large bin, emptied a part at a time by a background job, is kept as well', async () => {
    const { top } = await folders()
    const before = await standing('media', top)
    const here = await s.opened()
    await s.ok('PUT', `/media/${top}/move-to-recycle-bin`, undefined, here)
    await s.publishing(here)
    const change = await lastChange()
    const media = createMediaOperations({
      db: s.db,
      repository: { nodeState: s.h.server.schema.nodeState },
      events: { record: async () => {} },
    })
    expect(await media.emptyBin(systemActor('test'), { progress: async () => {} })).toMatchObject({
      ok: true,
    })
    expect(await standing('media', top)).toEqual([])
    // Its files are still there, as this job was given nowhere to delete them from.
    expect(await preview(change)).toMatchObject({ items: [{ below: 4 }], left: [] })
    await undo(change, 'in Main')
    expect(await standing('media', top)).toEqual(before)
  })

  test('a picture whose file is gone does not come back without it', async () => {
    const picture = await pictureOf(s, 'untouched', '')
    const [{ name }] = (await standing('media', picture.key)) as [Stands]
    const change = (await WAYS['moved to the bin by a publish, and the bin emptied']?.go(
      'media',
      picture.key,
    )) as string
    const says = `Not back, as its file was deleted for good: "${name}".`
    expect((await preview(change)).says).toEqual([says])
    await s.refused(JSON.stringify(says).slice(1, -1), 'POST', `${CHANGES}/${change}/revert`, {})
    expect(await s.status(`/media/${picture.key}`)).toBe(404)
  })
})

/** The change as a release before this one recorded it: the item at the top, and nothing below. */
async function asBefore(change: string, top: string) {
  const changes = new ChangeRepository(s.db)
  const item = (await changes.itemsOf(change, { pages: true })).find(
    (i) => i.path === `pages/${top}`,
  )
  const { below: _, served: __, inBin: ___, ...was } = JSON.parse(item?.before ?? '{}')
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

describe(`undoing a deletion for good, by language (${dialectUnderTest}, story 931)`, () => {
  let l: Awaited<ReturnType<typeof languageSite>>
  beforeAll(async () => {
    l = await languageSite({ varies: true, workspaces: true })
  })
  afterAll(() => l.close())

  for (const how of ['by a publish', 'straight in Main'])
    test(`${how}: each language comes back live or a draft as it was, with a newer draft beside`, async () => {
      const both = (what: string) => ({ [EN]: `${what} ${how}`, [DA]: `${what} da ${how}` })
      const top = await l.create(both('Top'), both('Top'))
      await l.publish(top, [EN, DA])
      const mid = await l.create(both('Mid'), both('Mid'), top)
      await l.publish(mid, [EN])
      const deep = await l.create(both('Deep'), both('Deep'), mid)
      await l.publish(deep, [EN])
      await l.save(deep, both('Deep'), { [EN]: 'Newer', [DA]: 'Never live' })
      const stands = async () => {
        const out = []
        for (const key of [top, mid, deep])
          out.push([await l.languages(key), await l.live(key), await l.draft(key)])
        return out
      }
      const before = await stands()
      if (how === 'by a publish') {
        const w = await l.workspace(how)
        await l.repo().inWorkspace(w.id).delete(top)
        const done = await l.merge(w, ['page-deleted'])
        expect(done.ok, JSON.stringify(done)).toBe(true)
      } else expect((await l.h.del(`${V1}/document/${top}`)).status).toBe(200)
      const { items } = await l.h.json<{ items: Array<{ id: string }> }>(CHANGES)
      const undone = await l.h.post(`${CHANGES}/${items[0]?.id}/revert`, {})
      expect(undone.status, await undone.clone().text()).toBe(200)
      expect(await stands()).toEqual(before)
    })
})
