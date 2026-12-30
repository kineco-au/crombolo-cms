/**
 * Story 956: the changes made to one item are undone one after the other, last first, in Main and in
 * a workspace, by whichever way each is undone. What somebody saved by hand since is still in the way.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DbDate, DocumentRepository, NodeRepository, PublicAccessRepository } from '@crombolo/data'
import { type ContentSet, exportBundle, importBundle, revertRun } from '@crombolo/transfer'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
type Where = 'Main' | 'a workspace'
type Kind = 'document' | 'media' | 'element'

let s: OperationsSite
let bob: Harness

const listed = async () => (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items
const last = async () => (await listed())[0]?.id as string
/** A publish that does something; answers its change. */
async function published(act: (workspace: string) => Promise<unknown>) {
  const here = await s.opened()
  await act(here)
  // Over a draft somebody has in Main too.
  await s.publishing(here, ['publishes-shared-draft'])
  return last()
}
async function undo(id: string, where: Where = 'Main') {
  const asked = where === 'Main' ? {} : { inWorkspace: true }
  const done = (await (await s.ok('POST', `${CHANGES}/${id}/revert`, asked)).json()) as {
    undoWorkspace?: { key: string }
  }
  if (done.undoWorkspace) await s.publishing(done.undoWorkspace.key)
}
const documents = () => new DocumentRepository(s.db)
const refused = (id: string) => s.send('POST', `${CHANGES}/${id}/revert`, {})
/** It is refused, naming the item. */
async function inTheWay(id: string, name: string) {
  const answer = await refused(id)
  expect(answer.status).toBe(409)
  expect(await answer.text()).toContain(name)
}
const nameOf = async (kind: Kind, key: string) =>
  (await s.read<{ variants: Array<{ name: string }> }>(`/${kind}/${key}`)).variants[0]?.name

async function made(kind: Kind, parent: string | null = null) {
  const name = s.fresh('First')
  const key = await s.make(kind, name, parent)
  if (kind !== 'media')
    await s.ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return { key, name }
}
const stands = async (kind: Kind, key: string, name: string) => {
  expect(await nameOf(kind, key)).toBe(name)
  if (kind !== 'media') expect((await s.standing())[key]?.served?.name).toBe(name)
}

describe(`changes to one item, undone one after the other (${dialectUnderTest}, story 956)`, () => {
  beforeAll(async () => {
    s = await operationsSite()
    bob = await signInAsGroup(s.h, 'admin', 'bob@example.com')
  })
  afterAll(() => s.close())

  for (const kind of ['document', 'media', 'element'] as const)
    for (const ways of [
      ['Main', 'Main', 'Main'],
      ['a workspace', 'a workspace', 'a workspace'],
      ['Main', 'a workspace', 'Main'],
      ['a workspace', 'Main', 'a workspace'],
    ] as const)
      test(`three changes to one ${kind}, undone in ${ways.join(', then in ')}`, async () => {
        const { key, name } = await made(kind)
        const names = [name]
        const changes: string[] = []
        for (const what of ['Second', 'Third', 'Fourth']) {
          names.push(s.fresh(what))
          changes.push(await published((here) => s.change(kind, key, names.at(-1) as string, here)))
        }
        // Not the one before the last, while the last stands.
        await inTheWay(changes[1] as string, names[3] as string)
        for (const [n, where] of ways.entries()) {
          await undo(changes[2 - n] as string, where)
          await stands(kind, key, names[2 - n] as string)
        }
      })

  for (const where of ['Main', 'a workspace'] as const) {
    test(`one that moved, closed and took down a page, then the one before it, in ${where}`, async () => {
      const [top, page, login] = [
        await made('document'),
        await made('document'),
        await made('document'),
      ]
      const group = s.fresh('Group')
      await s.ok('POST', '/member-group', { name: group })
      const newer = s.fresh('Second')
      const first = await published((here) => s.change('document', page.key, newer, here))
      const rule = {
        memberUserNames: [],
        memberGroupNames: [group],
        loginDocument: { id: login.key },
        errorDocument: { id: login.key },
      }
      const second = await published(async (here) => {
        await s.ok('PUT', `/document/${page.key}/move`, { target: { id: top.key } }, here)
        await s.ok('POST', `/document/${page.key}/public-access`, rule, here)
      })
      const third = await published((here) =>
        s.ok('PUT', `/document/${page.key}/unpublish`, { cultures: null }, here),
      )
      await undo(third, where)
      await undo(second, where)
      const at = (await s.seen('document')).find((one) => one.key === page.key)
      expect(at?.parent).toBeNull()
      expect(await new PublicAccessRepository(s.db).ruleOf(page.key)).toBeNull()
      await stands('document', page.key, newer)
      await undo(first, where)
      await stands('document', page.key, page.name)
    })

    test(`saved by hand after the last was undone in ${where}: the one before is refused`, async () => {
      const { key } = await made('document')
      const first = await published((here) => s.change('document', key, s.fresh('Second'), here))
      const second = await published((here) => s.change('document', key, s.fresh('Third'), here))
      await undo(second, where)
      const mine = s.fresh('By hand')
      await s.change('document', key, mine)
      await inTheWay(first, mine)
      expect(await nameOf('document', key)).toBe(mine)
    })

    test(`the last undone in ${where} and put back: the one before is refused`, async () => {
      const { key } = await made('document')
      const first = await published((here) => s.change('document', key, s.fresh('Second'), here))
      const name = s.fresh('Third')
      const second = await published((here) => s.change('document', key, name, here))
      await undo(second, where)
      await undo(await last(), where)
      await inTheWay(first, name)
    })
  }

  test('only the text was put back in a workspace, not a rule: the one before is refused', async () => {
    const [page, login] = [await made('document'), await made('document')]
    const name = s.fresh('Second')
    const first = await published((here) => s.change('document', page.key, name, here))
    await published(async (here) => {
      await s.change('document', page.key, s.fresh('Third'), here)
      const group = s.fresh('Group')
      await s.ok('POST', '/member-group', { name: group })
      await s.ok(
        'POST',
        `/document/${page.key}/public-access`,
        {
          memberUserNames: [],
          memberGroupNames: [group],
          loginDocument: { id: login.key },
          errorDocument: { id: login.key },
        },
        here,
      )
    })
    await published((here) => s.change('document', page.key, name, here))
    await inTheWay(first, name)
  })

  test('only the text was put back in a workspace, not a time: the one before is refused', async () => {
    aboutMain('1122')
    const { key } = await made('document')
    const name = s.fresh('Second')
    const first = await published((here) => s.change('document', key, name, here))
    const unpublishTime = new Date(Date.now() + 86_400_000).toISOString()
    await published((here) => s.change('document', key, s.fresh('Third'), here))
    const publishSchedules = [{ culture: null, schedule: { publishTime: null, unpublishTime } }]
    await s.ok('PUT', `/document/${key}/publish`, { publishSchedules })
    await published((here) => s.change('document', key, name, here))
    const [times] = await documents().scheduleEntries(key)
    expect(times?.unpublishTime).not.toBeNull()
    await inTheWay(first, name)
  })

  const imported = async (key: string, name: string) => {
    const node = await new NodeRepository(s.db).byKey(key)
    const { set } = await exportBundle(s.db, {
      roots: node ? [node] : [],
      asGiven: [key],
      descendants: false,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    } as Parameters<typeof exportBundle>[1])
    const { runId } = await importBundle(
      s.db,
      {
        ...set,
        manifest: { ...set.manifest, id: crypto.randomUUID() },
        nodes: set.nodes.map((n) => ({
          ...n,
          variants: n.variants.map((v) => ({ ...v, name })),
        })),
      } as ContentSet,
      { resolveAll: 'take-bundle', publish: true },
    )
    return runId as string
  }

  test('two imports of one page are reverted one after the other, with no force', async () => {
    const { key, name } = await made('document')
    const names = [name, s.fresh('Second'), s.fresh('Third')] as const
    const runs = [await imported(key, names[1]), await imported(key, names[2])] as const
    const early = await revertRun(s.db, runs[0], { nodeId: 'test' })
    expect(early.check.outstanding.map((f) => f.code)).toContain('later-run')
    for (const n of [1, 0] as const) {
      const done = await revertRun(s.db, runs[n], { nodeId: 'test' })
      expect(done.runId, JSON.stringify(done.check.outstanding)).toBeDefined()
      await stands('document', key, names[n])
    }
  })

  /** Saves by hand as another administrator. */
  const bobSaves = async (key: string, name: string) => {
    const now = (await (await bob.call(`${V1}/document/${key}`)).json()) as Record<string, unknown>
    const answer = await bob.put(`${V1}/document/${key}`, {
      ...now,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(answer.status, await answer.clone().text()).toBe(200)
  }
  test('an import, and a save by hand since: in the way, or asked about in an edit begun before it', async () => {
    aboutMain('1119')
    const codes = async (runId: string) =>
      (await revertRun(s.db, runId, { nodeId: 'test' })).check.outstanding.map((f) => f.code)
    // An edit that has gone quiet for longer than an edit gathers.
    const quiet = async () => {
      const long = DbDate.toDb(new Date(Date.now() - 11 * 60_000))
      await s.db.q
        .updateTable('content_transfer_run')
        .set({ finished_at: long, closed_at: long } as never)
        .where('change_kind', '=', 'edit')
        .execute()
    }
    const [one, two] = [await made('document'), await made('document')]
    await quiet()
    const alone = await imported(one.key, s.fresh('Imported'))
    await bobSaves(one.key, s.fresh('By hand'))
    expect(await codes(alone)).toEqual(['later-run', 'edited-since'])
    await bobSaves(two.key, s.fresh('Before'))
    const during = await imported(two.key, s.fresh('Imported'))
    const kept = s.fresh('By hand')
    await bobSaves(two.key, kept)
    expect(await codes(during)).toEqual(['edited-since'])
    expect(await nameOf('document', two.key)).toBe(kept)
  })

  const editsOf = async (key: string) => {
    const out: string[] = []
    for (const { id } of await listed()) {
      const { kind, pageChanges } = await s.read<{
        kind: string
        pageChanges: Array<{ key: string }>
      }>(`${CHANGES}/${id}`)
      if (kind === 'edit' && pageChanges.some((page) => page.key === key)) out.push(id)
    }
    return out
  }

  test('an open edit whose page somebody publishes is closed, and each is undone', async () => {
    aboutMain('1119')
    const [one, two] = [await made('document'), await made('document')]
    const [mine, theirs, after] = [s.fresh('Mine'), s.fresh('Theirs'), s.fresh('After')]
    await bobSaves(one.key, mine)
    const theirChange = await published((here) => s.change('document', one.key, theirs, here))
    await bobSaves(two.key, after)
    const [later] = await editsOf(two.key)
    const [earlier] = await editsOf(one.key)
    expect(later).not.toBe(earlier)
    await undo(theirChange)
    expect(await nameOf('document', one.key)).toBe(mine)
    await undo(earlier as string)
    expect(await nameOf('document', one.key)).toBe(one.name)
    expect(await nameOf('document', two.key)).toBe(after)
    await undo(later as string)
    expect(await nameOf('document', two.key)).toBe(two.name)
  })

  test('an edit begun before a publish does not take up the page that published', async () => {
    aboutMain('1119')
    const [one, two] = [await made('document'), await made('document')]
    const [mine, theirs, after] = [s.fresh('Mine'), s.fresh('Theirs'), s.fresh('After')]
    await bobSaves(one.key, mine)
    const theirChange = await published((here) => s.change('document', two.key, theirs, here))
    await bobSaves(two.key, after)
    const [later] = await editsOf(two.key)
    await inTheWay(theirChange, after)
    await undo(later as string)
    expect(await nameOf('document', two.key)).toBe(theirs)
    await undo(theirChange)
    expect(await nameOf('document', two.key)).toBe(two.name)
    expect(await nameOf('document', one.key)).toBe(mine)
  })

  test('two people saving the same pages by hand by turns: each is undone, last first', async () => {
    aboutMain('1119')
    const { key, name } = await made('document')
    const names = [name, s.fresh('Bob'), s.fresh('Me'), s.fresh('Bob again')]
    await bobSaves(key, names[1] as string)
    await s.change('document', key, names[2] as string)
    await bobSaves(key, names[3] as string)
    const edits = await editsOf(key)
    expect(edits.length).toBeGreaterThanOrEqual(3)
    for (const [n, id] of edits.slice(0, 3).entries()) {
      await undo(id)
      expect(await nameOf('document', key)).toBe(names[2 - n] as string)
    }
  })
})
