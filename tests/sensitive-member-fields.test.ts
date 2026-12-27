/**
 * Story 854: only someone in the Sensitive data group changes, deletes or unmarks a sensitive
 * field of a member type, whichever way the change comes: the back office, a type's file, the
 * remote protocol, a revert and the command line. Anyone else changes the rest.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { REMOTE_API_PATH, schemaFileHash } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ADMIN, BACKOFFICE, type Harness, ORIGIN, signInAsGroup, V1 } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { SCHEMA_TS, schemaTs, writeFiles } from './support/schema-files.ts'

const KEY = '3a0f7a52-5a0b-4d34-9f0e-1f1c5a6d8540'
const SAID = 'Only the Sensitive data group can change or remove “Tax number”'

const trader = (
  fields = `    tradingName: { type: textstring, name: 'Trading name' },
    taxNumber: { type: textstring, name: 'Tax number', sensitive: true },`,
) => `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const trader = memberType({
  key: '${KEY}',
  name: 'Trader',
  properties: {
${fields}
  },
})
`
const WITHOUT = trader(`    tradingName: { type: textstring, name: 'Trading name' },`)
const UNMARKED = trader(`    tradingName: { type: textstring, name: 'Trading name' },
    taxNumber: { type: textstring, name: 'Tax number' },`)
const SOLE = `import { memberType } from '@crombolo/crombolo/schema'
import { trader } from './trader.type.ts'

export const soleTrader = memberType({
  name: 'Sole trader',
  compositions: [trader],
})
`

/** Someone with every area and remote permission, and not in Sensitive data. */
async function keeper(h: Harness): Promise<Harness> {
  const admin = await new UserGroupRepository(h.server.db).byAlias('admin')
  if (!admin) throw new Error('no admin group')
  await new UserGroupRepository(h.server.db).save({
    ...admin,
    key: crypto.randomUUID(),
    alias: 'keeper',
    name: 'Keepers',
    permissions: [
      ...new Set([
        ...admin.permissions,
        'Crombolo.Remote.Push',
        'Crombolo.Remote.PushProtected',
        'Crombolo.Remote.ApplyTypes',
        'Crombolo.Remote.InstallCode',
      ]),
    ],
  })
  return signInAsGroup(h, 'keeper', 'keeper@example.com')
}

type Sent = Record<string, unknown> & {
  properties: Array<Record<string, unknown> & { alias: string; name: string }>
  compositions: unknown[]
}

describe('a sensitive field of a member type', () => {
  let h: Harness
  let other: Harness
  let site: LocalSite
  const file = () => join(site.dir, 'schema/member-types/trader.type.ts')
  const at = (key = KEY) => `${V1}/member-type/${key}`
  const model = (client: Harness, key = KEY) => client.json<Sent>(at(key))
  const refused = async (response: Response) => {
    const said = await response.text()
    expect(response.status, said).toBe(403)
    expect(said).toContain(SAID)
  }
  const held = async () =>
    (await new ContentTypeRepository(h.server.db, { kind: 'member' }).byKey(KEY))?.properties.map(
      (p) => [p.alias, p.isSensitive === true],
    )
  const AS_IT_WAS: [string, boolean][] = [
    ['tradingName', false],
    ['taxNumber', true],
  ]
  const edits = (client: Harness, text: string | null, and: Record<string, null> = {}) =>
    client.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/schema/edits`, {
        method: 'POST',
        headers: { cookie: client.cookie(), 'content-type': 'application/json' },
        body: JSON.stringify({
          edits: { 'member-types/trader.type.ts': text, ...and },
          base: { 'member-types/trader.type.ts': schemaFileHash(readFileSync(file(), 'utf8')) },
        }),
      }),
    )

  beforeAll(async () => {
    site = localSite('sensitive-fields')
    writeFiles(site.dir, {
      'schema/schema.ts': SCHEMA_TS,
      'schema/member-types/trader.type.ts': trader(),
      'schema/member-types/soleTrader.type.ts': SOLE,
    })
    h = await serveSite(site, {
      development: false,
      schemaWritable: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    })
    other = await keeper(h)
  }, 120_000)
  afterAll(async () => {
    await h.db.close()
    rmSync(site.dir, { recursive: true, force: true })
  })

  test('is not renamed, retyped, unmarked or removed by someone outside the group', async () => {
    const before = await model(other)
    const changed = (over: Record<string, unknown>) => ({
      ...before,
      properties: before.properties.map((p) => (p.alias === 'taxNumber' ? { ...p, ...over } : p)),
    })
    for (const over of [
      { name: 'Number' },
      { alias: 'taxNo' },
      { description: 'Another' },
      { isSensitive: false },
      { visibility: { memberCanView: true, memberCanEdit: true } },
      { validation: { mandatory: true, mandatoryMessage: null, regEx: null, regExMessage: null } },
    ])
      await refused(await other.put(at(), changed(over)))
    await refused(
      await other.put(at(), {
        ...before,
        properties: before.properties.filter((p) => p.alias !== 'taxNumber'),
      }),
    )
    // The same alias under another key is that field still.
    await refused(await other.put(at(), changed({ id: crypto.randomUUID(), isSensitive: false })))
    expect(await held()).toEqual(AS_IT_WAS)
    expect(readFileSync(file(), 'utf8')).toContain('sensitive: true')
  }, 60_000)

  test('its type is not deleted, nor a composition that has one removed', async () => {
    await refused(await other.del(at()))
    const sole = await new ContentTypeRepository(h.server.db, { kind: 'member' }).byAlias(
      'soleTrader',
    )
    const before = await model(other, sole?.key)
    expect(before.compositions).toHaveLength(1)
    await refused(await other.put(at(sole?.key), { ...before, compositions: [] }))
    await refused(await other.del(at(sole?.key)))
  }, 60_000)

  test('the rest of the type changes, and a new field may be marked', async () => {
    const before = await model(other)
    const [first] = before.properties
    const saved = await other.put(at(), {
      ...before,
      description: 'People who trade',
      properties: [
        ...before.properties.map((p) =>
          p.alias === 'tradingName' ? { ...p, name: 'Company', sortOrder: 5 } : p,
        ),
        { ...first, id: crypto.randomUUID(), alias: 'iban', name: 'IBAN', isSensitive: true },
      ],
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    // Marked, it is the group's too; someone in the group takes it away.
    const now = await model(other)
    const dropped = { ...now, properties: now.properties.filter((p) => p.alias !== 'iban') }
    expect((await other.put(at(), dropped)).status).toBe(403)
    expect((await h.put(at(), dropped)).status).toBe(200)
    // Taken away, it does not come back unmarked.
    const back = {
      ...dropped,
      properties: [
        ...dropped.properties,
        { ...first, id: crypto.randomUUID(), alias: 'iban', name: 'IBAN', isSensitive: false },
      ],
    }
    expect((await other.put(at(), back)).status).toBe(403)
    // Nor on another type, with the key it had (story 928).
    const iban = now.properties.find((p) => p.alias === 'iban')
    const types = new ContentTypeRepository(h.server.db, { kind: 'member' })
    const sole = (await types.byAlias('soleTrader'))?.key as string
    const composed = await model(other, sole)
    const moved = (isSensitive: boolean) =>
      other.put(at(sole), {
        ...composed,
        properties: [{ ...iban, container: null, isSensitive }],
      })
    expect((await moved(false)).status).toBe(403)
    expect((await moved(true)).status).toBe(200)
    expect((await h.put(at(sole), composed)).status).toBe(200)
    expect(await held()).toEqual(expect.arrayContaining(AS_IT_WAS))
  }, 60_000)

  test('its file is not saved without it, here or through the remote protocol', async () => {
    const was = readFileSync(file(), 'utf8')
    const source = `${BACKOFFICE}/crombolo/api/types/member/${KEY}/source`
    for (const text of [WITHOUT, UNMARKED]) {
      const saved = await other.put(source, { content: text })
      expect(saved.status, await saved.clone().text()).toBe(403)
      expect(await saved.text()).toContain('Sensitive data')
      const edited = await edits(other, text)
      expect(edited.status).toBe(409)
      expect(await edited.text()).toContain('Only the Sensitive data group')
    }
    const gone = await edits(other, null, { 'member-types/soleTrader.type.ts': null })
    expect(gone.status).toBe(409)
    expect(readFileSync(file(), 'utf8')).toBe(was)
    expect(await held()).toEqual(expect.arrayContaining(AS_IT_WAS))
  }, 60_000)

  test('files changed on disk are not read in by them, and are by someone in the group', async () => {
    const was = readFileSync(file(), 'utf8')
    writeFiles(site.dir, {
      'schema/member-types/trader.type.ts': UNMARKED,
      'schema/schema.ts': schemaTs('9.0.0'),
    })
    const imported = (client: Harness) =>
      client.json<{ action: string; reason?: string }>(`${BACKOFFICE}/crombolo/api/schema-import`, {
        method: 'POST',
      })
    expect(await imported(other)).toMatchObject({
      action: 'refused',
      reason: expect.stringContaining(SAID),
    })
    expect(await held()).toEqual(expect.arrayContaining(AS_IT_WAS))
    expect((await imported(h)).action).toBe('applied')
    expect(await held()).toContainEqual(['taxNumber', false])
    writeFiles(site.dir, {
      'schema/member-types/trader.type.ts': was,
      'schema/schema.ts': schemaTs('9.1.0'),
    })
    expect((await imported(h)).action).toBe('applied')
    expect(await held()).toEqual(expect.arrayContaining(AS_IT_WAS))
    // Cut to another type's file with its key, it is refused the same (story 928).
    const tax = (await model(h)).properties.find((p) => p.alias === 'taxNumber')
    writeFiles(site.dir, {
      'schema/member-types/trader.type.ts': WITHOUT,
      'schema/member-types/soleTrader.type.ts': SOLE.replace(
        'import { memberType }',
        'import { memberType, textstring }',
      ).replace(
        '[trader],',
        `[trader],
  properties: { taxNumber: { key: '${tax?.id}', type: textstring, name: 'Tax number', sensitive: true } },`,
      ),
      'schema/schema.ts': schemaTs('9.2.0'),
    })
    expect(await imported(other)).toMatchObject({
      action: 'refused',
      reason: expect.stringContaining(SAID),
    })
    expect(await held()).toEqual(expect.arrayContaining(AS_IT_WAS))
  }, 60_000)
})

describe('from the command line', () => {
  let site: LocalSite
  const run = (...args: string[]) =>
    cli(site, ['types', ...args], { CROMBOLO_CLI_ACCESS: 'sign-in' })
  const file = () => join(site.dir, 'schema/member-types/trader.type.ts')

  beforeAll(async () => {
    site = localSite('sensitive-fields-cli')
    writeFiles(site.dir, { 'schema/member-types/trader.type.ts': trader() })
    const h = await serveSite(site)
    try {
      await keeper(h)
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

  test('refused before the file is written, and the rest is changed', async () => {
    await keepSignIn(site, await sessionFor(site, 'keeper@example.com'))
    for (const args of [
      ['property', 'remove', 'trader', 'taxNumber'],
      ['property', 'rename', 'trader', 'taxNumber', 'taxNo'],
      ['remove', 'trader'],
      ['property', 'remove', 'trader', 'taxNumber', '--no-apply'],
    ]) {
      const done = run(...args)
      expect(done.code, `${args.join(' ')}: ${done.out}${done.err}`).toBe(
        ERROR_KINDS.refused.exitCode,
      )
      expect(done.err).toContain('Only the Sensitive data group')
      expect(existsSync(file()) && readFileSync(file(), 'utf8')).toBe(trader())
    }
    const other = run('update', 'trader', '--name', 'Traders')
    expect(other.code, other.err).toBe(0)

    // A file changed by hand is not applied by them either.
    writeFiles(site.dir, { 'schema/member-types/trader.type.ts': UNMARKED })
    const synced = run('sync')
    expect(synced.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(synced.err).toContain('Only the Sensitive data group')

    await keepSignIn(site, await sessionFor(site, ADMIN.username))
    const own = run('sync')
    expect(own.code, own.err).toBe(0)
  }, 120_000)
})
