/**
 * Stories 1097 and 1256: an edit of member types and workflows that is refused or fails part-way
 * leaves the files and the database as they were, and takes its locks in the order all others do.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { appendFileSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { atStopPoints } from '@crombolo/core'
import {
  ApprovalRepository,
  ContentTypeRepository,
  currentSchemaState,
  holdingEveryItem,
  Locks,
  locksHeld,
  readAllWorkflows,
} from '@crombolo/data'
import { newMember, siteMemberPorts } from '@crombolo/server'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { meanwhile } from './support/stopped-at.ts'
import {
  API,
  closeSites,
  type Site,
  site,
  sitesUndamaged,
  workflow,
} from './support/waiting-workspaces.ts'

setDefaultTimeout(120_000)
let undo: Array<() => void> = []
afterEach(async () => {
  for (const back of undo) back()
  undo = []
  await sitesUndamaged()
  await closeSites()
})

const FILE = 'schema/member-types/customer.type.ts'
const NEWS = 'components/workflows/noteReview.ts'
const customer = (...fields: Array<[string, string]>) =>
  `import { memberType, ${[...new Set(fields.map(([, editor]) => editor))].join(', ')} } from '@crombolo/crombolo/schema'

export const customer = memberType({
  name: 'Customer',
  properties: { ${fields.map(([field, editor]) => `${field}: { type: ${editor}, name: '${field}' }`).join(', ')} },
})
`
const BOTH = customer(['nickname', 'textstring'], ['city', 'textstring'])
const CITY = customer(['city', 'textstring'])
const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (US)', default: true })

export const daDK = language({ iso: 'da-DK', name: 'Danish', fallback: enUS })
`
const GUEST = customer(['phone', 'textstring']).replaceAll('customer', 'guest')
const OLDER =
  "The files here are older than the site's definitions, so nothing was changed. Bring what was changed since into them first."
const ADMIN = {
  id: crypto.randomUUID(),
  name: 'Someone',
  groups: ['admin', 'sensitiveData'].map((alias) => ({
    key: alias,
    alias,
    defaults: [],
    granular: new Map(),
  })),
} as unknown as Principal

const edits = (s: Site, body: unknown) => s.remote(s.admin, 'POST', 'definitions/edits', body)
const member = async (s: Site, email: string) =>
  newMember(await siteMemberPorts(s.db, s.admin.server.config), ADMIN, {
    email,
    type: 'customer',
    sets: [['nickname', 'Annie']],
  })

/** Every definition file, and what the database has of types, answers, workflows and requests. */
async function stateOf(s: Site) {
  const files = ['schema', 'components'].flatMap((dir) =>
    (readdirSync(join(s.root, dir), { recursive: true }) as string[])
      .map((path) => join(dir, path))
      .filter((path) => statSync(join(s.root, path)).isFile())
      .sort()
      .map((path): [string, string] => [path, readFileSync(join(s.root, path), 'utf8')]),
  )
  const rows: Record<string, string[]> = {}
  for (const table of [
    'content_type',
    'property_type',
    'property_value',
    'schema_state',
    'unfinished_work',
    'audit_entry',
  ])
    rows[table] = (await s.db.query(`SELECT * FROM ${table}`))
      .map((row) => JSON.stringify(row))
      .sort()
  return {
    files,
    rows,
    workflows: await readAllWorkflows(s.db),
    waiting: await new ApprovalRepository(s.db).waitingPartsUnder('noteReview'),
    server: { ...s.admin.server.schema.nodeState },
  }
}

/** A site with an answer that would go, and a request waiting on a workflow that would. */
async function inUse() {
  const s = await site({
    files: { [FILE]: BOTH, [NEWS]: workflow('noteReview', 'Notes', 'note', 'legal') },
  })
  await member(s, 'ana@example.com')
  const page = await s.page('note', 'Lunch')
  await s.send(await s.workspace('Lunch', [[page, 'Lunch changed']]))
  const change = { edits: { [FILE]: CITY, [NEWS]: null } }
  const refused = await edits(s, change)
  expect(refused.status).toBe(409)
  const { lost } = (await refused.json()) as { lost: Array<{ id: string }> }
  const accepted = { ...change, accept: lost.map(({ id }) => id) }
  const before = await stateOf(s)
  expect(before.waiting).toHaveLength(1)
  return { s, accepted, before }
}

/** Runs `then` once, as the edit is about to begin its transaction. */
function asItBegins(s: Site, then: () => Promise<unknown>) {
  const { locks } = s.db
  const { withLock } = locks
  const back = () => {
    locks.withLock = withLock
  }
  undo.push(back)
  locks.withLock = (async (id, run) => {
    if (id === Locks.MemberTree) {
      back()
      await then()
    }
    return withLock.call(locks, id, run)
  }) as typeof withLock
}

/** Puts the site's `schema.ts` back to what it was before a change; answers what it said after. */
async function onOlderFiles(s: Site): Promise<string> {
  const at = join(s.root, 'schema/schema.ts')
  const older = readFileSync(at, 'utf8')
  await s.ok(await edits(s, { edits: { 'schema/member-types/guest.type.ts': GUEST } }))
  const settings = readFileSync(at, 'utf8')
  expect(settings).not.toBe(older)
  writeFileSync(at, older)
  return settings
}

describe(`an edit of member types and workflows (${dialectUnderTest})`, () => {
  test('refused by its own save, for an answer filled in since its check, changes nothing', async () => {
    const { s, accepted, before } = await inUse()
    let since: typeof before | undefined
    asItBegins(s, async () => {
      await member(s, 'bo@example.com')
      since = await stateOf(s)
    })
    const answer = await edits(s, accepted)
    expect(answer.status).toBe(409)
    expect(await answer.json()).toMatchObject({ code: 'loses-answers', lost: [{ members: 2 }] })
    if (!since) throw new Error('it was refused before its save')
    expect(await stateOf(s)).toEqual(since)
    expect(since.files).toEqual(before.files)
  })

  test('that throws once a type is written changes nothing, and goes in when sent again', async () => {
    const { s, accepted, before } = await inUse()
    const { save } = ContentTypeRepository.prototype
    const back = () => {
      ContentTypeRepository.prototype.save = save
    }
    undo.push(back)
    let threw = false
    ContentTypeRepository.prototype.save = async function (...given) {
      const saved = await save.apply(this, given)
      if (given[0].alias !== 'customer' || !locksHeld().has(Locks.MemberTree)) return saved
      threw = true
      throw new Error('stopped here')
    }
    expectServerError('definitions/edits')
    await expect(edits(s, accepted)).rejects.toThrow('stopped here')
    back()
    expect(threw).toBe(true)
    expect(await stateOf(s)).toEqual(before)

    await s.ok(await edits(s, accepted))
    const after = await stateOf(s)
    expect(new Map(after.files).get(FILE)).toBe(CITY)
    expect(after.files.map(([path]) => path)).not.toContain(NEWS)
    expect(after.waiting).toEqual([])
    expect(after.workflows.map((one) => one.workflow.alias)).not.toContain('noteReview')
  })

  test('whose files can’t be kept, its rows all written, changes nothing and says why', async () => {
    const { s, accepted, before } = await inUse()
    const { config } = s.admin.server
    const was = config.schemaStore
    const back = () => {
      config.schemaStore = was
    }
    undo.push(back)
    const closed = async () => {
      throw new Error('the store is closed')
    }
    config.schemaStore = {
      description: 'closed',
      list: closed,
      read: closed,
      write: closed,
      remove: closed,
    }
    expectServerError('definitions/edits')
    const answer = await edits(s, accepted)
    back()
    expect(answer.status).toBe(500)
    expect(await answer.text()).toContain("because the site's files couldn't be saved.")
    expect(await stateOf(s)).toEqual(before)
  })

  test('takes the members after the media and the pages, and waits for whoever holds those', async () => {
    const s = await site({ files: { [FILE]: BOTH } })
    const { save } = ContentTypeRepository.prototype
    let held: number[] = []
    ContentTypeRepository.prototype.save = function (...given) {
      if (locksHeld().has(Locks.MemberTree)) held = [...locksHeld()]
      return save.apply(this, given)
    }
    undo.push(() => {
      ContentTypeRepository.prototype.save = save
    })
    // Another has the pages, and goes on for the members once the edit holds a tree or waits for one.
    const pagesHeld = Promise.withResolvers<void>()
    const editHolds = Promise.withResolvers<void>()
    const { locks } = s.db
    const { withLock } = locks
    const trees: readonly number[] = [Locks.MediaTree, Locks.ContentTree, Locks.MemberTree]
    locks.withLock = ((id, run) => {
      const inEdit = locksHeld().has(Locks.Schema)
      return withLock.call(locks, id, async () => {
        if (inEdit && trees.includes(id)) editHolds.resolve()
        if (!inEdit && id === Locks.ContentTree) {
          pagesHeld.resolve()
          await Promise.race([editHolds.promise, Bun.sleep(1_000)])
        }
        return run()
      })
    }) as typeof withLock
    undo.push(() => {
      locks.withLock = withLock
    })
    let other: Promise<string> | undefined
    // A field given another type writes items again, so the edit holds them all.
    const area = customer(['nickname', 'textarea'], ['city', 'textstring'])
    const answer = await meanwhile(
      'definitions:copied',
      async () => {
        other = holdingEveryItem(s.db, async () => 'held')
        await pagesHeld.promise
      },
      () => edits(s, { edits: { [FILE]: area } }),
    )
    const ended = await other
    expect(answer.status, await answer.clone().text()).toBe(200)
    expect(ended).toBe('held')
    expect(held).toEqual([Locks.Schema, Locks.MediaTree, Locks.ContentTree, Locks.MemberTree])
  })

  /** The same change as the back office sends it, held for approval and then applied. */
  const imported = async (s: Site) => {
    const at = `${API}/schema-transfer/import`
    const sent = await s.admin.call(`${at}?name=languages.ts`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: LANGUAGES,
    })
    await s.ok(sent)
    return () => s.admin.call(`${at}/apply`, { method: 'POST' })
  }

  test('is refused while an earlier change waits for its files, from a command or the back office, and goes in after', async () => {
    const s = await site({ files: { [FILE]: BOTH } })
    const apply = await imported(s)
    const HELD = 'components/workflows/held/heldReview.ts'
    const inTheWay = join(s.root, 'components/workflows/held')
    await meanwhile(
      'definitions:committed',
      async () => writeFileSync(inTheWay, ''),
      () =>
        edits(s, {
          edits: {
            [HELD]: workflow('heldReview', 'Held', 'note', 'legal').replace(
              '../../components/',
              '../../',
            ),
          },
        }),
    )
    const said = `Nothing was applied: a change saved earlier isn’t in the site’s files yet, so they are older than what the site has: ${HELD}`
    const { rows, ...before } = await stateOf(s)
    const change = { edits: { [FILE]: CITY } }
    for (const [ask, words] of [
      [() => edits(s, change), 'title'],
      [apply, 'message'],
    ] as const) {
      const answer = await ask()
      expect(answer.status).toBe(409)
      expect(((await answer.json()) as Record<string, string>)[words]).toStartWith(said)
      const { rows: now, ...after } = await stateOf(s)
      expect(after).toEqual(before)
      // Each try to finish the earlier change is noted on it.
      expect({ ...now, unfinished_work: [] }).toEqual({ ...rows, unfinished_work: [] })
      expect(now.unfinished_work).toHaveLength(1)
    }
    rmSync(inTheWay)
    await s.ok(await edits(s, change))
    await s.ok(await apply())
    const after = await stateOf(s)
    const files = new Map(after.files)
    expect([files.get(FILE), files.get('schema/languages.ts')]).toEqual([CITY, LANGUAGES])
    expect(files.has(HELD)).toBe(true)
    expect(after.rows.unfinished_work).toEqual([])
  })

  test('is refused on files older than the site’s definitions, and goes in once they are not', async () => {
    const s = await site({ files: { [FILE]: BOTH } })
    const apply = await imported(s)
    const settings = await onOlderFiles(s)
    const before = await stateOf(s)
    const change = { edits: { 'member-types/customer.type.ts': CITY } }
    const byFile = () => s.remote(s.admin, 'POST', 'schema/edits', change)
    for (const [ask, words] of [
      [byFile, 'title'],
      [apply, 'message'],
    ] as const) {
      const answer = await ask()
      expect(answer.status).toBe(409)
      expect(((await answer.json()) as Record<string, string>)[words]).toBe(OLDER)
      expect(await stateOf(s)).toEqual(before)
    }
    writeFileSync(join(s.root, 'schema/schema.ts'), settings)
    await s.ok(await byFile())
    await s.ok(await apply())
    expect(new Map((await stateOf(s)).files).get(FILE)).toBe(CITY)
  })

  test('and a type’s file saved in the back office on them is refused in the same words', async () => {
    const s = await site()
    await onOlderFiles(s)
    const before = await stateOf(s)
    const guest = await new ContentTypeRepository(s.db, { kind: 'member' }).byAlias('guest')
    const answer = await s.call(s.admin, 'PUT', `${API}/types/member/${guest?.key}/source`, {
      content: GUEST.replace("name: 'phone'", "name: 'Mobile'"),
    })
    expect(answer.status).toBe(409)
    expect(((await answer.json()) as { message: string }).message).toBe(OLDER)
    expect(await stateOf(s)).toEqual(before)
  })

  test('is refused where another change got in since it was checked, and goes in when sent again', async () => {
    const s = await site({ files: { [FILE]: BOTH } })
    const OTHER = 'schema/member-types/guest.type.ts'
    let since: Awaited<ReturnType<typeof stateOf>> | undefined
    asItBegins(s, async () => {
      await s.ok(await edits(s, { edits: { [OTHER]: GUEST } }))
      since = await stateOf(s)
    })
    const change = { edits: { [FILE]: customer(['nickname', 'textstring']) } }
    const answer = await edits(s, change)
    expect(answer.status).toBe(409)
    expect(await answer.json()).toMatchObject({
      code: 'changed-here',
      title: 'The schema here has changed since those files were read.',
    })
    expect(await stateOf(s)).toEqual(since as NonNullable<typeof since>)
    await s.ok(await edits(s, change))
    const files = new Map((await stateOf(s)).files)
    expect(files.get(OTHER)).toBe(GUEST)
    expect(files.get(FILE)).toBe(change.edits[FILE])
  })

  test('that has to begin again leaves the server at the database’s version until it has committed', async () => {
    const s = await site({ files: { [FILE]: BOTH } })
    const { nodeState } = s.admin.server.schema
    const seen: string[] = []
    const written: string[] = []
    let copies = 0
    undo.push(
      atStopPoints(async (point) => {
        // As others find it: within the transaction the server is at what it moves on to.
        if (point === 'definitions:written') written.push(nodeState.version)
        if (point !== 'definitions:copied' || ++copies !== 2) return
        seen.push(nodeState.version, (await currentSchemaState(s.db)).version)
      }),
    )
    const template = 'components/content-types/note.tsx'
    asItBegins(s, async () => appendFileSync(join(s.root, template), '// by hand\n'))
    await s.ok(await edits(s, { edits: { [FILE]: customer(['nickname', 'textstring']) } }))
    expect(seen).toHaveLength(2)
    expect(seen[0]).toBe(seen[1] as string)
    expect(written).toEqual([seen[0] as string])
    expect(nodeState.version).toBe((await currentSchemaState(s.db)).version)
    expect(nodeState.version).not.toBe(seen[0] as string)
    expect(readFileSync(join(s.root, template), 'utf8')).toEndWith('// by hand\n')
  })
})
