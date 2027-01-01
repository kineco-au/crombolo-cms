/**
 * Story 1121: at the upgrade each person's drafts in Main move into a workspace of their own. What
 * is live stays as it was, no draft is lost, and none is published.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { previewWorkspaceMerge } from '@crombolo/content'
import {
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  draftOver,
  UserRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { pageHistory, pageVersion } from '@crombolo/server'
import { draftsToMove, type SettledMain, settleMain } from '../packages/server/src/main-settled.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { libraryInMain } from './support/in-main.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

const DRAFT = 'publishes-shared-draft'
const HOUR = 3600_000
const MANY = 3000

const open: Array<{ close(): Promise<void> }> = []
beforeEach(() => aboutMain('1123'))
afterEach(async () => {
  await closeSites()
  while (open.length > 0) await open.pop()?.close()
})

type Fields = { name?: string; body?: string; more?: string }
type Kind = 'document' | 'element'
/** Reading as a server on the site's own types does: at no state, no values are read at all. */
const reading = async (db: Db) => {
  const { version, revision } = await currentSchemaState(db)
  return { nodeState: { version, revision } }
}
const docs = async (db: Db, kind: Kind = 'document') =>
  new DocumentRepository(db, { ...(await reading(db)), kind })

/** An item as a visitor is given it, and as it is live. */
const live = async (db: Db, key: string, kind: 'document' | 'element' = 'document') => {
  const served = (await (await docs(db, kind)).loadPublished()).find((p) => p.key === key)
  const one = await (await docs(db, kind)).byKeyLive(key)
  expect(served?.values.length).toBeGreaterThan(0)
  return {
    served: served && { ...served, values: sorted(served.values) },
    live: one && draftOver(one),
  }
}
const sorted = (values: ReadonlyArray<{ alias: string; culture: string | null }>) =>
  values.map((v) => JSON.stringify(v)).sort()
const says = async (db: Db, key: string, kind: 'document' | 'element' = 'document') => {
  const one = await (await docs(db, kind)).byKey(key)
  return one && draftOver(one)
}
const inIt = async (
  db: Db,
  workspace: string,
  key: string,
  kind: 'document' | 'element' = 'document',
) => {
  const one = await new WorkspaceRepository(db).byKey(workspace)
  const page = await (await docs(db, kind)).inWorkspace(one?.id as number).byKey(key)
  return page && draftOver(page)
}
const settle = (h: Harness, more: Partial<Parameters<typeof settleMain>[1]> = {}) =>
  settleMain(h.server.db, { config: h.server.config, ...more })
/** Every workspace the move opened. */
const moved = async (db: Db) => {
  const all = await db.q
    .selectFrom('workspace')
    .select(['key', 'name', 'owner_key', 'moved_from_main'])
    .where('moved_from_main', 'is not', null)
    .orderBy('id')
    .execute()
  return all.map((row) => ({ key: row.key, name: row.name, owner: row.owner_key }))
}
const only = async (db: Db) => {
  const all = await moved(db)
  expect(all).toHaveLength(1)
  return all[0] as (typeof all)[number]
}
const nothingLeft = async (h: Harness, result: SettledMain) => {
  expect(result.left).toEqual([])
  expect((await draftsToMove(h.server.db)).drafts).toBe(0)
  await expectUndamaged(h)
}

const save = async (s: Site, page: string, who: Harness, { name = 'Home', ...held }: Fields) => {
  const response = await who.call(`${V1}/document/${page}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'crombolo-accept': 'scheduled' },
    body: JSON.stringify({
      template: null,
      values: Object.entries(held).map(([alias, value]) => ({
        alias,
        culture: null,
        segment: null,
        value,
      })),
      variants: [{ culture: null, segment: null, name }],
    }),
  })
  await s.ok(response)
}
const nameOf = async (who: Harness) => (await who.json<{ name: string }>(`${V1}/user/current`)).name

/** Home, live, with a draft over it by the editor. */
async function drafted(draft: Fields = { body: 'draft', more: 'draft' }) {
  const s = await site({ writesMain: '1123' })
  const page = await s.page('note', 'Home')
  await save(s, page, s.people.editor, draft)
  return { s, page, db: s.db }
}
const publishing = async (s: Site, workspace: string, accept: string[] = []) =>
  s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${workspace}/publish`, { accept }))

describe(`a draft in Main at the upgrade (${dialectUnderTest}, story 1121)`, () => {
  test('goes into a workspace of whoever saved it, and what is live stays as it was', async () => {
    const { s, page, db } = await drafted({ name: 'Home page', body: 'draft', more: 'draft' })
    const [before, draft] = [await live(db, page), await says(db, page)]
    const result = await settle(s.admin)
    expect(result).toMatchObject({ moved: 1 })
    expect(await live(db, page)).toEqual(before)
    expect(await says(db, page)).toBe(JSON.parse(JSON.stringify(before.live)))
    const workspace = await only(db)
    expect(workspace.owner).toBe(await s.keyOf(s.people.editor))
    expect(workspace.name).toStartWith(`${await nameOf(s.people.editor)}'s drafts, `)
    expect(await inIt(db, workspace.key, page)).toBe(draft as string)
    await nothingLeft(s.admin, result)
    await publishing(s, workspace.key)
    expect(await says(db, page)).toBe(draft as string)
    expect((await live(db, page)).live).toBe(draft as string)
  })

  test('is moved once, whether it runs again or on two servers at once', async () => {
    const { s, page, db } = await drafted()
    const draft = await says(db, page)
    const results = await Promise.all([settle(s.admin), settle(s.admin)])
    expect(results.reduce((n, r) => n + r.moved, 0)).toBe(1)
    expect((await settle(s.admin)).moved).toBe(0)
    expect(await inIt(db, (await only(db)).key, page)).toBe(draft as string)
  })

  test('stopped after one item, goes on with the rest in the same workspace', async () => {
    const { s, page, db } = await drafted()
    const about = await s.page('note', 'About')
    await save(s, about, s.people.editor, { name: 'About', body: 'about draft' })
    const drafts = [await says(db, page), await says(db, about)]
    const before = [await live(db, page), await live(db, about)]
    let looked = 0
    const first = await settle(s.admin, { stopped: () => looked++ > 0 })
    expect(first.moved).toBe(1)
    expect((await draftsToMove(db)).drafts).toBe(1)
    const rest = await settle(s.admin)
    expect(rest.moved).toBe(1)
    const { key } = await only(db)
    expect([await inIt(db, key, page), await inIt(db, key, about)]).toEqual(drafts)
    expect([await live(db, page), await live(db, about)]).toEqual(before)
    await nothingLeft(s.admin, rest)
  })

  test('undoes the whole of an item it fails on, and says so', async () => {
    const { s, page, db } = await drafted()
    const about = await s.page('note', 'About')
    await save(s, about, s.people.editor, { name: 'About', body: 'about draft' })
    const drafts = [await says(db, page), await says(db, about)]
    const before = [await live(db, page), await live(db, about)]
    const failed = await settle(s.admin, {
      beforeCommit: (key) => {
        if (key === page) throw new Error('Pulled out')
      },
    })
    expect(failed.left).toEqual([{ key: page, name: 'Home', reason: 'Pulled out' }])
    expect(await says(db, page)).toBe(drafts[0] as string)
    expect([await live(db, page), await live(db, about)]).toEqual(before)
    await settle(s.admin)
    const { key } = await only(db)
    expect([await inIt(db, key, page), await inIt(db, key, about)]).toEqual(drafts)
  })

  test('of two people goes to each of them, a page to the last to save it', async () => {
    const { s, page, db } = await drafted()
    const about = await s.page('note', 'About')
    await save(s, about, s.people.editor, { name: 'About', body: 'by editor' })
    await save(s, about, s.people.other, { name: 'About', body: 'by editor', more: 'by other' })
    const drafts = [await says(db, page), await says(db, about)]
    await settle(s.admin)
    const all = await moved(db)
    expect(all.map((w) => w.owner).sort()).toEqual(
      [await s.keyOf(s.people.editor), await s.keyOf(s.people.other)].sort(),
    )
    const of = async (who: Harness) => {
      const key = await s.keyOf(who)
      return all.find((w) => w.owner === key)?.key as string
    }
    expect(await inIt(db, await of(s.people.editor), page)).toBe(drafts[0] as string)
    expect(await inIt(db, await of(s.people.other), about)).toBe(drafts[1] as string)
  })

  test('saved after a run goes into the same workspace, or another where that has the page', async () => {
    const { s, page, db } = await drafted()
    await settle(s.admin)
    const about = await s.page('note', 'About')
    await save(s, about, s.people.editor, { name: 'About', body: 'later' })
    await settle(s.admin)
    const first = await only(db)
    await save(s, page, s.people.editor, { body: 'by the older server' })
    const [mine, draft] = [await inIt(db, first.key, page), await says(db, page)]
    await settle(s.admin)
    expect(await inIt(db, first.key, page)).toBe(mine as string)
    const second = (await moved(db)).find((w) => w.key !== first.key)
    expect(await inIt(db, second?.key as string, page)).toBe(draft as string)
    expect(second?.name).not.toBe(first.name)
  })

  test('that says what is live leaves Main settled and opens no workspace', async () => {
    const { s, page, db } = await drafted()
    await save(s, page, s.people.editor, { body: 'Home first' })
    const before = await live(db, page)
    const result = await settle(s.admin)
    expect(result.moved).toBe(0)
    expect(await moved(db)).toEqual([])
    expect(await live(db, page)).toEqual(before)
    await nothingLeft(s.admin, result)
  })

  test('is only of what is live: a page down, one in the bin and a site with none are left', async () => {
    const s = await site({ writesMain: '1123' })
    const db = s.db
    expect(await settle(s.admin)).toMatchObject({ moved: 0, left: [] })
    const down = await s.page('note', 'Down')
    const binned = await s.page('note', 'Binned')
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/document/${down}/unpublish`, { cultures: null }))
    await save(s, down, s.people.editor, { name: 'Down', body: 'still down' })
    await save(s, binned, s.people.editor, { name: 'Binned', body: 'binned draft' })
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/document/${binned}/move-to-recycle-bin`))
    const before = [await says(db, down), await says(db, binned)]
    expect(await settle(s.admin)).toMatchObject({ moved: 0, left: [] })
    expect([await says(db, down), await says(db, binned)]).toEqual(before)
    expect(await moved(db)).toEqual([])
  })

  test('of one in the bin comes back with it: live nowhere, with what was live among its versions', async () => {
    const s = await site({ writesMain: '1123' })
    const db = s.db
    const binned = await s.page('note', 'Binned')
    const was = await says(db, binned)
    await save(s, binned, s.people.editor, { name: 'Binned', body: 'the draft' })
    const draft = await says(db, binned)
    // As an earlier release bins one: its rows alone, and no draft moved first.
    await (await docs(db)).moveToRecycleBin(binned)
    expect(await settle(s.admin)).toMatchObject({ moved: 0, left: [] })

    await s.ok(
      await s.call(s.admin, 'PUT', `${V1}/recycle-bin/document/${binned}/restore`, {
        target: null,
      }),
    )
    expect((await (await docs(db)).loadPublished()).some((p) => p.key === binned)).toBe(false)
    expect(await says(db, binned)).toEqual(draft)
    expect(draft).not.toEqual(was)
    const versions = (await pageHistory(db, binned))?.versions ?? []
    const texts = await Promise.all(versions.map(({ id }) => pageVersion(db, id)))
    expect(JSON.stringify(texts)).toContain('Binned first')
    expect(await settle(s.admin)).toMatchObject({ moved: 0, left: [] })
    await expectUndamaged(s.admin)
  })

  test('of someone no longer there goes to an administrator, saying whose it was', async () => {
    const { s, page, db } = await drafted()
    const about = await s.page('note', 'About')
    await save(s, about, s.people.other, { name: 'About', body: 'by other' })
    const drafts = [await says(db, page), await says(db, about)]
    const names = [await nameOf(s.people.editor), await nameOf(s.people.other)]
    const users = new UserRepository(db)
    await users.delete(await s.keyOf(s.people.editor))
    await users.setApproved([await s.keyOf(s.people.other)], false)
    await settle(s.admin)
    const { key, name, owner } = await only(db)
    expect(name).toBe('Drafts of people who have left')
    expect(owner).toBe(await s.keyOf(s.admin))
    expect([await inIt(db, key, page), await inIt(db, key, about)]).toEqual(drafts)
    const workspace = await new WorkspaceRepository(db).byKey(key)
    expect(workspace?.groupKeys).toHaveLength(1)
    expect(workspace?.movedFromMain?.whose).toEqual({
      [page]: names[0] as string,
      [about]: names[1] as string,
    })
  })
})

describe(`a workspace open over a draft in Main (${dialectUnderTest}, story 1121)`, () => {
  /** One of someone else's, begun from the draft, that changes the page's `body` there. */
  const over = async (draftFirst = true) => {
    const { s, page, db } = draftFirst
      ? await drafted({ name: 'Home page', body: 'draft', more: 'draft' })
      : await (async () => {
          const s = await site({ writesMain: '1123' })
          return { s, page: await s.page('note', 'Home'), db: s.db }
        })()
    const made = await s.ok(
      await s.call(s.people.other, 'POST', WORKSPACES, { name: 'Spring sale' }),
      201,
    )
    const { key } = (await made.json()) as { key: string }
    const held = draftFirst
      ? { name: 'Home page', more: 'draft' }
      : { name: 'Home', more: undefined }
    await s.ok(
      await s.call(
        s.people.other,
        'PUT',
        `${V1}/document/${page}`,
        {
          template: null,
          values: [
            { alias: 'body', culture: null, segment: null, value: 'sale' },
            ...(held.more
              ? [{ alias: 'more', culture: null, segment: null, value: held.more }]
              : []),
          ],
          variants: [{ culture: null, segment: null, name: held.name }],
        },
        key,
      ),
    )
    if (!draftFirst)
      await save(s, page, s.people.editor, { name: 'Home page', body: 'draft', more: 'draft' })
    const conflicts = async () => {
      const one = await new WorkspaceRepository(db).byKey(key)
      const plan = await previewWorkspaceMerge(db, await reading(db), one as never)
      return { conflicts: plan.conflicts.map((c) => c.field), asks: plan.findings.map((f) => f.id) }
    }
    const fields = async (): Promise<Record<string, unknown>> => {
      const page_ = await (await docs(db)).byKey(page)
      return {
        name: page_?.variants[0]?.name,
        ...Object.fromEntries((page_?.values ?? []).map((v) => [v.alias, v.value])),
      }
    }
    return { s, page, db, key, conflicts, fields }
  }

  test('publishes its own change alone, with no conflict and no draft', async () => {
    for (const draftFirst of [true, false]) {
      const { s, page, key, db, conflicts, fields } = await over(draftFirst)
      const draft = await says(db, page)
      const result = await settle(s.admin)
      expect(await conflicts()).toEqual({ conflicts: [], asks: [] })
      await nothingLeft(s.admin, result)
      await publishing(s, key)
      expect(await fields()).toEqual({ name: 'Home', body: 'sale' })
      const mine = (await moved(db))[0]?.key as string
      expect(await inIt(db, mine, page)).toBe(draft as string)
    }
  })

  test('scheduled and agreed to the draft still publishes it at its time', async () => {
    const { s, page, key, db, fields } = await over()
    const at = new Date(Date.now() + 30 * HOUR)
    await s.ok(
      await s.call(s.people.other, 'POST', `${WORKSPACES}/${key}/publish`, {
        at: at.toISOString(),
        accept: [DRAFT],
      }),
    )
    const before = await live(db, page)
    const result = await settle(s.admin)
    expect(await live(db, page)).toEqual(before)
    await nothingLeft(s.admin, result)
    const waits = async () => (await s.viewOf(key, s.people.other)).goLive
    expect(await waits()).toMatchObject({ state: 'scheduled', reason: null })
    const run = await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect(run.published).toEqual([key])
    expect(await fields()).toEqual({ name: 'Home page', body: 'sale', more: 'draft' })
  })

  test('approved with the draft agreed to is still approved, and publishes it', async () => {
    const s = await site({ writesMain: '1123' })
    const db = s.db
    const page = await s.page('policy', 'Terms')
    await save(s, page, s.admin, { name: 'Terms', body: 'Terms first', more: 'draft' })
    const key = await s.workspace('Legal terms', [])
    await s.ok(
      await s.call(
        s.people.editor,
        'PUT',
        `${V1}/document/${page}`,
        {
          template: null,
          values: [
            { alias: 'body', culture: null, segment: null, value: 'Terms sale' },
            { alias: 'more', culture: null, segment: null, value: 'draft' },
          ],
          variants: [{ culture: null, segment: null, name: 'Terms' }],
        },
        key,
      ),
    )
    await s.send(key)
    await s.approve(s.people.legal, key, { hold: true })
    const approved = async () => (await s.viewOf(key)).approvedAt
    const was = await approved()
    expect(was).toBeTruthy()
    const result = await settle(s.admin)
    await nothingLeft(s.admin, result)
    expect(await approved()).toBe(was as string)
    await s.ok(await s.merge(s.people.editor, key))
    const now = await (await docs(db)).byKey(page)
    expect(Object.fromEntries((now?.values ?? []).map((v) => [v.alias, v.value]))).toEqual({
      body: 'Terms sale',
      more: 'draft',
    })
  })
})

describe(`a draft beside changes and times (${dialectUnderTest}, story 1121)`, () => {
  /** "Offer", with the editor's page Summer made in it. */
  const offer = async (s: Site) => {
    const key = await s.workspace('Offer', [])
    const type = await s.db.q
      .selectFrom('content_type as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      .select('n.unique_id')
      .where('t.alias', '=', 'note')
      .where('t.workspace_id', 'is', null)
      .executeTakeFirstOrThrow()
    const made = await s.ok(
      await s.call(
        s.people.editor,
        'POST',
        `${V1}/document`,
        {
          documentType: { id: type.unique_id },
          parent: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'Summer first' }],
          variants: [{ culture: null, segment: null, name: 'Summer' }],
        },
        key,
      ),
      201,
    )
    return { key, summer: made.headers.get('umb-generated-resource') as string }
  }
  const run = (s: Site, at: Date) =>
    s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
  const second = async (s: Site) => {
    const { items } = await s.admin.json<{
      items: Array<{ key: string; name: string; goLive?: { at: string; reason: string | null } }>
    }>(WORKSPACES)
    return items.find((each) => each.name === 'Offer, until')
  }
  const down = async (s: Site, page: string) => (await s.inMain(page)).state !== 'Published'

  test('of a page put up until a time moves, and the page comes down then', async () => {
    const s = await site({ writesMain: '1123' })
    const { key, summer } = await offer(s)
    const until = new Date(Date.now() + 5 * HOUR)
    await s.ok(await s.merge(s.people.editor, key, { until: until.toISOString() }))
    await save(s, summer, s.people.editor, { name: 'Summer', body: 'draft' })
    const [before, draft] = [await live(s.db, summer), await says(s.db, summer)]
    const waits = await second(s)
    expect(waits?.goLive).toMatchObject({ at: until.toISOString(), reason: null })
    const result = await settle(s.admin)
    expect(result.moved).toBe(1)
    await nothingLeft(s.admin, result)
    expect(await live(s.db, summer)).toEqual(before)
    expect(await second(s)).toEqual(waits)
    const mine = (await only(s.db)).key
    expect(mine).not.toBe(waits?.key as string)
    expect((await run(s, until)).published).toEqual([waits?.key as string])
    expect(await down(s, summer)).toBe(true)
    expect(await inIt(s.db, mine, summer)).toBe(draft as string)
  })

  test('leaves a workspace over it the times it publishes and unpublishes at', async () => {
    const { s, page, db } = await drafted()
    const { key, summer } = await offer(s)
    await s.ok(
      await s.call(
        s.people.editor,
        'PUT',
        `${V1}/document/${page}`,
        {
          template: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'sale' }],
          variants: [{ culture: null, segment: null, name: 'Home' }],
        },
        key,
      ),
    )
    const [at, until] = [2, 5].map((n) => new Date(Date.now() + n * HOUR)) as [Date, Date]
    await s.ok(
      await s.merge(s.people.editor, key, {
        at: at.toISOString(),
        until: until.toISOString(),
        accept: [DRAFT],
      }),
    )
    const result = await settle(s.admin)
    await nothingLeft(s.admin, result)
    expect(await s.viewOf(key)).toMatchObject({
      until: until.toISOString(),
      goLive: { at: at.toISOString(), reason: null },
    })
    expect((await run(s, at)).published).toEqual([key])
    expect(await down(s, summer)).toBe(false)
    await run(s, until)
    expect([await down(s, summer), await down(s, page)]).toEqual([true, false])
    expect((await only(db)).owner).toBe(await s.keyOf(s.people.editor))
  })

  test('never goes into a change with no workspace, whatever that is called', async () => {
    const { s, page, db } = await drafted()
    const about = await s.page('note', 'About')
    const key = await s.workspace('Mine', [[about, 'changed']])
    const workspaces = new WorkspaceRepository(db)
    const { id } = (await workspaces.byKey(key)) as { id: number }
    const day = new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date())
    const name = `${await nameOf(s.people.editor)}'s drafts, ${day}`
    await workspaces.makeChangeOnly(id, name)
    const [draft, held] = [await says(db, page), await inIt(db, key, about)]
    await nothingLeft(s.admin, await settle(s.admin))
    const opened = await only(db)
    expect(opened).toMatchObject({ name, owner: await s.keyOf(s.people.editor) })
    expect(opened.key).not.toBe(key)
    expect(await inIt(db, opened.key, page)).toBe(draft as string)
    expect((await workspaces.changes(id)).map((change) => change.key)).toEqual([about])
    expect(await inIt(db, key, about)).toBe(held as string)
    expect(await workspaces.byKey(key)).toMatchObject({ name, changeOnly: true })
  })
})

describe(`a draft in languages (${dialectUnderTest}, story 1121)`, () => {
  const NAMES = { [EN]: 'Home', [DA]: 'Hjem' }
  const TITLES = { [EN]: 'Welcome', [DA]: 'Velkommen' }
  const languages = async () => {
    const s = await languageSite({ writesMain: '1123', varies: true, workspaces: true })
    open.push(s)
    const home = await s.create(NAMES, TITLES)
    await s.publish(home, [EN, DA])
    return { s, home, db: s.db }
  }
  const settles = async (s: Awaited<ReturnType<typeof languages>>['s'], home: string) => {
    const [before, draft] = [await live(s.db, home), await says(s.db, home)]
    const result = await settle(s.h)
    expect(await live(s.db, home)).toEqual(before)
    await nothingLeft(s.h, result)
    return { result, draft: draft as string, before }
  }

  test('in one of two, and its shared values, moves whole and publishes as it would have', async () => {
    const { s, home, db } = await languages()
    await s.save(home, { ...NAMES, [DA]: 'Hjemme' }, { ...TITLES, [DA]: 'Hej' }, 'New footer')
    const { draft } = await settles(s, home)
    const { key } = await only(db)
    expect(await inIt(db, key, home)).toBe(draft)
    const done = await s.h.post(`${WORKSPACES}/${key}/publish`, {})
    expect(done.status, await done.clone().text()).toBe(200)
    expect((await live(db, home)).live).toBe(draft)
  })

  test('published in one, the other still a draft, keeps the first live', async () => {
    const { s, home, db } = await languages()
    await s.save(home, { [EN]: 'Start', [DA]: 'Hjemme' }, { [EN]: 'Hi', [DA]: 'Hej' }, 'New')
    await s.publish(home, [EN])
    const { draft } = await settles(s, home)
    expect(await s.live(home)).toEqual({
      [`title@${EN}`]: 'Hi',
      [`title@${DA}`]: 'Velkommen',
      footer: 'New',
    })
    expect(await inIt(db, (await only(db)).key, home)).toBe(draft)
  })

  test('only behind a shared value is no draft, and opens no workspace', async () => {
    const { s, home, db } = await languages()
    await s.save(home, NAMES, TITLES, 'New')
    await s.publish(home, [EN])
    const { result } = await settles(s, home)
    expect(result.moved).toBe(0)
    expect(await moved(db)).toEqual([])
  })

  test('keeps a language that was never live in Main as it is', async () => {
    const s = await languageSite({ writesMain: '1123', varies: true, workspaces: true })
    open.push(s)
    const home = await s.create({ [EN]: 'Home' }, { [EN]: 'Welcome' })
    await s.publish(home, [EN])
    await s.save(home, NAMES, TITLES)
    expect((await settles(s, home)).result.moved).toBe(0)
    await s.save(home, NAMES, { ...TITLES, [EN]: 'Hi' })
    const { draft } = await settles(s, home)
    expect(await s.languages(home)).toEqual({
      [EN]: ['Home', 'Published'],
      [DA]: ['Hjem', 'Draft'],
    })
    expect(await s.draft(home)).toMatchObject({
      [`title@${EN}`]: 'Welcome',
      [`title@${DA}`]: 'Velkommen',
    })
    expect(await inIt(s.db, (await only(s.db)).key, home)).toBe(draft)
  })

  test('leaves a workspace that changed another language with nothing to settle', async () => {
    const { s, home, db } = await languages()
    await s.save(home, NAMES, { ...TITLES, [DA]: 'Hej' })
    const spring = await s.workspace()
    await spring.docs.update(s.input(home, NAMES, { [EN]: 'Spring', [DA]: 'Hej' }))
    await settles(s, home)
    const plan = await previewWorkspaceMerge(db, await reading(db), spring)
    expect([plan.conflicts, plan.findings]).toEqual([[], []])
    await s.merge(spring)
    expect(await s.live(home)).toMatchObject({
      [`title@${EN}`]: 'Spring',
      [`title@${DA}`]: 'Velkommen',
    })
  })
})

describe(`other drafts in Main (${dialectUnderTest}, story 1121)`, () => {
  test('of a Library item move as a page does', async () => {
    const s = await languageSite({ writesMain: '1123', varies: false, workspaces: true })
    open.push(s)
    const [hours] = await libraryInMain(s.h, [
      { type: 'hours', name: 'Hours', values: { title: 'Nine to five' } },
    ])
    const response = await s.h.put(`${V1}/element/${hours}`, {
      values: [{ alias: 'title', culture: null, segment: null, value: 'Ten to four' }],
      variants: [{ culture: null, segment: null, name: 'Opening hours' }],
    })
    expect(response.status, await response.clone().text()).toBe(200)
    const [before, draft] = [
      await live(s.db, hours as string, 'element'),
      await says(s.db, hours as string, 'element'),
    ]
    const result = await settle(s.h)
    expect(await live(s.db, hours as string, 'element')).toEqual(before)
    expect(await inIt(s.db, (await only(s.db)).key, hours as string, 'element')).toBe(
      draft as string,
    )
    await nothingLeft(s.h, result)
  })

  test('of a page whose field is now required move, and what is live is not checked', async () => {
    const { s, page, db } = await drafted({ more: 'draft' })
    await db.q
      .updateTable('property_type')
      .set({ mandatory: db.dialect.boolValue(true) as boolean })
      .where('alias', '=', 'body')
      .execute()
    const [before, draft] = [await live(db, page), await says(db, page)]
    const result = await settle(s.admin)
    expect(result).toMatchObject({ moved: 1, left: [] })
    expect(await live(db, page)).toEqual(before)
    expect(await inIt(db, (await only(db)).key, page)).toBe(draft as string)
  })

  test('three thousand of them each move, within the time an upgrade can take', async () => {
    const s = await site({ writesMain: '1123' })
    const db = s.db
    const type = (await new ContentTypeRepository(db).byAlias('note'))?.key as string
    const by = await db.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', await s.keyOf(s.people.editor))
      .executeTakeFirstOrThrow()
    const repo = new DocumentRepository(db, { nodeState: s.admin.server.schema.nodeState })
    const keys = Array.from({ length: MANY }, () => crypto.randomUUID())
    const input = (key: string, n: number, body: string) => ({
      key,
      contentTypeKey: type,
      parentKey: null,
      userId: Number(by.id),
      values: [{ alias: 'body', culture: null, segment: null, value: body }],
      variants: [{ culture: null, segment: null, name: `Note ${n}` }],
    })
    // A few at a time: Postgres ends a transaction that asks nothing for a minute.
    const all = [...keys.entries()]
    while (all.length > 0)
      await repo.atomically(async (some) => {
        for (const [n, key] of all.splice(0, 250)) {
          await some.create(input(key, n, 'live'))
          await some.publish(key, null)
          await some.update(input(key, n, 'draft'), { answer: false })
        }
      })
    // The site's own timer moves some, where making them takes longer than a minute.
    const ahead = await draftsToMove(db)
    expect([ahead.workspaces, ahead.drafts > 0]).toEqual([1, true])
    const began = performance.now()
    const result = await settle(s.admin)
    console.log(`${MANY} drafts moved in ${Math.round(performance.now() - began)} ms`)
    // The site's own timer moves some, where this takes longer than a minute.
    expect(result.left).toEqual([])
    expect(await draftsToMove(db)).toMatchObject({ drafts: 0, workspaces: 0 })
    const { key } = await only(db)
    const workspaces = new WorkspaceRepository(db)
    const { id, name } = (await workspaces.byKey(key)) as { id: number; name: string }
    expect(name).toContain('drafts')
    expect((await workspaces.changes(id)).map((change) => change.key).sort()).toEqual(keys.sort())
    for (const at of [0, MANY - 1])
      expect(await inIt(db, key, keys[at] as string)).toContain('"draft"')
  }, 300_000)
})
