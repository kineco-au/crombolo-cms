/**
 * Story 931: what an undo brings back is seen by no more people than before it was deleted: its
 * own access rule is back with it, and where the rule can't be, it is a draft and that is said.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { memberMay } from '@crombolo/core'
import {
  ChangeRepository,
  DocumentRepository,
  MediaAccessRepository,
  PublicAccessRepository,
  UserGroupRepository,
} from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN, signInAsGroup } from './support/harness.ts'
import { EN } from './support/language-site.ts'
import { pictureOf } from './support/workspace-content-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const MEDIA_ACCESS = `${BACKOFFICE}/crombolo/api/media-access`
const LOST = (...names: string[]) =>
  `Back as a draft, as who could see it can’t be put back: ${names.map((n) => `"${n}"`).join(' and ')}.`
const UNSURE = (name: string) =>
  `Back as a draft, as this was deleted before changes kept who may see a page: "${name}".`

type Undone = {
  undoWorkspace?: { key: string }
  notBack: Array<{ name: string; what: string }>
  left: string[]
}
type Kind = 'document' | 'media'

let s: OperationsSite

const WHERE = ['in Main', 'in a workspace'] as const
type Where = (typeof WHERE)[number]

const lastChange = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
const preview = (id: string, where: Where = 'in Main') =>
  s.read<Undone & { items: Array<{ key: string; becomes: string }> }>(
    `${CHANGES}/${id}/revert${where === 'in Main' ? '' : '?inWorkspace=true'}`,
  )
async function undo(id: string, where: Where = 'in Main'): Promise<Undone> {
  const inWorkspace = where === 'in a workspace'
  const done = (await (
    await s.ok('POST', `${CHANGES}/${id}/revert`, inWorkspace ? { inWorkspace } : {})
  ).json()) as Undone
  if (inWorkspace) await s.publishing(done.undoWorkspace?.key as string)
  return done
}

const live = (key: string) =>
  s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
/** A live page, by its key and its name. */
async function page(name: string, parent: string | null = null) {
  const called = s.fresh(name)
  const key = await s.make('document', called, parent)
  await live(key)
  return { key, name: called }
}
async function group(name = 'Group') {
  const called = s.fresh(name)
  const key = s.keyOf(await s.ok('POST', '/member-group', { name: called }))
  return { key, name: called }
}
const rule = (groups: string[], login: string, denied = login) => ({
  memberUserNames: [],
  memberGroupNames: groups,
  loginDocument: { id: login },
  errorDocument: { id: denied },
})
const closeTo = (key: string, groups: string[], login: string, denied = login, method = 'POST') =>
  s.ok(method, `/document/${key}/public-access`, rule(groups, login, denied))

/** The groups the rule over a page names, wherever it stands; null for a page open to all. */
const seenBy = async (key: string) =>
  (await new PublicAccessRepository(s.db).entryFor(key))?.memberGroupNames ?? null
const isLive = async (key: string) =>
  (
    await new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState }).loadPublished()
  ).some((one) => one.key === key)
/** Whether someone who isn't signed in is shown a page. */
async function shown({ key, name }: { key: string; name: string }): Promise<boolean> {
  const [urls] = await s.read<Array<{ urlInfos: Array<{ url: string | null }> }>>(
    `/document/urls?id=${key}`,
  )
  const url = urls?.urlInfos[0]?.url
  if (!url) return false
  const answer = await s.h.server.fetch(new Request(new URL(url, ORIGIN), { redirect: 'manual' }))
  return answer.status === 200 && (await answer.text()).includes(name)
}

/** Each deletes the item for good, and answers the change that is undone. */
const WAYS: Record<string, (key: string, kind?: Kind) => Promise<string>> = {
  'by a publish': async (key, kind = 'document') => {
    const here = await s.opened()
    await s.ok('DELETE', `/${kind}/${key}`, undefined, here)
    await s.publishing(here)
    return lastChange()
  },
  'straight in Main': async (key) => {
    await s.ok('DELETE', `/document/${key}`)
    return lastChange()
  },
  'from the bin': async (key) => {
    const change = await binned(key)
    await s.ok('DELETE', `/recycle-bin/document/${key}`)
    return change
  },
  'by emptying the bin': async (key) => {
    const change = await binned(key)
    await s.ok('DELETE', '/recycle-bin/document')
    return change
  },
}
const deleted = (key: string, kind: Kind = 'document') =>
  (WAYS['by a publish'] as (typeof WAYS)[string])(key, kind)
async function binned(key: string): Promise<string> {
  await s.ok('PUT', `/document/${key}/move-to-recycle-bin`)
  return lastChange()
}

/** The change as a release before this one kept it: nothing of who may see what it deleted. */
async function asBefore(change: string) {
  const changes = new ChangeRepository(s.db)
  for (const item of await changes.itemsOf(change, { pages: true })) {
    if (!item.path.startsWith('pages/') || !item.before) continue
    const { limits: _, ...was } = JSON.parse(item.before)
    await s.db.q.deleteFrom('change_item').where('id', '=', Number(item.id)).execute()
    await changes.item(change, { ...item, before: JSON.stringify(was) })
  }
}

describe(`who may see what an undo brings back (${dialectUnderTest}, story 931)`, () => {
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  for (const [how, go] of Object.entries(WAYS))
    for (const where of WHERE)
      test(`deleted ${how}, undone ${where}: each page has its own rule back`, async () => {
        const [login, denied] = [await page('Sign in'), await page('Denied')]
        const [some, others] = [await group(), await group()]
        const top = await page('Top')
        const below = await page('Below', top.key)
        const own = await page('Own', below.key)
        const last = await page('Last', own.key)
        await closeTo(top.key, [some.name], login.key, denied.key)
        await closeTo(own.key, [others.name], login.key)
        expect(await shown(top)).toBe(false)
        const change = await go(top.key)
        expect((await preview(change, where)).left).toEqual([])
        expect((await undo(change, where)).left).toEqual([])
        const access = new PublicAccessRepository(s.db)
        expect(await access.ruleOf(top.key)).toMatchObject({
          loginNode: login.key,
          errorNode: denied.key,
          memberGroups: [some.name],
        })
        expect(await access.ruleOf(below.key)).toBeNull()
        for (const [one, names] of [
          [top, [some.name]],
          [below, [some.name]],
          [own, [others.name]],
          [last, [others.name]],
        ] as const) {
          expect(await seenBy(one.key)).toEqual([...names])
          expect(await shown(one)).toBe(false)
        }
        expect(await isLive(top.key)).toBe(true)
      })

  for (const where of WHERE) {
    test(`its sign-in page went and came back with it, ${where}`, async () => {
      const some = await group()
      const top = await page('Top')
      const login = await page('Sign in', top.key)
      await closeTo(top.key, [some.name], login.key)
      const change = await deleted(top.key)
      expect((await undo(change, where)).left).toEqual([])
      expect(await isLive(top.key)).toBe(true)
      expect(await seenBy(login.key)).toEqual([some.name])
    })

    test(`its sign-in page is gone: it and what the rule covered are drafts, and said, ${where}`, async () => {
      const [some, others] = [await group(), await group()]
      const [login, stays] = [await page('Sign in'), await page('Sign in')]
      const top = await page('Top')
      const below = await page('Below', top.key)
      const own = await page('Own', top.key)
      await closeTo(top.key, [some.name], login.key)
      await closeTo(own.key, [others.name], stays.key)
      const change = await deleted(top.key)
      await s.ok('DELETE', `/document/${login.key}`)
      const says = [LOST(top.name, below.name)]
      const said = await preview(change, where)
      expect(said.left).toEqual(says)
      expect(said.items).toMatchObject([{ key: top.key, becomes: 'unpublished' }])
      expect((await undo(change, where)).left).toEqual(says)
      for (const { key } of [top, below]) {
        expect(await s.status(`/document/${key}`)).toBe(200)
        expect(await isLive(key)).toBe(false)
      }
      expect(await seenBy(own.key)).toEqual([others.name])
    })

    test(`the rule stood on a page above, and is gone since or lets more in: a draft, ${where}`, async () => {
      const [some, others] = [await group(), await group()]
      const login = await page('Sign in')
      for (const now of ['gone', 'wider', 'same', 'narrower']) {
        const above = await page('Above')
        await closeTo(above.key, [some.name, others.name], login.key)
        const top = await page('Top', above.key)
        const below = await page('Below', top.key)
        const change = await deleted(top.key)
        if (now === 'gone') await s.ok('DELETE', `/document/${above.key}/public-access`)
        else if (now !== 'same')
          await closeTo(
            above.key,
            now === 'wider' ? [some.name, others.name, (await group()).name] : [some.name],
            login.key,
            login.key,
            'PUT',
          )
        const held = now === 'same' || now === 'narrower'
        const { left } = await undo(change, where)
        expect(left).toEqual(held ? [] : [LOST(top.name, below.name)])
        for (const one of [top, below]) {
          expect(await isLive(one.key)).toBe(held)
          expect(await shown(one)).toBe(false)
        }
      }
    })

    test(`the page its rule stood on is made again elsewhere without it: a draft, ${where}`, async () => {
      const some = await group()
      const login = await page('Sign in')
      const top = await page('Top')
      const mid = await page('Mid', top.key)
      const below = await page('Below', mid.key)
      await closeTo(mid.key, [some.name], login.key)
      const change = await deleted(top.key)
      await s.ok('POST', '/document', {
        ...s.body('document', s.fresh('Again')),
        id: mid.key,
      })
      await live(mid.key)
      const { left } = await undo(change, where)
      expect(left).toContain(LOST(below.name))
      expect(await isLive(top.key)).toBe(true)
      expect(await isLive(below.key)).toBe(false)
    })

    test(`a change of an earlier release brings a page back as a draft, and says so, ${where}`, async () => {
      const top = await page('Top')
      const change = await deleted(top.key)
      await asBefore(change)
      const said = await preview(change, where)
      expect(said.left).toContain(UNSURE(top.name))
      expect(said.items).toMatchObject([{ key: top.key, becomes: 'unpublished' }])
      expect((await undo(change, where)).left).toContain(UNSURE(top.name))
      expect(await s.status(`/document/${top.key}`)).toBe(200)
      expect(await isLive(top.key)).toBe(false)
    })

    test(`a file has its folder’s rule, its own and its own setting back, ${where}`, async () => {
      const some = await group()
      const top = await s.make('media', s.fresh('Folder'))
      const picture = await pictureOf(s, 'untouched', '')
      const own = await pictureOf(s, 'untouched', '')
      for (const { key } of [picture, own])
        await s.ok('PUT', `/media/${key}/move`, { target: { id: top } })
      await guard(top, [some.name])
      const access = new MediaAccessRepository(s.db)
      await access.setItemAccess(own.key, { readPolicy: 'none', writePolicy: 'none' })
      expect([await open(picture.src), await open(own.src)]).toEqual([false, false])
      const change = await deleted(top, 'media')
      expect((await undo(change, where)).left).toEqual([])
      expect([await open(picture.src), await open(own.src)]).toEqual([false, false])
      expect((await access.byNodeKey(top))?.groups).toEqual([
        { name: some.name, read: true, write: false },
      ])
      expect(await access.itemAccess(own.key)).toMatchObject({ readPolicy: 'none' })
    })

    test(`a file whose folder’s rule is gone since keeps that rule itself, ${where}`, async () => {
      const some = await group()
      const folder = await s.make('media', s.fresh('Folder'))
      const picture = await pictureOf(s, 'untouched', '')
      await s.ok('PUT', `/media/${picture.key}/move`, { target: { id: folder } })
      await guard(folder, [some.name])
      const change = await deleted(picture.key, 'media')
      await s.ok('PUT', `${MEDIA_ACCESS}/${folder}`, { rule: null })
      await undo(change, where)
      expect(await open(picture.src)).toBe(false)
      expect((await new MediaAccessRepository(s.db).byNodeKey(picture.key))?.groups).toEqual([
        { name: some.name, read: true, write: false },
      ])
    })

    test(`a file deleted by an earlier release is back closed to visitors, and said, ${where}`, async () => {
      const picture = await pictureOf(s, 'untouched', '')
      const { variants } = await s.read<{ variants: Array<{ name: string }> }>(
        `/media/${picture.key}`,
      )
      const change = await deleted(picture.key, 'media')
      await asBefore(change)
      const says = `Back, but closed to visitors, as this was deleted before changes kept who may see a file: "${variants[0]?.name}".`
      expect((await undo(change, where)).left).toContain(says)
      expect(await s.status(`/media/${picture.key}`)).toBe(200)
      expect(await open(picture.src)).toBe(false)
    })
  }

  test('a group deleted since is still the only one that may see it, and one renamed is followed', async () => {
    const [gone, renamed] = [await group(), await group()]
    const login = await page('Sign in')
    const top = await page('Top')
    const below = await page('Below', top.key)
    await closeTo(top.key, [gone.name], login.key)
    await closeTo(below.key, [renamed.name], login.key)
    const change = await deleted(top.key)
    await s.ok('DELETE', `/member-group/${gone.key}`)
    const now = s.fresh('Renamed')
    await s.ok('PUT', `/member-group/${renamed.key}`, { name: now })
    await undo(change)
    expect(await seenBy(top.key)).toEqual([gone.name])
    expect(await seenBy(below.key)).toEqual([now])
    expect([await shown(top), await shown(below)]).toEqual([false, false])
  })

  for (const where of WHERE)
    test(`out of the bin, a page whose rule is gone from above it is a draft, ${where}`, async () => {
      const some = await group()
      const login = await page('Sign in')
      const above = await page('Above')
      const top = await page('Top', above.key)
      await closeTo(above.key, [some.name], login.key)
      const kept = await binned(top.key)
      await undo(kept, where)
      expect(await isLive(top.key)).toBe(true)
      expect(await seenBy(top.key)).toEqual([some.name])

      const change = await binned(top.key)
      await s.ok('DELETE', `/document/${above.key}/public-access`)
      expect((await undo(change, where)).left).toEqual([LOST(top.name)])
      expect(await isLive(top.key)).toBe(false)
      expect(await shown(top)).toBe(false)
    })

  test('its own rule taken off while it is in the bin: undone, it is never shown to everybody', async () => {
    const some = await group()
    const login = await page('Sign in')
    const top = await page('Top')
    await closeTo(top.key, [some.name], login.key)
    const change = await binned(top.key)
    await new PublicAccessRepository(s.db).remove(top.key)
    await undo(change)
    expect(await seenBy(top.key)).toEqual([some.name])
    expect(await shown(top)).toBe(false)
  })

  test('a rule the same publish changed is back as it was before the publish', async () => {
    const [some, others] = [await group(), await group()]
    const login = await page('Sign in')
    const top = await page('Top')
    const below = await page('Below', top.key)
    for (const { key } of [top, below]) await closeTo(key, [some.name], login.key)
    const here = await s.opened()
    for (const { key } of [top, below])
      await s.ok(
        'PUT',
        `/document/${key}/public-access`,
        rule([some.name, others.name], login.key),
        here,
      )
    await s.ok('DELETE', `/document/${top.key}`, undefined, here)
    await s.publishing(here)
    expect((await undo(await lastChange())).left).toEqual([])
    for (const one of [top, below]) {
      expect(await new PublicAccessRepository(s.db).ruleOf(one.key)).toMatchObject({
        memberGroups: [some.name],
      })
      expect(await shown(one)).toBe(false)
    }
  })

  test('restored by hand it is a draft, with the rule it has', async () => {
    const some = await group()
    const login = await page('Sign in')
    const top = await page('Top')
    await closeTo(top.key, [some.name], login.key)
    await binned(top.key)
    await s.ok('PUT', `/recycle-bin/document/${top.key}/restore`, { target: null })
    expect(await isLive(top.key)).toBe(false)
    expect(await seenBy(top.key)).toEqual([some.name])
  })

  test('undone, deleted by undoing that, and undone again, the rule is still there', async () => {
    const some = await group()
    const login = await page('Sign in')
    const above = await page('Above')
    const top = await page('Top', above.key)
    await closeTo(above.key, [some.name], login.key)
    await undo(await deleted(top.key))
    await undo(await lastChange())
    expect(await s.read(`/document/${top.key}`)).toMatchObject({ isTrashed: true })
    const again = await lastChange()
    await s.ok('DELETE', `/document/${above.key}/public-access`)
    await undo(again)
    expect(await shown(top)).toBe(false)
  })

  test('a hostname whose language is gone is not back, and is said', async () => {
    const isoCode = 'is-IS'
    await s.ok('POST', '/language', {
      name: 'Icelandic',
      isoCode,
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    const top = await page('Top')
    const domainName = `${s.fresh('site').replace(' ', '')}.example.com`
    await s.ok('PUT', `/document/${top.key}/domains`, {
      defaultIsoCode: null,
      domains: [{ domainName, isoCode }],
    })
    const change = await deleted(top.key)
    await s.ok('DELETE', `/language/${isoCode}`)
    const gone = `Hostnames whose language is gone, so not put back: "${domainName}".`
    expect((await preview(change)).left).toEqual([gone])
    expect((await undo(change)).left).toEqual([gone])
    expect(await s.read<unknown>(`/document/${top.key}/domains`)).toMatchObject({ domains: [] })
  })

  test('hostnames are back, but for one another page has now; a schedule is not, and is said', async () => {
    aboutMain('1122')
    const top = await page('Top')
    const below = await page('Below', top.key)
    const hosts = [1, 2, 3].map(() => `${s.fresh('site').replace(' ', '')}.example.com`)
    const host = (domainName?: string) => ({ domainName: domainName as string, isoCode: EN })
    const put = (key: string, names: Array<string | undefined>, defaultIsoCode: string | null) =>
      s.ok('PUT', `/document/${key}/domains`, { defaultIsoCode, domains: names.map(host) })
    await put(top.key, [hosts[0], hosts[1]], EN)
    await put(below.key, [hosts[2]], null)
    const unpublishTime = new Date(Date.now() + 86_400_000).toISOString()
    await s.ok('PUT', `/document/${below.key}/publish`, {
      publishSchedules: [{ culture: null, schedule: { unpublishTime } }],
    })
    const change = await deleted(top.key)
    const other = await page('Other')
    await put(other.key, [hosts[1]], null)
    const taken = `Hostnames another page has now, so not put back: "${hosts[1]}".`
    const said = await preview(change)
    expect(said.left).toEqual([taken])
    expect(said.notBack).toEqual([{ name: below.name, what: 'schedule' }])
    const held = await preview(change, 'in a workspace')
    expect(held.left).toEqual([
      `A workspace holds no hostnames, so these are not put back: "${hosts[0]}", "${hosts[1]}" and "${hosts[2]}".`,
    ])
    const done = await undo(change)
    expect(done).toMatchObject({ left: [taken], notBack: said.notBack })
    expect(await s.read<unknown>(`/document/${top.key}/domains`)).toEqual({
      defaultIsoCode: EN,
      domains: [host(hosts[0])],
    })
    expect(await s.read(`/document/${below.key}/domains`)).toMatchObject({
      domains: [host(hosts[2])],
    })
    expect(
      await new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState }).schedules(
        below.key,
      ),
    ).toEqual([])
  })

  test('no answer about the change names who may see it', async () => {
    const secret = await group('Secret')
    const login = await page('Sign in')
    const top = await page('Top')
    const below = await page('Below', top.key)
    await closeTo(top.key, [secret.name], login.key)
    const change = await deleted(top.key)
    const groups = new UserGroupRepository(s.db)
    const editor = await groups.byAlias('editor')
    await groups.save({
      ...editor,
      key: crypto.randomUUID(),
      alias: 'closed',
      name: 'closed',
      granular: [{ key: below.key, permission: 'Umb.Document.Create', context: 'Document' }],
    } as never)
    const who = await signInAsGroup(s.h, 'closed')
    for (const path of [`${CHANGES}/${change}`, `${CHANGES}/${change}/revert`]) {
      const text = await (await who.call(path)).text()
      expect(text).not.toContain(secret.name)
      expect(text).not.toContain(login.key)
    }
    for (const path of [`${CHANGES}/${change}`, `${CHANGES}/${change}/revert`])
      expect(JSON.stringify(await s.read(path))).not.toContain(secret.name)
  })
})

/** Only these groups' members may see a media folder's files. */
const guard = (key: string, groups: string[]) =>
  s.ok('PUT', `${MEDIA_ACCESS}/${key}`, {
    rule: {
      publicRead: false,
      groups: groups.map((name) => ({ name, read: true, write: false })),
      newRead: null,
      newWrite: null,
    },
  })

/** Whether someone who isn't signed in may have a file, by its address and by its rules. */
async function open(src: string): Promise<boolean> {
  const answer = await s.h.server.fetch(new Request(new URL(src, ORIGIN), { redirect: 'manual' }))
  const item = await new MediaAccessRepository(s.db).byUrl(src)
  const may = item !== undefined && memberMay('read', item.access, item.rule, undefined)
  expect(answer.status === 200).toBe(may)
  return may
}
