/** Story 1250: what is below a page that goes asks the same right as the page. docs/permissions.md. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  type Actor,
  createDocumentOperations,
  lackedOf,
  sameBelow,
  userActor,
} from '@crombolo/content'
import { DocumentPermissions as D, ROOT_ACCESS } from '@crombolo/core'
import { NodeRepository, UserGroupRepository } from '@crombolo/data'
import { createContentEventSink } from '../packages/server/src/content-events.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { countingQueries } from './support/query-count.ts'
import { remoteAs } from './support/remote-as.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(120_000)

let s: OperationsSite
afterEach(() => s?.close())

const VERBS = Object.values(D).filter((verb) => verb !== D.PropertyValueWrite)
const REMOTE = {
  config: {
    remote: {
      enabled: true,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 1024 ** 3,
    },
  },
} as never

/** A page, one below it and one below that; the person lacks `without` on the last. */
async function branch(without: readonly string[], options?: never) {
  s = await operationsSite(options)
  const top = await s.make('document', 'Top')
  const middle = await s.make('document', 'Middle', top)
  const last = await s.make('document', 'Last', middle)
  const other = await s.make('document', 'Other')
  const groups = new UserGroupRepository(s.db)
  const { id: _, ...admins } = (await groups.byAlias('admin')) as { id: number }
  const all = (await groups.byAlias('admin'))?.permissions ?? []
  const key = crypto.randomUUID()
  const lacking = async (verbs: readonly string[]) => {
    const granular = all.flatMap((permission) =>
      permission.startsWith('Umb.Document.') && !verbs.includes(permission)
        ? [{ key: last, permission, context: 'Document' }]
        : [],
    )
    const some = { ...admins, key, alias: 'some', name: 'Some', granular }
    expect(await groups.save(some as never)).toBe('saved')
  }
  await lacking(without)
  return { top, middle, last, other, lacking, who: await signInAsGroup(s.h, 'some') }
}

const nodeOf = (key: string) => new NodeRepository(s.db).byKey(key)
const inBin = async (key: string) => (await nodeOf(key))?.trashed
const bin = (key: string) => s.ok('PUT', `/document/${key}/move-to-recycle-bin`, {})
const sent = async (
  who: Harness,
  method: string,
  path: string,
  body?: unknown,
  workspace?: string,
) => {
  const answer = await who.call(path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(workspace ? { 'crombolo-workspace': workspace } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: answer.status, text: await answer.text(), headers: answer.headers }
}
const told = (headers: Headers) =>
  (JSON.parse(headers.get('umb-notifications') ?? '[]') as Array<{ message: string }>).map(
    ({ message }) => message,
  )

const ONE = 'You may not delete 1 page below it, so nothing was deleted.'

describe('which of the pages below are not theirs', () => {
  const at = (chain: string, trashed = false) => ({ chain: chain.split('/'), trashed })
  const person = (granular: Record<string, readonly string[]>, keys?: string[]) => ({
    startNodes: {
      document: keys ? { root: false, keys } : ROOT_ACCESS,
      media: ROOT_ACCESS,
    },
    groups: [{ defaults: VERBS, granular: new Map(Object.entries(granular)) }],
  })
  const none: readonly string[] = []
  for (const [said, who, verbs, places, lacked, same] of [
    ['every right', person({}), [D.Delete], [at('top/a')], false, true],
    ['a rule on it', person({ a: none }), [D.Delete], [at('top/a')], true, false],
    ['a rule on one between', person({ a: none }), [D.Delete], [at('top/a/b')], true, false],
    [
      'a nearer rule that gives it back',
      person({ a: none, b: [D.Delete] }),
      [D.Delete],
      [at('top/a/b')],
      false,
      false,
    ],
    ['Delete and not Read', person({ a: [D.Delete] }), [D.Delete], [at('top/a')], false, false],
    [
      'Delete and not Read, in the bin',
      person({ a: [D.Delete] }),
      [D.Read, D.Delete],
      [at('top/a', true)],
      true,
      false,
    ],
    [
      'moved in from outside where they start',
      person({}, ['top']),
      [D.Delete],
      [at('top/a'), at('elsewhere/a')],
      true,
      false,
    ],
  ] as const)
    test(said, () => {
      expect(lackedOf(who as never, verbs, [{ places }])).toHaveLength(lacked ? 1 : 0)
      expect(sameBelow(who as never)).toBe(same)
    })
})

describe(`a page with one below that isn’t theirs to delete (${dialectUnderTest})`, () => {
  const someone = (granular: Record<string, readonly string[]>): Actor =>
    userActor({
      id: crypto.randomUUID(),
      name: 'Ed',
      isAdmin: false,
      allowedSections: ['Umb.Section.Content'],
      hasAccessToAllLanguages: true,
      languages: [],
      startNodes: { document: ROOT_ACCESS, media: ROOT_ACCESS },
      groups: [
        {
          key: 'g',
          alias: 'editors',
          defaults: VERBS,
          granular: new Map(Object.entries(granular).map(([key, verbs]) => [key, verbs])),
          properties: new Map(),
        },
      ],
    })
  const inMain = () =>
    createDocumentOperations({
      db: s.db,
      repository: { nodeState: s.h.server.schema.nodeState },
      events: createContentEventSink({}),
    })
  const but = (...verbs: string[]) => VERBS.filter((verb) => !verbs.includes(verb))

  test('stays with it in Main: binned, deleted, tried out and chosen among others', async () => {
    const { top, middle, last, other } = await branch([])
    const operations = inMain()
    const actor = someone({ [last]: but(D.Delete) })
    for (const key of [top, middle]) {
      for (const done of [
        await operations.trash(actor, key),
        await operations.trashMany(actor, [key], { dryRun: true }),
        await operations.delete(actor, key),
      ])
        expect(done).toMatchObject({ ok: false, status: 403, reason: ONE })
      expect(JSON.stringify(await operations.trash(actor, key))).not.toContain('Last')
    }
    expect(await operations.trashMany(actor, [other, top])).toMatchObject({
      ok: false,
      status: 403,
      reason: 'You may not change 1 of 2 page(s), so nothing was changed.',
      blocked: [{ key: top, reasons: [ONE] }],
    })
    for (const key of [top, middle, last, other]) expect(await inBin(key)).toBe(false)
  })

  test('goes with it where it is theirs, whatever else they lack there', async () => {
    const { top, last } = await branch([])
    const operations = inMain()
    for (const granular of [{}, { [last]: but(D.Publish) }, { [top]: but(D.Move) }])
      expect(
        await operations.trashMany(someone(granular), [top], { dryRun: true }),
        JSON.stringify(Object.keys(granular)),
      ).toMatchObject({ ok: true, changed: [top] })
  })

  test('a thousand of them are asked about in one read', async () => {
    const { top, last } = await branch([])
    const asked = async () => {
      const actor = someone({ [last]: but(D.Delete) })
      const { result, count } = await countingQueries(s.db, () =>
        inMain().trashMany(actor, [top], { dryRun: true }),
      )
      expect(result).toMatchObject({ ok: false, reason: ONE })
      return count.reads + count.writes
    }
    const few = await asked()
    const row = await s.db.q
      .selectFrom('node')
      .selectAll()
      .where('unique_id', '=', last)
      .executeTakeFirstOrThrow()
    const { id, ...page } = row
    const above = String(row.path).slice(0, -`,${id}`.length)
    for (let i = 0; i < 1000; i++)
      await s.db.q
        .insertInto('node')
        .values({
          ...page,
          id: 900_000 + i,
          unique_id: crypto.randomUUID(),
          path: `${above},${900_000 + i}`,
        } as never)
        .execute()
    const many = await asked()
    await s.db.q.deleteFrom('node').where('id', '>=', 900_000).execute()
    expect([few, many]).toEqual([few, few])
  })

  test('stays with it in a workspace, from the back office and the command line', async () => {
    const { top, last, other, who } = await branch([D.Delete], REMOTE)
    const workspace = keyOfAnswer(await sent(who, 'POST', WORKSPACES, { name: 'Theirs' }))
    for (const [method, path] of [
      ['PUT', `${V1}/document/${top}/move-to-recycle-bin`],
      ['DELETE', `${V1}/document/${top}`],
    ] as const) {
      const answer = await sent(who, method, path, {}, workspace)
      expect(answer.status, method).toBe(403)
      expect(answer.text).toContain(ONE)
      expect(answer.text).not.toContain('Last')
    }
    const remote = await remoteAs(who)
    for (const dryRun of [true, false]) {
      const answer = await remote('content-changes/delete', 'POST', {
        refs: [top],
        dryRun,
        workspace,
      })
      expect(answer.ok).toBe(false)
      expect(await answer.text()).toContain(ONE)
    }
    const fine = await sent(
      who,
      'PUT',
      `${V1}/document/${other}/move-to-recycle-bin`,
      {},
      workspace,
    )
    expect(fine.status, fine.text).toBe(200)
    expect(await inBin(last)).toBe(false)
  })

  test('stays where it was deleted in a workspace and is no longer theirs as that is published', async () => {
    const { top, last, who, lacking } = await branch([])
    const workspace = keyOfAnswer(await sent(who, 'POST', WORKSPACES, { name: 'Theirs' }))
    const path = `${V1}/document/${top}/move-to-recycle-bin`
    expect((await sent(who, 'PUT', path, {}, workspace)).status).toBe(200)
    const publish = () =>
      sent(who, 'POST', `${WORKSPACES}/${workspace}/publish`, { accept: ['page-deleted'] })
    await lacking([D.Delete])
    const refused = await publish()
    expect(refused.status, refused.text).toBe(403)
    expect(refused.text).toContain('You may not delete 1 page below')
    expect(refused.text).not.toContain('Last')
    expect(await inBin(last)).toBe(false)
    await lacking([])
    const published = await publish()
    expect(published.status, published.text).toBe(200)
    expect(await inBin(last)).toBe(true)
  })

  test('stays where undoing a restore would put it back in the recycle bin', async () => {
    const { top, last, who, lacking } = await branch([])
    await bin(top)
    await s.ok('PUT', `/recycle-bin/document/${top}/restore`, { target: null })
    expect(await inBin(last)).toBe(false)
    const history = await sent(who, 'GET', `${BACKOFFICE}/crombolo/api/changes?take=1`)
    const { items } = JSON.parse(history.text) as { items: Array<{ id: string }> }
    const undo = () =>
      sent(who, 'POST', `${BACKOFFICE}/crombolo/api/changes/${items[0]?.id}/revert`, {})
    await lacking([D.Delete])
    const refused = await undo()
    expect(refused.status, refused.text).toBe(403)
    expect(refused.text).toContain('You may not delete 1 page below')
    expect(refused.text).not.toContain('Last')
    expect(await inBin(last)).toBe(false)
    await lacking([])
    const undone = await undo()
    expect(undone.status, undone.text).toBe(200)
    await publishedAsMade(s.h, (JSON.parse(undone.text) as { change: { key: string } }).change.key)
    expect(await inBin(last)).toBe(true)
  })

  test('is theirs to leave behind: moved out first, the rest goes', async () => {
    const { top, last, who } = await branch([D.Delete])
    const workspace = keyOfAnswer(await sent(who, 'POST', WORKSPACES, { name: 'Theirs' }))
    const moved = await sent(who, 'PUT', `${V1}/document/${last}/move`, { target: null }, workspace)
    expect(moved.status, moved.text).toBe(200)
    const gone = await sent(who, 'PUT', `${V1}/document/${top}/move-to-recycle-bin`, {}, workspace)
    expect(gone.status, gone.text).toBe(200)
    const published = await sent(who, 'POST', `${WORKSPACES}/${workspace}/publish`, {
      accept: ['page-deleted'],
    })
    expect(published.status, published.text).toBe(200)
    expect([await inBin(top), await inBin(last)]).toEqual([true, false])
  })
})

for (const [lacks, verb] of [
  ['open', D.Read],
  ['delete', D.Delete],
] as const)
  describe(`in the recycle bin, with one below they may not ${lacks} (${dialectUnderTest})`, () => {
    test('it isn’t deleted by itself, and is by who may', async () => {
      const { top, last, who } = await branch([verb])
      await bin(top)
      const refused = await sent(who, 'DELETE', `${V1}/recycle-bin/document/${top}`)
      expect(refused.status, refused.text).toBe(403)
      expect(refused.text).toContain(ONE)
      expect(refused.text).not.toContain('Last')
      expect(await inBin(last)).toBe(true)
      await s.ok('DELETE', `/recycle-bin/document/${top}`)
      expect(await inBin(last)).toBeUndefined()
    })

    test('Empty leaves it, counts it and takes the rest', async () => {
      const { top, last, other, who } = await branch([verb])
      for (const key of [top, other]) await bin(key)
      const list = `${BACKOFFICE}/crombolo/api/recycle-bin/content`
      const before = await who.json<Listed>(list)
      expect(before).toMatchObject({ total: 2, hidden: 0, held: 1, may: { empty: true } })
      const emptied = await sent(who, 'DELETE', `${V1}/recycle-bin/document`)
      expect(emptied.status).toBe(200)
      expect(told(emptied.headers)).toEqual(['1 item you may not open or delete stays'])
      expect([await inBin(top), await inBin(last), await inBin(other)]).toEqual([
        true,
        true,
        undefined,
      ])
      expect(await who.json<Listed>(list)).toMatchObject({
        total: 1,
        held: 1,
        may: { empty: false },
      })
    })

    test('recycle-bin empty counts it under hidden, and passes over it', async () => {
      const { top, last, other, who } = await branch([verb], REMOTE)
      for (const key of [top, other]) await bin(key)
      const remote = await remoteAs(who)
      const plan = await remote('recycle-bin/plan-empty', 'POST', { kinds: ['content'] })
      expect(await plan.json()).toMatchObject({ items: [{ key: other }], hidden: 1 })
      const items = [top, other].map((key) => ({ kind: 'content', key }))
      const emptied = await remote('recycle-bin/empty', 'POST', { items })
      expect(await emptied.json()).toMatchObject({ deleted: [other] })
      expect([await inBin(last), await inBin(other)]).toEqual([true, undefined])
    })
  })

test(`what an administrator deletes, their undo still brings back (${dialectUnderTest})`, async () => {
  const { top, last } = await branch([D.Read])
  await bin(top)
  const answer = await sent(s.h, 'GET', `${BACKOFFICE}/crombolo/api/recycle-bin/items/${top}`)
  const { change } = JSON.parse(answer.text) as { change: string }
  await s.ok('DELETE', `/recycle-bin/document/${top}`)
  expect(await inBin(last)).toBeUndefined()
  await s.ok('POST', `${BACKOFFICE}/crombolo/api/changes/${change}/revert`, {})
  expect([await inBin(top), await inBin(last)]).toEqual([false, false])
})

interface Listed {
  total: number
  hidden: number
  held?: number
  may: { empty: boolean }
}
const keyOfAnswer = ({ text }: { text: string }) => (JSON.parse(text) as { key: string }).key
