/**
 * Story 955: an undo, a revert or a run's revert never shows more people what only some could see:
 * where the rule that covered it can't be put back, or is gone from above it, it is refused.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { memberMay } from '@crombolo/core'
import {
  DocumentRepository,
  MediaAccessRepository,
  NodeRepository,
  PublicAccessRepository,
} from '@crombolo/data'
import { type ContentSet, exportBundle, importBundle, revertRun } from '@crombolo/transfer'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN } from './support/harness.ts'
import { pictureOf } from './support/workspace-content-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const MEDIA_ACCESS = `${BACKOFFICE}/crombolo/api/media-access`
const WHERE = ['in Main', 'in a workspace'] as const
type Where = (typeof WHERE)[number]

let s: OperationsSite

const lastChange = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
const asked = (where: Where) => (where === 'in Main' ? {} : { inWorkspace: true })
const preview = (id: string, where: Where = 'in Main') =>
  s.read<{ says: string[]; left: string[] }>(
    `${CHANGES}/${id}/revert${where === 'in Main' ? '' : '?inWorkspace=true'}`,
  )
async function undo(id: string, where: Where = 'in Main') {
  const done = (await (await s.ok('POST', `${CHANGES}/${id}/revert`, asked(where))).json()) as {
    undoWorkspace?: { key: string }
    left: string[]
  }
  if (done.undoWorkspace) await s.publishing(done.undoWorkspace.key)
  return done
}
/** Refused in the same words before and when asked, with nothing changed. */
async function refusedUndo(id: string, where: Where, says: string) {
  const before = await s.standing()
  const answer = await s.send('POST', `${CHANGES}/${id}/revert`, asked(where))
  expect([answer.status, await answer.json()]).toMatchObject([409, { message: says }])
  expect((await preview(id, where)).says).toEqual([says])
  expect(await s.standing()).toEqual(before)
  expect(await s.read(`${CHANGES}/${id}`)).toMatchObject({ status: 'applied' })
}
/** The same as `crombolo site revert` asks it. */
async function refusedRun(id: string, says: string) {
  const before = await s.standing()
  const run = await revertRun(s.db, id, { nodeId: 'test', mayOpen: 'everyone' })
  expect(run.check.outstanding.map((f) => f.message)).toEqual([says])
  expect(run.runId).toBeUndefined()
  expect(await s.standing()).toEqual(before)
}

/** A live page, by its key and name. */
async function page(what: string, parent: string | null = null) {
  const name = s.fresh(what)
  const key = await s.make('document', name, parent)
  await s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return { key, name }
}
async function group() {
  const name = s.fresh('Group')
  await s.ok('POST', '/member-group', { name })
  return name
}
const rule = (groups: string[], login: string, denied: string) => ({
  memberUserNames: [],
  memberGroupNames: groups,
  loginDocument: { id: login },
  errorDocument: { id: denied },
})
const open = (key: string, workspace?: string) =>
  s.ok('DELETE', `/document/${key}/public-access`, undefined, workspace)
/** A page for one group's members, with its sign-in and no-access pages. */
async function closed(parent: string | null = null) {
  const [login, denied, some] = [await page('Sign in'), await page('Denied'), await group()]
  const top = await page('Members', parent)
  await s.ok('POST', `/document/${top.key}/public-access`, rule([some], login.key, denied.key))
  return { ...top, login, denied, group: some }
}
/** A publish that changes one item, and what else it is given to do; answers its change. */
async function published(act: (workspace: string) => Promise<unknown>) {
  const here = await s.opened()
  await act(here)
  await s.publishing(here)
  return lastChange()
}
const deleted = (...keys: string[]) =>
  published(async (here) => {
    for (const key of keys) await s.ok('DELETE', `/document/${key}`, undefined, here)
  })
const served = async (key: string) => (await s.standing())[key]?.served?.name ?? null
const groupsOver = async (key: string) =>
  (await new PublicAccessRepository(s.db).entryFor(key))?.memberGroupNames ?? null

const gone = (name: string) =>
  `The sign-in or no-access page of "${name}" has been deleted. Undo that first.`
const opened = (name: string, above: string) =>
  `"${name}" would be open to more people than it was, as who may see "${above}" has changed since. Put that back first.`

describe(`an undo never opens what was for members only (${dialectUnderTest}, story 955)`, () => {
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  for (const where of WHERE) {
    test(`its sign-in and no-access pages are both gone: refused until they are back, ${where}`, async () => {
      const top = await closed()
      const now = s.fresh('Public')
      const change = await published(async (here) => {
        await open(top.key, here)
        await s.change('document', top.key, now, here)
      })
      const pages = await deleted(top.login.key, top.denied.key)
      await refusedUndo(change, where, gone(now))
      await refusedRun(change, gone(now))
      await undo(pages)
      await undo(change, where)
      expect(await served(top.key)).toBe(top.name)
      expect(await groupsOver(top.key)).toEqual([top.group])
    })

    test(`only the rule was changed, and both its pages are gone: refused too, ${where}`, async () => {
      const top = await closed()
      const change = await published((here) => open(top.key, here))
      await deleted(top.login.key, top.denied.key)
      await refusedUndo(change, where, gone(top.name))
    })

    test(`the same publish deleted the sign-in page: the rule is back with it, ${where}`, async () => {
      const top = await closed()
      const change = await published(async (here) => {
        await open(top.key, here)
        await s.change('document', top.key, s.fresh('Public'), here)
        for (const { key } of [top.login, top.denied])
          await s.ok('DELETE', `/document/${key}`, undefined, here)
      })
      await undo(change, where)
      expect(await served(top.key)).toBe(top.name)
      expect(await groupsOver(top.key)).toEqual([top.group])
    })

    test(`the rule on a page above was taken off since: refused until it is back, ${where}`, async () => {
      const top = await closed()
      const below = await page('Below', top.key)
      const now = s.fresh('Public')
      const change = await published((here) => s.change('document', below.key, now, here))
      const rules = await published((here) => open(top.key, here))
      await refusedUndo(change, where, opened(now, top.name))
      await refusedRun(change, opened(now, top.name))
      await undo(rules)
      await undo(change, where)
      expect(await served(below.key)).toBe(below.name)
      expect(await groupsOver(below.key)).toEqual([top.group])
    })

    test(`a page above was moved out from under the rule since: refused, ${where}`, async () => {
      const top = await closed()
      const mid = await page('Mid', top.key)
      const below = await page('Below', mid.key)
      const now = s.fresh('Public')
      const change = await published((here) => s.change('document', below.key, now, here))
      await s.ok('PUT', `/document/${mid.key}/move`, { target: null })
      await refusedUndo(
        change,
        where,
        `"${now}" would be open to more people than it was, as it is no longer below "${top.name}". Put it back there first.`,
      )
    })

    test(`a page taken down, and the rule above it taken off since: refused, ${where}`, async () => {
      const top = await closed()
      const below = await page('Below', top.key)
      await s.ok('PUT', `/document/${below.key}/unpublish`, { cultures: null })
      const change = await lastChange()
      await open(top.key)
      await refusedUndo(change, where, opened(below.name, top.name))
    })

    test(`a file’s folder lost its rule since: the file before isn’t shown again, ${where}`, async () => {
      const some = await group()
      const folderName = s.fresh('Folder')
      const folder = await s.make('media', folderName)
      const [picture, other] = [
        await pictureOf(s, 'untouched', ''),
        await pictureOf(s, 'untouched', ''),
      ]
      await s.ok('PUT', `/media/${picture.key}/move`, { target: { id: folder } })
      const guard = (groups: string[] | null) =>
        s.ok('PUT', `${MEDIA_ACCESS}/${folder}`, {
          rule: groups && {
            publicRead: false,
            groups: groups.map((name) => ({ name, read: true, write: false })),
            newRead: null,
            newWrite: null,
          },
        })
      await guard([some])
      const change = await published(async (here) => {
        const { values } = await s.read<{ values: unknown[] }>(`/media/${other.key}`)
        const now = await s.read(`/media/${picture.key}`, here)
        await s.ok('PUT', `/media/${picture.key}`, { ...now, values }, here)
      })
      await guard(null)
      const { variants } = await s.read<{ variants: Array<{ name: string }> }>(
        `/media/${picture.key}`,
      )
      await refusedUndo(change, where, opened(variants[0]?.name as string, folderName))
      expect(await mayRead(picture.src)).toBe(false)
      await guard([some])
      await undo(change, where)
      expect(await mayRead(picture.src)).toBe(false)
    })

    test(`a rule changed since by the site’s own code is left, and said, ${where}`, async () => {
      const top = await closed()
      const change = await published((here) => open(top.key, here))
      const [other, access] = [await group(), new PublicAccessRepository(s.db)]
      await access.save({
        nodeKey: top.key,
        loginNodeKey: top.login.key,
        errorNodeKey: top.denied.key,
        memberGroupNames: [other],
        memberUserNames: [],
      })
      const says = `Left as it is, as it has been changed since: who may see "${top.name}".`
      expect((await preview(change, where)).left).toEqual([says])
      expect((await undo(change, where)).left).toEqual([says])
      expect(await groupsOver(top.key)).toEqual([other])
    })
  }

  test('a draft goes back beneath no rule as before, as nobody is shown it', async () => {
    aboutMain('1123')
    const top = await closed()
    const name = s.fresh('Below')
    const below = await s.make('document', name, top.key)
    const change = await published(async (here) =>
      s.change('document', below, s.fresh('Newer'), here),
    )
    // Published by its workspace or not, it was a draft before.
    await open(top.key)
    await undo(change)
    expect((await s.standing())[below]).toMatchObject({ name, served: null })
  })

  /** What the site exports of some items, with a page's title or a file's place in it changed. */
  const bundleOf = async (kind: 'document' | 'media', key: string): Promise<ContentSet> => {
    const node = await new NodeRepository(s.db).byKey(key)
    return (
      await exportBundle(s.db, {
        roots: node ? [node] : [],
        asGiven: [key],
        ...(kind === 'media' ? { kind: 'media' as const } : {}),
        descendants: false,
        snapshot: 'published',
        blueprints: false,
        withBlobs: false,
        siteName: 'Source',
        nodeId: 'source',
      } as Parameters<typeof exportBundle>[1])
    ).set as ContentSet
  }

  test('an import that opened a file and replaced it: its revert closes it again', async () => {
    const some = await group()
    const picture = await pictureOf(s, 'untouched', '')
    const other = await pictureOf(s, 'untouched', '')
    const access = new MediaAccessRepository(s.db)
    await access.save({
      nodeKey: picture.key,
      publicRead: false,
      groups: [{ name: some, read: true, write: false }],
      newRead: null,
      newWrite: null,
    })
    expect(await mayRead(picture.src)).toBe(false)
    const set = await bundleOf('media', picture.key)
    const replacement = (await bundleOf('media', other.key)).nodes.find((n) => n.key === other.key)
    const { runId, check } = await importBundle(
      s.db,
      {
        ...set,
        nodes: set.nodes.map((n) => ({
          ...n,
          values: replacement?.values ?? [],
          mediaAccess: {
            rule: { publicRead: true, groups: [], newRead: null, newWrite: null },
          },
        })),
      } as ContentSet,
      { resolveAll: 'take-bundle' },
    )
    expect(runId, JSON.stringify(check.findings)).toBeDefined()
    expect((await access.byNodeKey(picture.key))?.publicRead).toBe(true)
    // Its group renamed since is the same group.
    const renamed = s.fresh('Renamed')
    const groups = await s.read<{ items: Array<{ id: string; name: string }> }>(
      '/member-group?take=500',
    )
    const id = groups.items.find((g) => g.name === some)?.id
    await s.ok('PUT', `/member-group/${id}`, { name: renamed })
    const done = await revertRun(s.db, runId as string, { nodeId: 'test' })
    expect(done.runId, JSON.stringify(done.check.outstanding)).toBeDefined()
    expect((await access.byNodeKey(picture.key))?.groups).toEqual([
      { name: renamed, read: true, write: false },
    ])
    expect(await mayRead(picture.src)).toBe(false)
    // Put back, it is as the import left it.
    expect((await revertRun(s.db, done.runId as string, { nodeId: 'test' })).runId).toBeDefined()
    expect((await access.byNodeKey(picture.key))?.publicRead).toBe(true)
  })

  test('a time to publish is not set again where the rule above is gone', async () => {
    const top = await closed()
    const below = await s.make('document', s.fresh('Below'), top.key)
    const pages = new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState })
    const set = await bundleOf('document', below)
    const publishTime = new Date(Date.now() + 86_400_000)
    await pages.setSchedule(below, [{ culture: null, publishTime, unpublishTime: null }])
    const { runId, check } = await importBundle(s.db, set, {
      resolveAll: 'take-bundle',
      replace: true,
    })
    expect(runId, JSON.stringify(check.findings)).toBeDefined()
    expect(await pages.scheduleEntries(below)).toEqual([])
    await open(top.key)
    const name = (await s.read<{ variants: Array<{ name: string }> }>(`/document/${below}`))
      .variants[0]?.name as string
    await refusedRun(runId as string, opened(name, top.name))
    expect(await pages.scheduleEntries(below)).toEqual([])
  })
})

/** Whether someone who isn't signed in may have a file. */
async function mayRead(src: string): Promise<boolean> {
  const answer = await s.h.server.fetch(new Request(new URL(src, ORIGIN), { redirect: 'manual' }))
  const item = await new MediaAccessRepository(s.db).byUrl(src)
  const may = item !== undefined && memberMay('read', item.access, item.rule, undefined)
  return answer.status === 200 && may
}
